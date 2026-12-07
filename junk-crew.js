/* junk-crew.js — server side of the OBX Junk Co. crew app (GET /junk + /api/junk/*). Ray, 2026-12-02: Chase and
   Pierce run junk; full j-Suite is too much for them, so they get one small screen on the truck tablet.

   DATA SAFETY: the crew app NEVER rewrites a job, quote or customer record. Everything the crew does is an
   append-only `crewLog` record (its own synced collection, server-only writer). The job's crew state (status,
   price lines, payment, photos) is DERIVED by replaying that log, so a stale phone editing the job in j-Suite can
   never wipe what the crew did, and the crew can never damage the job. Ray sees the work as posts (with photos)
   in the job's existing thread (thr_job_<id>), plus a DM thread for flags. The only other writes are the crew
   member's own timeclock punches and their Help messages.

   Scope: obx org only, active members only, and only the fields a crew needs (no other customers, money or org data). */
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const junkDevice = require("./junk-device.js");

const ORG = "obx";
const CHECKLIST = [   // /home/rzy/junkrj/crew-photo-checklist.md (drafted by junkrj, Ray reviews)
  ["tires", "Tires (each one, tread visible)"], ["hitch", "Hitch: latched, pin, chains crossed, brake plug"],
  ["before", "The stuff, wide, before touching it"], ["damage", "Damage already there (walls, floors, driveway)"],
  ["fill", "Load from above: how full"], ["straps", "Straps on the load"], ["after", "The spot, cleaned up"],
  ["cash", "Cash + the app screen"], ["ticket", "Scale ticket"]];
const CHECK_KEYS = CHECKLIST.map(c => c[0]);
const FLAG_WINDOW_MS = 15 * 60 * 1000;
const ACTS = ["arrived", "started", "done", "items", "photo", "pay", "clockin", "clockout", "help", "sent_invoice", "sent_review"];

/* ---- pricing: READ js/21's constants (never a second copy of the numbers) ---- */
function constFrom(src, name) {
  const at = src.indexOf("const " + name + "="); if (at < 0) return null;
  let i = at, depth = 0, out = "";
  for (; i < src.length; i++) {
    const ch = src[i];
    if (ch === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if ("[{(".indexOf(ch) >= 0) depth++; else if ("]})".indexOf(ch) >= 0) depth--;
    if (ch === ";" && depth === 0) break;
    out += ch;
  }
  return out.slice(("const ").length);
}
function junkPricing(src) {
  const vm = require("vm"), sb = { Math: Math };
  ["JUNK_MH_TRIP_MILES", "JUNK_MH_RUN_COST", "JUNK_MH_TIP", "JUNK_FEE", "JUNK_LOAD_CURVE", "JUNK_MIN_BY_CREW"].forEach(n => {
    const s = constFrom(src, n); if (s) vm.runInNewContext("var " + s, sb);
  });
  if (!sb.JUNK_LOAD_CURVE || !sb.JUNK_FEE || !sb.JUNK_MIN_BY_CREW) return null;
  const extra = +((/JUNK_EXTRA_LOAD=(\d+)/.exec(src) || [])[1]) || 0;
  const min2 = sb.JUNK_MIN_BY_CREW[2], f = sb.JUNK_FEE;
  const tiers = [["t25", "Up to ¼ trailer", min2]].concat(sb.JUNK_LOAD_CURVE.map(p => ["t" + Math.round(p[0] * 100), (p[0] === 1 ? "Full trailer" : (p[0] === 0.5 ? "½ trailer" : "¾ trailer")), p[1]]));
  if (extra) tiers.push(["xload", "Each extra load", extra]);
  const names = { freon: "Fridge / freezer", mattress: "Mattress / box spring", freon_sm: "Window AC / dehumidifier", tire: "Tire", ewaste: "TV / electronics", paint: "Paint can", appliance: "Appliance" };
  const adders = Object.keys(names).filter(k => +f[k] > 0).map(k => [k, names[k], +f[k]]);
  return { tiers: tiers.map(t => ({ k: t[0], name: t[1], amt: t[2] })), adders: adders.map(a => ({ k: a[0], name: a[1], amt: a[2] })), min: min2 };
}

function nyDay(ms) { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms)); }
function money(n) { return "$" + (Math.round((+n || 0) * 100) / 100).toFixed(2).replace(/\.00$/, ""); }

/* TRUCK-ONLY LOGINS (Ray, 2026-12-02): an account with `junkOnly: true` (e.g. "Chase - truck") may use ONLY the
   crew app. The server refuses its token everywhere else (403 {junkOnly:true}): /sync, every other /api/* route,
   /invite, /helper. The flag is owner-only to set or clear (sanitizeUserWrites treats it as SENSITIVE), and a
   junkOnly account can't reach /sync anyway, so it can never clear its own flag. */
function isJunkOnly(store, userId) {
  const a = ((store && store.users) || []).find(u => u && !u.kind && !u.deleted && u.id === userId);
  return !!(a && a.junkOnly === true);
}
const JUNK_ONLY_ALLOW = [/^\/api\/junk\//, /^\/junk\/app\.(apk|json)$/, /^\/api\/upload$/, /^\/junk\/?$/, /^\/login$/, /^\/forgot$/, /^\/reset$/, /^\/health$/, /^\/api\/version$/];
function junkOnlyAllowed(pathname) { return JUNK_ONLY_ALLOW.some(r => r.test(pathname)); }

/* who may use the crew app: an account with an ACTIVE obx membership (or the super-admin owner) */
function crewAccount(store, userId) {
  const users = (store && store.users) || [];
  const acct = users.find(u => u && !u.kind && !u.deleted && u.id === userId); if (!acct) return null;
  if (acct.superAdmin) return acct;
  const mem = users.find(m => m && m.kind === "membership" && !m.deleted && m.accountId === userId && m.orgId === ORG && m.active !== false);
  return mem ? acct : null;
}
function ownerIds(store) {
  const users = (store && store.users) || [];
  const ids = users.filter(u => u && !u.kind && !u.deleted && u.superAdmin).map(u => u.id);
  users.forEach(m => { if (m && m.kind === "membership" && !m.deleted && m.orgId === ORG && m.role === "owner" && m.active !== false && ids.indexOf(m.accountId) < 0) ids.push(m.accountId); });
  return ids;
}
/* the "Who's working?" roster for the truck tablet: active obx members (logins AND no-login helpers), never a
   truck-only login, an archived helper or a deleted account. Names + ids only. */
function crewRoster(store) {
  const users = (store && store.users) || [];
  const ids = new Set(users.filter(m => m && m.kind === "membership" && !m.deleted && m.orgId === ORG && m.active !== false).map(m => m.accountId));
  return users.filter(u => u && !u.kind && !u.deleted && ids.has(u.id) && u.active !== false && u.archived !== true && u.junkOnly !== true)
    .map(u => ({ id: u.id, name: String(u.name || u.username || "Crew") }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
function crewIds(store) {
  return ((store && store.users) || []).filter(m => m && m.kind === "membership" && !m.deleted && m.orgId === ORG && m.active !== false).map(m => m.accountId);
}

/* replay the append-only log into the job's crew state */
function jobState(logs, jobId) {
  const st = { status: {}, lines: null, total: null, pay: null, photos: {}, lastItemsAt: 0, sent: {} };
  (logs || []).filter(l => l && !l.deleted && l.jobId === jobId).sort((a, b) => (a.ts || 0) - (b.ts || 0)).forEach(l => {
    const a = l.after || {};
    if (l.act === "arrived" || l.act === "started" || l.act === "done") st.status[l.act] = { ts: l.ts, by: l.userName };
    else if (l.act === "items") { st.lines = a.lines || []; st.total = +a.total || 0; st.lastItemsAt = l.ts; }
    else if (l.act === "photo" && a.photoId) (st.photos[a.key] = st.photos[a.key] || []).push(a.photoId);
    else if (l.act === "pay") st.pay = Object.assign({ ts: l.ts, by: l.userName }, a);
    else if (l.act === "sent_invoice" || l.act === "sent_review") st.sent[l.act.slice(5)] = { ts: l.ts, by: l.userName };   // the latest send wins
  });
  return st;
}
/* GPS stamp sent by the tablet with clock/status/payment actions: {lat, lng, acc, at}. Optional: an action never
   fails for a missing or bad location (the TB301FU may have no GPS chip; Wi-Fi-grade accuracy is recorded as given). */
const GEO_ACTS = ["clockin", "clockout", "arrived", "started", "done", "pay"];
function cleanGeo(g) {
  if (!g || typeof g !== "object") return null;
  const lat = +g.lat, lng = +g.lng;
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
  const acc = isFinite(+g.acc) && +g.acc >= 0 ? Math.round(+g.acc) : null, at = isFinite(+g.at) && +g.at > 0 ? Math.round(+g.at) : null;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, acc: acc, at: at };
}
function sumLines(lines) { return Math.round((lines || []).reduce((s, x) => s + (+x.amt || 0) * Math.max(1, Math.round(+x.qty || 1)), 0) * 100) / 100; }
function cleanLines(lines) {
  if (!Array.isArray(lines)) return null;
  const out = lines.slice(0, 40).map(x => ({ k: String((x && x.k) || "other").slice(0, 20), name: String((x && x.name) || "Item").slice(0, 80), amt: Math.max(0, Math.min(20000, Math.round((+(x && x.amt) || 0) * 100) / 100)), qty: Math.max(1, Math.min(99, Math.round(+(x && x.qty) || 1))) }));
  return out;
}

/* FLAG: lines removed or total lowered within 15 min before a payment. Returns a sentence or "". */
function flagCheck(logs, jobId, payTs) {
  const items = (logs || []).filter(l => l && !l.deleted && l.jobId === jobId && l.act === "items" && l.ts <= payTs && payTs - l.ts <= FLAG_WINDOW_MS);
  const hits = items.filter(l => {
    const b = l.before || {}, a = l.after || {};
    const bl = (b.lines || []).length, al = (a.lines || []).length;
    return al < bl || (+a.total || 0) < (+b.total || 0);
  });
  if (!hits.length) return "";
  const h = hits[hits.length - 1], b = h.before || {}, a = h.after || {};
  return "Lines changed " + Math.max(0, Math.round((payTs - h.ts) / 60000)) + " min before payment: " + ((b.lines || []).length) + " → " + ((a.lines || []).length) + " items, " + money(b.total) + " → " + money(a.total) + ".";
}

/* the crew's view of one job: only what the crew needs */
/* the two after-the-job texts the crew/Ray hand the customer (Ray 12/7: "right there, easy to copy"). Built HERE so
   the screens only display them. Invoice = the OBX Junk Co. hosted page; review = the junk brand's own Google link
   (obx docs "reviewlink_junk", else the org's reviewLink). Review wording = js/61's; invoice wording is new. */
const APP_ORIGIN = "https://app.jsuite.dev";
function firstNameOf(c) { const n = String((c && c.name) || "").replace(/\([^)]*\)/g, " ").trim().split(/\s+/)[0] || ""; return n.length > 1 ? n : ""; }
function reviewUrlOf(store) {   // obx docs override, else the org's review link (Settings → registry obx.reviewLink = the OBX Junk Co. Google profile)
  const d = (((store || {})[ORG] || {}).docs || []).find(x => x && x.id === "reviewlink_junk" && !x.deleted), r = ((store || {}).registry || []).find(x => x && x.id === ORG);
  const u = String((d && d.text) || (r && r.reviewLink) || ""); return /^https:\/\/\S+$/.test(u) ? u : "";
}
function custTexts(store, q, c) {
  const first = firstNameOf(c), hi = first ? "Hi " + first + ", " : "Hi, ", inv = q && q.invoiceToken ? APP_ORIGIN + "/i/" + q.invoiceToken : "", rev = reviewUrlOf(store);
  const amt = q ? money((q.finalPrice || q.total || 0)) : "";
  return { firstName: first, invoiceUrl: inv, reviewUrl: rev,
    invoiceText: inv ? hi + "thanks for having us out today. Here's your invoice for " + amt + ": " + inv : "",
    reviewText: rev ? "Hi " + (first || "there") + ", thanks again for having us out! If we did right by you, a quick review really helps our small crew: " + rev : "" };   // js/61's words, no em dash (Ray's rule)
}
/* has the customer paid? The quote's own record (an /i/ invoice or j-Suite payment) wins; else what the crew took on site. */
function paidOf(q, st) {
  const total = q ? +(q.finalPrice || q.total || 0) : 0;
  const pays = q ? (q.payments || []).filter(p => p && !p.deleted) : [];
  const got = Math.round(pays.reduce((s, p) => s + (+p.amount || 0), 0) * 100) / 100;
  if (q && (q.paid || (total > 0 && got >= total - 0.005))) {
    const last = pays[pays.length - 1] || {}, m = String(last.method || "").toLowerCase();
    return { paid: true, amount: got || total, method: /cash/.test(m) ? "cash" : /check/.test(m) ? "check" : /card|stripe|square/.test(m) ? "card" : (m ? m.slice(0, 20) : "invoice"), at: q.paidDate || last.date || "", balance: 0 };
  }
  if (st && st.pay && +st.pay.amount > 0) {
    const amt = +st.pay.amount, bal = Math.max(0, Math.round((total - amt) * 100) / 100);
    return { paid: total > 0 ? bal < 0.005 : true, amount: amt, method: String(st.pay.method || ""), at: st.pay.ts ? new Date(st.pay.ts).toISOString() : "", balance: bal, onSite: true };
  }
  return { paid: false, amount: got, method: "", at: "", balance: Math.max(0, Math.round((total - got) * 100) / 100) };
}
function jobView(store, j, logs) {
  const slab = store[ORG] || {};
  const c = (slab.customers || []).find(x => x && x.id === j.customerId) || {};
  const q = j.quoteId ? (slab.quotes || []).find(x => x && x.id === j.quoteId && !x.deleted) : null;
  const phone = c.phone || ((c.phones || [])[0] || {}).number || "";
  const qLines = q ? (q.items || []).filter(it => it && it.name).map(it => ({ k: "q", name: String(it.name), amt: +it.price || 0, qty: Math.max(1, Math.round(+it.qty || 1)) })) : [];
  const st = jobState(logs, j.id);
  return { id: j.id, title: String(j.title || "Job").replace(/\s*\(\$[\d,.]+\)\s*$/, ""), date: j.date || "", time: j.time || "", address: j.address || "",
    customer: c.name || "", phone: phone, notes: String(j.notes || "").split(/\n\s*\n\s*PAYOUT/i)[0].slice(0, 1500),
    quoteLines: qLines, quoteTotal: q ? (+q.total || 0) : null, done: !!j.done, state: st, send: custTexts(store, q, c), paid: paidOf(q, st),
    keep: q && Array.isArray(q.keep) ? q.keep.filter(k => k && k.name).slice(0, 20).map(k => ({ id: String(k.id || ""), name: String(k.name).slice(0, 80) })) : [] };   // "Keep: resale, don't dump" (names only; the $ stays Ray's)
}
function todayJobs(store, nowMs) {
  const slab = store[ORG] || {}, day = nyDay(nowMs), weekAgo = nyDay(nowMs - 7 * 864e5);
  const logs = slab.crewLog || [];
  return (slab.jobs || []).filter(j => j && !j.deleted).filter(j => {
    const days = [j.date].concat(Array.isArray(j.workDays) ? j.workDays : []).filter(Boolean);
    if (days.indexOf(day) >= 0) return true;
    return !j.done && days.some(d => d < day && d >= weekAgo);   // overdue open jobs from the last week
  }).sort((a, b) => String(a.date + (a.time || "")).localeCompare(String(b.date + (b.time || "")))).map(j => jobView(store, j, logs));
}

/* build the records for one crew action. Pure: returns {records:{crewLog,messages,timeclock}, flag, error, result} */
function buildAction(store, acct, p, nowMs, pricing) {
  p = p || {}; const slab = store[ORG] || {}, act = String(p.act || "");
  if (ACTS.indexOf(act) < 0 || act === "help") return { error: "unknown action" };
  const uname = acct.username || "Crew";
  const logs = slab.crewLog || [];
  const recs = { crewLog: [], messages: [], timeclock: [] };
  const geo = GEO_ACTS.indexOf(act) >= 0 ? cleanGeo(p.geo) : null;
  const log = (jobId, before, after, note) => { const r = { id: "cl_" + nowMs.toString(36) + crypto.randomBytes(4).toString("hex"), jobId: jobId || "", userId: acct.id, userName: uname, act: act, ts: nowMs, before: before || null, after: after || null, note: note || "", geo: geo, deleted: false, updatedAt: nowMs }; recs.crewLog.push(r); return r; };

  if (act === "clockin" || act === "clockout") {
    const open = (slab.timeclock || []).find(t => t && !t.deleted && t.userId === acct.id && t.clockIn && !t.clockOut);
    if (act === "clockin") {
      if (open) return { error: "already clocked in" };
      const jobId = p.jobId && (slab.jobs || []).some(j => j && j.id === p.jobId && !j.deleted) ? p.jobId : null;
      const e = { id: "tc_junk_" + nowMs.toString(36) + crypto.randomBytes(3).toString("hex"), jobId: jobId, userId: acct.id, userName: uname, clockIn: nowMs, clockOut: null, inLoc: geo ? { lat: geo.lat, lng: geo.lng, acc: geo.acc } : null, outLoc: null, pings: [], stops: [], computedMiles: 0, miles: null, milesConfirmed: false, milesSource: null, odoStart: null, odoEnd: null, riderRole: "none", trailerId: null, rodeWith: null, vehicleId: null, vehicle: "", vehicleOwnerId: null, invVehicleId: null, rate: 0.725, by: acct.id, source: "junk-app", updatedAt: nowMs };
      recs.timeclock.push(e); log(jobId, null, { entryId: e.id });
      return { records: recs, result: { clock: { id: e.id, clockIn: nowMs } } };
    }
    if (!open) return { error: "not clocked in" };
    const e = Object.assign({}, open, { clockOut: nowMs, updatedAt: nowMs, editedBy: acct.id, editedAt: nowMs }, geo ? { outLoc: { lat: geo.lat, lng: geo.lng, acc: geo.acc } } : {});
    recs.timeclock.push(e); log(open.jobId, { clockIn: open.clockIn }, { clockOut: nowMs });
    return { records: recs, result: { clock: null } };
  }

  const job = (slab.jobs || []).find(j => j && !j.deleted && j.id === p.jobId);
  if (!job) return { error: "job not found" };
  const st = jobState(logs, job.id);
  const post = (body, atts) => recs.messages.push(...jobPost(store, job, acct, body, atts, nowMs));

  if (act === "arrived" || act === "started" || act === "done") {
    if (st.status[act]) return { error: "already marked " + act };
    log(job.id, null, { at: nowMs });
    post({ arrived: "🚚 Arrived", started: "🔨 Started", done: "✅ Done on site (Ray: review and close the job)" }[act]);
    return { records: recs, result: {} };
  }
  if (act === "sent_invoice" || act === "sent_review") {   // tapped Send/Copy on the customer text: a record, not a gate (re-sends allowed)
    log(job.id, null, { at: nowMs });
    return { records: recs, result: { sent: act.slice(5) } };
  }
  if (act === "items") {
    const lines = cleanLines(p.lines); if (!lines) return { error: "lines required" };
    const before = st.lines ? { lines: st.lines, total: st.total } : { lines: jobView(store, job, logs).quoteLines, total: sumLines(jobView(store, job, logs).quoteLines) };
    const after = { lines: lines, total: sumLines(lines) };
    if (JSON.stringify(before) === JSON.stringify(after)) return { records: recs, result: { total: after.total } };
    log(job.id, before, after);
    return { records: recs, result: { total: after.total } };
  }
  if (act === "photo") {
    const key = CHECK_KEYS.indexOf(p.key) >= 0 ? p.key : "other";
    const pid = String(p.photoId || "");
    if (!/^[a-f0-9]{24}\.(jpg|jpeg|png|webp)$/.test(pid)) return { error: "bad photo id" };
    log(job.id, null, { key: key, photoId: pid });
    const label = (CHECKLIST.find(c => c[0] === key) || [key, "Photo"])[1];
    post("📸 " + label, [{ id: pid }]);
    return { records: recs, result: {} };
  }
  if (act === "pay") {
    if (st.pay) return { error: "payment already recorded" };
    const method = p.method === "cash" ? "cash" : (p.method === "card" ? "card" : "");
    if (!method) return { error: "card or cash only" };
    const amount = Math.round((+p.amount || 0) * 100) / 100, tip = Math.max(0, Math.round((+p.tip || 0) * 100) / 100);
    if (!(amount > 0)) return { error: "amount required" };
    const cashPhoto = String(p.cashPhotoId || "");
    if (method === "cash" && !/^[a-f0-9]{24}\.(jpg|jpeg|png|webp)$/.test(cashPhoto)) return { error: "cash needs a photo of the cash and the app screen" };
    const sqTx = method === "card" && /^[A-Za-z0-9_-]{1,64}$/.test(String(p.squareTx || "")) ? String(p.squareTx) : "";   // the Android app's Square result
    const after = { method: method, amount: amount, tip: tip, cashPhotoId: method === "cash" ? cashPhoto : "", total: st.total != null ? st.total : null, squareTx: sqTx };
    log(job.id, null, after);
    post("💳 Paid by " + method + ": " + money(amount) + (tip ? " + " + money(tip) + " tip (crew keeps it)" : "") + (st.total != null && Math.abs(st.total - amount) >= 0.01 ? " · app total was " + money(st.total) : ""), method === "cash" ? [{ id: cashPhoto }] : null);
    const allLogs = logs.concat(recs.crewLog);
    const flag = flagCheck(allLogs, job.id, nowMs);
    return { records: recs, flag: flag ? (uname + " on " + (job.title || "a job") + ": " + flag + " Paid " + method + " " + money(amount) + ".") : "", result: {} };
  }
  return { error: "unknown action" };
}

/* a crew post in the job's own thread (thr_job_<id>), creating the thread the same way js/61 does */
function jobPost(store, job, acct, body, atts, nowMs) {
  const tid = "thr_job_" + job.id, out = [];
  const msgs = ((store[ORG] || {}).messages) || [];
  const thr = msgs.find(m => m && m.kind === "thread" && m.threadId === tid && !m.deleted);
  const members = (Array.isArray(job.crew) ? job.crew.filter(Boolean) : []).concat(ownerIds(store));
  if (members.indexOf(acct.id) < 0) members.push(acct.id);
  if (!thr) out.push({ id: tid, kind: "thread", threadId: tid, title: "📋 Job: " + (job.title || "Job"), type: "dm", toStrategy: true, jobId: job.id, members: Array.from(new Set(members)), createdBy: acct.id, deleted: false, updatedAt: nowMs });
  else if (members.some(id => (thr.members || []).indexOf(id) < 0)) out.push(Object.assign({}, thr, { members: Array.from(new Set((thr.members || []).concat(members))), updatedAt: nowMs }));
  out.push({ id: "msg_junk_" + nowMs.toString(36) + crypto.randomBytes(4).toString("hex"), threadId: tid, senderId: acct.id, senderLabel: (acct.username || "Crew") + " (truck)", body: String(body || "").slice(0, 2000), ts: nowMs, attachments: (atts && atts.length) ? atts : undefined, deleted: false, updatedAt: nowMs });
  return out;
}

/* HELP: a message (+ optional photo) to the shared "Truck" thread Ray and the junkrj session read */
function buildHelp(store, acct, p, nowMs) {
  const text = String((p && p.text) || "").trim().slice(0, 2000), pid = String((p && p.photoId) || "");
  if (!text && !pid) return { error: "type a question or add a photo" };
  if (pid && !/^[a-f0-9]{24}\.(jpg|jpeg|png|webp)$/.test(pid)) return { error: "bad photo id" };
  const tid = "thr_junk_truck", msgs = ((store[ORG] || {}).messages) || [], out = [];
  const thr = msgs.find(m => m && m.kind === "thread" && m.threadId === tid && !m.deleted);
  const members = Array.from(new Set(ownerIds(store).concat(crewIds(store))));
  if (!thr) out.push({ id: tid, kind: "thread", threadId: tid, title: "🚚 Truck", type: "dm", members: members, createdBy: acct.id, deleted: false, updatedAt: nowMs });
  else if ((thr.members || []).indexOf(acct.id) < 0) out.push(Object.assign({}, thr, { members: Array.from(new Set((thr.members || []).concat([acct.id]))), updatedAt: nowMs }));
  const job = p && p.jobId ? ((store[ORG] || {}).jobs || []).find(j => j && j.id === p.jobId) : null;
  out.push({ id: "msg_junk_" + nowMs.toString(36) + crypto.randomBytes(4).toString("hex"), threadId: tid, senderId: acct.id, senderLabel: (acct.username || "Crew") + " (truck)", body: (job ? "[" + (job.title || "job") + "] " : "") + (text || "(photo)"), ts: nowMs, attachments: pid ? [{ id: pid }] : undefined, deleted: false, updatedAt: nowMs });
  const log = { id: "cl_" + nowMs.toString(36) + crypto.randomBytes(4).toString("hex"), jobId: job ? job.id : "", userId: acct.id, userName: acct.username || "Crew", act: "help", ts: nowMs, before: null, after: { text: text, photoId: pid }, note: "", deleted: false, updatedAt: nowMs };
  return { records: { messages: out, crewLog: [log], timeclock: [] }, threadId: tid };
}

/* sync guard: crewLog is server-written and append-only. Client pushes may never create, edit or delete one. */
function stripCrewLogWrites(incoming) {
  if (!incoming || typeof incoming !== "object") return incoming;
  Object.keys(incoming).forEach(k => { const s = incoming[k]; if (s && typeof s === "object" && !Array.isArray(s) && Array.isArray(s.crewLog)) delete s.crewLog; });
  return incoming;
}

/* ---- the HTTP side. ctx = server helpers, passed in so this file never requires sync-server.js ---- */
function make(ctx) {
  let pricingCache = null;
  const pricing = () => {
    if (pricingCache) return pricingCache;
    try { const f = fs.readdirSync(path.join(ctx.root, "js")).find(n => /^21-junk/.test(n)); pricingCache = junkPricing(fs.readFileSync(path.join(ctx.root, "js", f), "utf8")); } catch (e) { pricingCache = null; }
    return pricingCache;
  };
  const J = (res, code, o) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(o)); };
  const devices = junkDevice.makeDevices({ root: ctx.root, file: ctx.deviceFile, trackDir: ctx.trackDir, distDir: ctx.distDir });
  /* two ways in: a person's own login (Bearer <user token>), or the truck tablet's DEVICE token
     (Authorization: Device <token>) plus the PERSON SESSION the tablet got from a right PIN (X-Junk-Session).
     The actor comes from the session, never from a bare person id; the person must still be on the obx crew
     roster. needPerson=false is only for the roster/unlock/lock calls and the GPS track (the truck's, not a person's). */
  function deviceTok(req) { const m = /^Device\s+(\S+)$/i.exec(String(req.headers.authorization || "")); return m ? m[1] : ""; }
  function auth(req, needPerson) {
    const dtok = deviceTok(req);
    if (dtok) {
      const now = Date.now(), dev = devices.auth(dtok, now); if (!dev) return null;
      const store = ctx.loadStore();
      if (needPerson === false) return { store: store, acct: null, device: dev };
      const pid = devices.sessionPerson(String(req.headers["x-junk-session"] || ""), dev.id, now, "s");
      if (!pid || !crewRoster(store).some(r => r.id === pid)) return { store: store, acct: null, device: dev, noPerson: true };
      const acct = ((store.users) || []).find(u => u && !u.kind && u.id === pid);
      return { store: store, acct: Object.assign({}, acct, { username: acct.name || acct.username }), device: dev };
    }
    const tok = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const uid = ctx.userForToken(tok); if (!uid) return null;
    const store = ctx.loadStore(); const acct = crewAccount(store, uid);
    return acct ? { store: store, acct: acct } : null;
  }
  /* open clock entries started on this tablet = who's on the truck right now */
  function truckOn(store, devId) {
    return ((store[ORG] || {}).timeclock || []).filter(t => t && !t.deleted && t.deviceId === devId && t.clockIn && !t.clockOut);
  }
  function ownerAuth(req, superOnly) {
    const tok = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const uid = ctx.userForToken(tok); if (!uid) return null;
    const store = ctx.loadStore();
    const me = ((store.users) || []).find(u => u && !u.kind && !u.deleted && u.id === uid);
    if (!me) return null;
    if (me.superAdmin) return { store: store, acct: me };
    return (!superOnly && ownerIds(store).indexOf(uid) >= 0) ? { store: store, acct: me } : null;
  }
  const pairTries = new Map();   // ip -> [timestamps]; 10 tries per 10 min per address, 40 overall
  let pairAll = [];
  function pairLimited(ip, now) {
    const w = 10 * 60 * 1000, a = (pairTries.get(ip) || []).filter(t => now - t < w);
    pairAll = pairAll.filter(t => now - t < w);
    if (a.length >= 10 || pairAll.length >= 40) return true;
    a.push(now); pairAll.push(now); pairTries.set(ip, a); return false;
  }
  function commit(store, records) {
    const patch = { [ORG]: {} };
    Object.keys(records).forEach(k => { if (records[k] && records[k].length) patch[ORG][k] = records[k]; });
    const merged = ctx.mergeState(store, patch);
    ctx.saveStore(merged);
    return merged;
  }
  /* the truck-only gate, run first for every request. Returns true when it has refused the request. Cheap: only
     looks anything up when a token is present AND the path is outside the crew app; the junkOnly id set is
     cached until data.json changes. */
  let joCache = { mtime: -1, ids: new Set() };
  function junkOnlyIds() {
    let mt = 0; try { mt = fs.statSync(ctx.dataFile).mtimeMs; } catch (e) { mt = -2; }
    if (mt !== joCache.mtime || mt === -2) {
      const st = ctx.loadStore();
      joCache = { mtime: mt, ids: new Set(((st && st.users) || []).filter(u => u && !u.kind && !u.deleted && u.junkOnly === true).map(u => u.id)) };
    }
    return joCache.ids;
  }
  function gate(req, res) {
    const pathname = req.url.split("?")[0];
    if (junkOnlyAllowed(pathname)) return false;
    let tok = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!tok) { const m = /[?&]token=([^&]+)/.exec(req.url); if (m) { try { tok = decodeURIComponent(m[1]); } catch (e) { tok = m[1]; } } }
    if (!tok) return false;
    const uid = ctx.userForToken(tok); if (!uid) return false;
    if (!junkOnlyIds().has(uid)) return false;
    J(res, 403, { error: "This login is for the truck tablet. Open /junk.", junkOnly: true });
    return true;
  }
  function serveShell(req, res) {
    fs.readFile(path.join(ctx.root, "junk.html"), (err, buf) => {
      if (err) { res.writeHead(404); return res.end("junk.html missing"); }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
      res.end(buf.toString("utf8").replace(/(src=")(js\/junk\/[^"?]+\.js)(")/g, "$1$2?b=" + (ctx.build || "") + "$3"));
    });
  }
  function handle(req, res) {
    const route = req.url.split("?")[0].slice("/api/junk/".length);
    const now = Date.now();
    /* --- pairing (no login: the one-time code IS the proof) --- */
    if (req.method === "POST" && route === "pair") {
      const ip = String(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || (req.socket && req.socket.remoteAddress) || "").split(",")[0].trim();
      if (pairLimited(ip, now)) return J(res, 429, { error: "Too many tries. Wait 10 minutes." });
      return ctx.readBodyUtf8(req, 4096, (body) => {
        let p; try { p = JSON.parse(body); } catch (e) { return J(res, 400, { error: "bad json" }); }
        const r = devices.pair(p && p.code, p && p.name, Date.now());
        return r.error ? J(res, 400, r) : J(res, 200, Object.assign({ ok: true }, r));
      });
    }
    /* --- owner: pairing codes, the device list, revoke; super-admin: read a day's GPS track --- */
    if (route === "paircode" || route === "devices" || route === "devices/revoke" || route === "pins" || route === "pins/reset" || (req.method === "GET" && route === "track")) {
      const o = ownerAuth(req, route === "track");
      if (!o) return J(res, 403, { error: route === "track" ? "Ray only" : "owners only" });
      if (req.method === "POST" && route === "paircode") return J(res, 200, Object.assign({ ok: true }, devices.newCode(o.acct.id, now)));
      if (req.method === "GET" && route === "devices") return J(res, 200, { ok: true, devices: devices.list() });
      if (req.method === "GET" && route === "pins") return J(res, 200, { ok: true, crew: crewRoster(o.store).map(c => ({ id: c.id, name: c.name, hasPin: devices.hasPin(c.id) })) });
      if (req.method === "POST" && route === "pins/reset") {
        return ctx.readBodyUtf8(req, 4096, (body) => {
          let p; try { p = JSON.parse(body); } catch (e) { return J(res, 400, { error: "bad json" }); }
          const id = String((p && p.id) || "");
          if (!crewRoster(ctx.loadStore()).some(r => r.id === id)) return J(res, 404, { error: "not on the crew" });
          devices.resetPin(id, Date.now());
          return J(res, 200, { ok: true });
        });
      }
      if (req.method === "GET" && route === "track") {
        const day = (/[?&]day=(\d{4}-\d{2}-\d{2})/.exec(req.url) || [])[1] || nyDay(now);
        return J(res, 200, { ok: true, day: day, points: devices.trackRead(day) || [] });
      }
      if (req.method === "POST" && route === "devices/revoke") {
        return ctx.readBodyUtf8(req, 4096, (body) => {
          let p; try { p = JSON.parse(body); } catch (e) { return J(res, 400, { error: "bad json" }); }
          return devices.revoke(String((p && p.id) || ""), Date.now()) ? J(res, 200, { ok: true }) : J(res, 404, { error: "no such device" });
        });
      }
      return J(res, 404, { error: "not found" });
    }
    /* --- the tablet: who's on the crew (device token only, no person yet) --- */
    if (req.method === "GET" && route === "crew") {
      const d = auth(req, false);
      if (!d || !d.device) return J(res, 403, { error: "this tablet isn't paired" });
      return J(res, 200, { ok: true, device: { id: d.device.id, name: d.device.name }, crew: crewRoster(d.store).map(c => Object.assign({}, c, { hasPin: devices.hasPin(c.id) })) });
    }
    /* --- the tablet: PIN → person session (first time on any tablet: set the PIN) --- */
    if (req.method === "POST" && route === "unlock") {
      const d = auth(req, false);
      if (!d || !d.device) return J(res, 403, { error: "this tablet isn't paired" });
      return ctx.readBodyUtf8(req, 4096, (body) => {
        let p; try { p = JSON.parse(body); } catch (e) { return J(res, 400, { error: "bad json" }); }
        const pid = String((p && p.person) || ""), who = crewRoster(ctx.loadStore()).find(r => r.id === pid);
        if (!who) return J(res, 404, { error: "Not on the crew." });
        const r = devices.unlock(d.device.id, pid, p && p.pin, Date.now(), !!(p && p.set));
        if (r.error) return J(res, r.code || 400, { error: r.error, needSet: !!r.needSet, left: r.left, retryAt: r.retryAt });
        return J(res, 200, { ok: true, person: who, session: r.session, track: r.track, expiresAt: r.expiresAt });
      });
    }
    /* --- the tablet: "Who's working?" asked again → end this person session --- */
    if (req.method === "POST" && route === "lock") {
      const d = auth(req, false);
      if (!d || !d.device) return J(res, 403, { error: "this tablet isn't paired" });
      devices.endSession(String(req.headers["x-junk-session"] || ""), Date.now());
      return J(res, 200, { ok: true });
    }
    /* --- GPS track batch from the app's foreground service. The tablet tracks the TRUCK: device token only
       (a person token in the header is ignored, so a handoff or one person's clock-out doesn't break the track).
       Taken only while someone is clocked in ON THIS TABLET; each point names everyone on the clock right then. */
    if (req.method === "POST" && route === "track") {
      const d = auth(req, false);
      if (!d || !d.device) return J(res, 403, { error: "the tablet only" });
      const on = truckOn(d.store, d.device.id);
      if (!on.length) return J(res, 409, { error: "nobody is clocked in on this truck", clockedOut: true });
      return ctx.readBodyUtf8(req, 2e6, (body) => {
        let p; try { p = JSON.parse(body); } catch (e) { return J(res, 400, { error: "bad json" }); }
        const r = devices.trackWrite({ deviceId: d.device.id, on: on.map(t => ({ uid: t.userId, tc: t.id })) }, p && p.points, Date.now());
        return r.error ? J(res, r.error === "points required" ? 400 : 507, r) : J(res, 200, Object.assign({ ok: true }, r));
      });
    }
    const a = auth(req, true);
    if (a && a.noPerson) return J(res, 403, { error: "Pick who's working first.", pickPerson: true });
    if (!a) return J(res, 403, { error: "this account can't use the crew app" });
    /* --- photo upload for the tablet (a device token isn't a j-Suite login, so the shared /api/upload refuses it) --- */
    if (req.method === "POST" && route === "upload") {
      return ctx.readBodyUtf8(req, 14e6, (body) => {
        let p; try { p = JSON.parse(body); } catch (e) { return J(res, 400, { error: "bad json" }); }
        const m = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String((p && p.dataUrl) || ""));
        if (!m) return J(res, 400, { error: "photo (jpg/png/webp) only" });
        const buf = Buffer.from(m[2], "base64");
        if (!buf.length || buf.length > 10e6) return J(res, 413, { error: "photo too big (max 10MB)" });
        const dir = path.join(ctx.root, "uploads"); try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
        const id = crypto.randomBytes(12).toString("hex") + "." + (m[1] === "jpeg" ? "jpg" : m[1]);
        try { fs.writeFileSync(path.join(dir, id), buf); } catch (e) { return J(res, 500, { error: "write failed" }); }
        return J(res, 200, { ok: true, id: id, url: "/uploads/" + id });
      });
    }
    if (req.method === "GET" && route === "today") {
      const slab = a.store[ORG] || {};
      const open = (slab.timeclock || []).find(t => t && !t.deleted && t.userId === a.acct.id && t.clockIn && !t.clockOut);
      const jobs = todayJobs(a.store, now);
      const send = () => J(res, 200, { ok: true, me: { id: a.acct.id, name: a.acct.username }, device: a.device ? { id: a.device.id, name: a.device.name } : null, day: nyDay(now), jobs: jobs, clock: open ? { id: open.id, clockIn: open.clockIn } : null, truck: a.device ? { on: truckOn(a.store, a.device.id).map(t => ({ id: t.userId, name: t.userName || t.userId })) } : null, pricing: pricing(), checklist: CHECKLIST.map(c => ({ k: c[0], label: c[1] })) });
      if (!ctx.jobSplits) return send();
      return ctx.jobSplits(a.store, ORG, jobs.map(x => x.id), sp => { jobs.forEach(x => { x.myPay = ctx.myPay(sp[x.id], a.acct.id); }); send(); });   // the viewer's own share only
    }
    if (req.method === "POST" && (route === "act" || route === "help")) {
      return ctx.readBodyUtf8(req, 1e5, (body) => {
        let p; try { p = JSON.parse(body); } catch (e) { return J(res, 400, { error: "bad json" }); }
        const store = ctx.loadStore();   // fresh read right before the write
        const built = route === "help" ? buildHelp(store, a.acct, p, now) : buildAction(store, a.acct, p, now, pricing());
        if (built.error) return J(res, 400, { error: built.error });
        if (a.device) ["crewLog", "timeclock"].forEach(k => (built.records[k] || []).forEach(r => { r.deviceId = a.device.id; }));
        let merged;
        try { merged = commit(store, built.records); } catch (e) { return J(res, 500, { error: "save failed" }); }
        if (a.device && route === "act" && p.act === "clockout") { try { devices.endPerson(a.device.id, a.acct.id, Date.now()); } catch (e) {} }   // clock-out ends this person's session + GPS on this tablet
        const tids = Array.from(new Set((built.records.messages || []).filter(m => !m.kind).map(m => m.threadId)));
        tids.forEach(t => { try { ctx.pushNotify(merged, ORG, t, a.acct.id).catch(() => {}); } catch (e) {} });
        if (built.flag) {
          try {
            const owners = ownerIds(merged);
            const msg = ctx.ceoBuildMessage({ biz: ORG, to: owners[0], members: owners, threadId: "thr_junk_flags", title: "Junk app flags", senderLabel: "Junk app", body: "⚠️ " + built.flag }, merged);
            const m2 = commit(merged, { messages: msg.records });
            ctx.pushNotify(m2, ORG, msg.threadId, "__ceo__").catch(() => {});
          } catch (e) {}
        }
        const fresh = ctx.loadStore(); const job = p.jobId ? ((fresh[ORG] || {}).jobs || []).find(j => j && j.id === p.jobId) : null;
        return J(res, 200, Object.assign({ ok: true }, built.result || {}, job ? { job: jobView(fresh, job, (fresh[ORG] || {}).crewLog || []) } : {}));
      });
    }
    return J(res, 404, { error: "not found" });
  }
  return { handle: handle, serveShell: serveShell, gate: gate, serveDist: devices.serveDist, devices: devices };
}

module.exports = { make, paidOf, custTexts, firstNameOf, reviewUrlOf, crewRoster, isJunkOnly, junkOnlyAllowed, cleanGeo, GEO_ACTS, junkPricing, constFrom, nyDay, crewAccount, ownerIds, crewIds, jobState, sumLines, cleanLines, flagCheck, jobView, todayJobs, buildAction, buildHelp, jobPost, stripCrewLogWrites, CHECKLIST, FLAG_WINDOW_MS };
