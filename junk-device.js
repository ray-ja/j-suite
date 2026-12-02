/* junk-device.js — the truck tablet's DEVICE credential, GPS track store and APK serving (OBX Junk Co. crew app).
   Ray, 2026-12-02: "It doesn't need passwords. They need my truck keys to even get to the tablet. But it does need
   to make them log in every time because you don't know if it's Chase or Pierce."

   So: ONE device credential per tablet (not per person). An owner makes a one-time 6-digit pairing code (10 min);
   the Android app trades it at /api/junk/pair for a long-lived device token. Each request then names the person
   picked on the "Who's working?" screen (X-Junk-Person); the server checks that person against the obx crew roster
   and records them as the actor. Device tokens live in junk-devices.json (gitignored, never synced), stored only as
   sha256 hashes. They are not user tokens, so /sync and every other API refuse them: they only work on /api/junk/*.
   Revoke from j-Suite → Team → Truck tablet.

   GPS track: batches from the app's foreground service while someone is clocked in. Stored OUTSIDE data.json in
   data-tracks/YYYY-MM-DD.jsonl (gitignored, capped per day), never synced. Read back by the super-admin only. */
const fs = require("fs"), path = require("path"), crypto = require("crypto");

const CODE_TTL_MS = 10 * 60 * 1000;
const TRACK_DAY_CAP = 20 * 1024 * 1024;   // bytes per day file
const TRACK_BATCH_MAX = 600;              // points per POST (10 min at 1 Hz worst case)
const sha = s => crypto.createHash("sha256").update(String(s)).digest("hex");

function nyDay(ms) { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms)); }

/* one track point → a clean record, or null */
function cleanPoint(p) {
  if (!p || typeof p !== "object") return null;
  const lat = +p.lat, lng = +p.lng, at = +p.at;
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
  if (!(at > 1.5e12 && at < 4.1e12)) return null;
  const acc = isFinite(+p.acc) && +p.acc >= 0 ? Math.round(+p.acc) : null;
  const speed = isFinite(+p.speed) && +p.speed >= 0 && +p.speed < 90 ? Math.round(+p.speed * 10) / 10 : null;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, acc: acc, speed: speed, at: Math.round(at) };
}

function makeDevices(opts) {
  const root = opts.root, file = opts.file || path.join(root, "junk-devices.json");
  const trackDir = opts.trackDir || path.join(root, "data-tracks");
  const distDir = opts.distDir || path.join(root, "android-dist");
  let mem = null;   // in-process cache of the device file
  function load() {
    if (mem) return mem;
    try { mem = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { mem = null; }
    if (!mem || typeof mem !== "object") mem = {};
    if (!Array.isArray(mem.devices)) mem.devices = [];
    if (!Array.isArray(mem.codes)) mem.codes = [];
    return mem;
  }
  function save() {
    const tmp = file + ".tmp" + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(mem, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, file);
  }

  /* owner: a fresh one-time code. Old/used codes are pruned. */
  function newCode(byUserId, nowMs) {
    const d = load();
    d.codes = d.codes.filter(c => c && !c.used && c.exp > nowMs);
    let code; do { code = String(crypto.randomInt(0, 1e6)).padStart(6, "0"); } while (d.codes.some(c => c.hash === sha(code)));
    d.codes.push({ hash: sha(code), exp: nowMs + CODE_TTL_MS, by: byUserId, used: false });
    save();
    return { code: code, expiresAt: nowMs + CODE_TTL_MS };
  }
  /* the app: trade a code for a device token. One use, 10 minutes. */
  function pair(code, name, nowMs) {
    const d = load(), h = sha(String(code || "").replace(/\D/g, ""));
    const c = d.codes.find(x => x && x.hash === h);
    if (!c || c.used || c.exp <= nowMs) return { error: "That code is wrong or expired. Make a new one in j-Suite → Team." };
    c.used = true; c.usedAt = nowMs;
    const token = "jkd_" + crypto.randomBytes(32).toString("hex");
    const dev = { id: "dev_" + crypto.randomBytes(6).toString("hex"), name: String(name || "Truck tablet").slice(0, 60), tokenHash: sha(token), createdAt: nowMs, createdBy: c.by, revoked: false, lastSeen: nowMs };
    d.devices.push(dev);
    save();
    return { token: token, device: { id: dev.id, name: dev.name } };
  }
  /* a device token → its (unrevoked) device record, or null. lastSeen is written at most every 5 minutes. */
  function auth(token, nowMs) {
    if (typeof token !== "string" || !/^jkd_[a-f0-9]{64}$/.test(token)) return null;
    const d = load(), h = sha(token);
    const dev = d.devices.find(x => x && x.tokenHash === h && !x.revoked);
    if (!dev) return null;
    if (nowMs && nowMs - (dev.lastSeen || 0) > 5 * 60 * 1000) { dev.lastSeen = nowMs; try { save(); } catch (e) {} }
    return dev;
  }
  function list() { return load().devices.map(x => ({ id: x.id, name: x.name, createdAt: x.createdAt, lastSeen: x.lastSeen || null, revoked: !!x.revoked })); }
  function revoke(id, nowMs) {
    const d = load(), dev = d.devices.find(x => x && x.id === id);
    if (!dev) return false;
    dev.revoked = true; dev.revokedAt = nowMs; save(); return true;
  }

  /* append a batch of points to today's file. Returns {saved, dropped} or {error}. */
  function trackWrite(meta, points, nowMs) {
    if (!Array.isArray(points)) return { error: "points required" };
    const clean = points.slice(0, TRACK_BATCH_MAX).map(cleanPoint).filter(Boolean);
    if (!clean.length) return { saved: 0, dropped: points.length };
    try { fs.mkdirSync(trackDir, { recursive: true, mode: 0o700 }); } catch (e) {}
    const f = path.join(trackDir, nyDay(nowMs) + ".jsonl");
    let size = 0; try { size = fs.statSync(f).size; } catch (e) {}
    const lines = clean.map(p => JSON.stringify(Object.assign({ dev: meta.deviceId, uid: meta.userId, tc: meta.entryId || null }, p))).join("\n") + "\n";
    if (size + Buffer.byteLength(lines) > TRACK_DAY_CAP) return { error: "today's track is full", saved: 0 };
    fs.appendFileSync(f, lines, { mode: 0o600 });
    return { saved: clean.length, dropped: points.length - clean.length };
  }
  function trackRead(day) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ""))) return null;
    let txt = ""; try { txt = fs.readFileSync(path.join(trackDir, day + ".jsonl"), "utf8"); } catch (e) { return []; }
    return txt.split("\n").filter(Boolean).map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
  }

  /* GET /junk/app.json and /junk/app.apk — the self-update feed (android-dist/, gitignored, written by the build) */
  function serveDist(req, res) {
    const p = req.url.split("?")[0];
    const name = p === "/junk/app.apk" ? "app.apk" : (p === "/junk/app.json" ? "app.json" : null);
    if (!name) { res.writeHead(404); return res.end(); }
    const f = path.join(distDir, name);
    fs.stat(f, (err, st) => {
      if (err) { res.writeHead(404, { "Content-Type": "application/json" }); return res.end('{"error":"no app build yet"}'); }
      res.writeHead(200, { "Content-Type": name === "app.apk" ? "application/vnd.android.package-archive" : "application/json", "Content-Length": st.size, "Cache-Control": "no-cache" });
      fs.createReadStream(f).pipe(res);
    });
  }

  return { newCode, pair, auth, list, revoke, trackWrite, trackRead, serveDist, _reset: () => { mem = null; } };
}

module.exports = { makeDevices, cleanPoint, CODE_TTL_MS, TRACK_DAY_CAP, TRACK_BATCH_MAX };
