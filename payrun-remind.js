/* payrun-remind.js — the Friday 8 AM "Payout run ready" ping to Ray (owner-only DM), behind a flag: it does nothing
   unless the org's financeConfig doc has payrunRemind (the On/Off switch on the /obx Payout run screen).
   Same numbers as the screen (payrun-engine.js → js/207). READ-ONLY on the store; posts ONE message through the
   token-gated /api/ceo/message route, like standup-post.js and Sentinel.
   crontab: 0 8 * * 5  node payrun-remind.js --org=obx --live   (no --live = print, don't post) */
const fs = require("fs"), path = require("path"), http = require("http");
process.on("unhandledRejection", () => {});
const args = process.argv.slice(2);
const ORG = (args.find(a => a.startsWith("--org=")) || "--org=obx").slice(6);
const LIVE = args.indexOf("--live") >= 0;

/* pure: the message text from a payrunBuild result */
function remindText(b) {
  const m = c => "$" + (Math.round(c) / 100).toFixed(2).replace(/\.00$/, "");
  const who = b.people.filter(p => p.pay + p.reimbPay > 0 && !p.archived).map(p => p.name + " " + m(p.pay + p.reimbPay));
  return "Payout run ready: " + (who.length ? who.join(", ") : "nobody to pay") + ". Tax reserve " + m(b.totals.taxNow) + "."
    + (b.flags.length ? " " + b.flags.length + " thing" + (b.flags.length === 1 ? "" : "s") + " to fix first." : "") + " Open app.jsuite.dev/obx → 💵 Pay.";
}
function ownerId(store) {
  const users = store.users || [], sa = users.find(u => u && !u.kind && !u.deleted && u.superAdmin);
  if (sa) return sa.id;
  const mem = users.find(u => u && u.kind === "membership" && u.orgId === ORG && u.role === "owner" && u.active !== false);
  return mem ? mem.accountId : "";
}
if (require.main === module) {
  const store = require(path.join(__dirname, "sync-server.js")).loadStore();
  const slab = store[ORG]; if (!slab) { console.log("no org " + ORG); process.exit(1); }
  const cfg = (slab.docs || []).find(x => x && x.id === "financeConfig" && !x.deleted) || {};
  if (!cfg.payrunRemind) { console.log("payout-run reminder is off for " + ORG); process.exit(0); }
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const b = require("./payrun-engine.js").run(store, ORG, "build", { today: day });
  const text = remindText(b), oid = ownerId(store);
  console.log("[" + new Date().toISOString().slice(0, 16) + "] " + ORG + ": " + text);
  if (b.recorded) { console.log("already recorded today"); process.exit(0); }
  if (!LIVE) process.exit(0);
  let ceo = {}; try { ceo = JSON.parse(fs.readFileSync(path.join(__dirname, "ceo-config.json"), "utf8")); } catch (e) {}
  if (!ceo.writeToken || !oid) { console.log("no writeToken or owner"); process.exit(1); }
  const payload = JSON.stringify({ biz: ORG, threadId: "thr_payrun_" + ORG, title: "Payout run", senderLabel: "Payout run", to: oid, members: [oid], body: text });
  const req = http.request({ host: "127.0.0.1", port: 4000, path: "/api/ceo/message", method: "POST", headers: { "content-type": "application/json", "authorization": "Bearer " + ceo.writeToken, "content-length": Buffer.byteLength(payload) } }, res => {
    let s = ""; res.on("data", c => s += c); res.on("end", () => { console.log("posted " + res.statusCode); process.exit(res.statusCode === 200 ? 0 : 1); });
  });
  req.on("error", e => { console.log("post failed: " + e.message); process.exit(1); });
  req.write(payload); req.end();
}
module.exports = { remindText, ownerId };
