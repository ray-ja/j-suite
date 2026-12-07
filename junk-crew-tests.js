// node junk-crew-tests.js — OBX Junk Co. crew app (junk-crew.js + the crewLog collection)
const fs = require("fs"), path = require("path"), { EventEmitter } = require("events");
const jc = require("./junk-crew.js");
let pass = 0, fail = 0;
const ok = (n, c) => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL " + n); } };

const NOW = Date.parse("2026-12-03T15:00:00Z"), TODAY = "2026-12-03";
function fixture() {
  return {
    obx: {
      customers: [{ id: "c1", name: "Pat Couch", phones: [{ label: "mobile", number: "(252) 555-0101" }], email: "pat@x.com", notes: "secret", updatedAt: 1 }, { id: "c2", name: "Other Person", phone: "(252) 555-0199", updatedAt: 1 }],
      quotes: [{ id: "q1", customerId: "c1", items: [{ name: "Couch haul", price: 285, qty: 1, cost: 40 }], total: 285, updatedAt: 1 }, { id: "q2", customerId: "c2", items: [{ name: "Big job", price: 900, qty: 1 }], total: 900, updatedAt: 1 }],
      jobs: [
        { id: "j1", title: "Couches — Pat Couch ($285)", customerId: "c1", quoteId: "q1", address: "1 Beach Rd, Kitty Hawk, NC", date: TODAY, time: "10:00", crew: ["chase"], done: false, notes: "Two couches upstairs.\n\nPAYOUT (Ray): Chase $100, Ray $185.", updatedAt: 1 },
        { id: "j2", title: "Old open job", customerId: "c2", quoteId: "q2", address: "2 Sound Rd", date: "2026-11-30", done: false, updatedAt: 1 },
        { id: "j3", title: "Ancient open job", customerId: "c2", date: "2026-10-01", done: false, updatedAt: 1 },
        { id: "j4", title: "Tomorrow", customerId: "c2", date: "2026-12-04", done: false, updatedAt: 1 },
        { id: "j5", title: "Deleted", customerId: "c2", date: TODAY, deleted: true, updatedAt: 1 }],
      properties: [{ id: "p1", updatedAt: 1 }], timeclock: [], messages: [], crewLog: [] },
    jam: { customers: [{ id: "jc", name: "Jam cust", updatedAt: 1 }], quotes: [], jobs: [] },
    users: [{ id: "ray", username: "Rj", role: "owner", superAdmin: true, updatedAt: 1 }, { id: "chase", username: "Chase", role: "crew", updatedAt: 1 }, { id: "pierce", username: "Pierce", role: "crew", updatedAt: 1 }, { id: "gone", username: "Gone", role: "crew", updatedAt: 1 }, { id: "jamonly", username: "J", role: "crew", updatedAt: 1 },
      { id: "m1", kind: "membership", orgId: "obx", accountId: "ray", role: "owner", active: true, updatedAt: 1 }, { id: "m2", kind: "membership", orgId: "obx", accountId: "chase", role: "crew", active: true, updatedAt: 1 }, { id: "m3", kind: "membership", orgId: "obx", accountId: "pierce", role: "crew", active: true, updatedAt: 1 }, { id: "m4", kind: "membership", orgId: "obx", accountId: "gone", role: "crew", active: false, updatedAt: 1 }, { id: "m5", kind: "membership", orgId: "jam", accountId: "jamonly", role: "crew", active: true, updatedAt: 1 }],
    registry: [{ id: "obx", name: "OBX", updatedAt: 1 }, { id: "jam", name: "Jam", updatedAt: 1 }]
  };
}
const PRICING = jc.junkPricing(fs.readFileSync(path.join(__dirname, "js", fs.readdirSync(path.join(__dirname, "js")).find(n => /^21-junk/.test(n))), "utf8"));
const apply = (s, built) => { Object.keys(built.records).forEach(k => { (s.obx[k] = s.obx[k] || []).push(...built.records[k].filter(r => !(s.obx[k] || []).some(x => x.id === r.id))); built.records[k].forEach(r => { const i = s.obx[k].findIndex(x => x.id === r.id); s.obx[k][i] = r; }); }); return s; };

console.log("\n--- pricing comes from js/21, not a copy ---");
ok("tiers read from JUNK_LOAD_CURVE + the two-person minimum", PRICING && PRICING.tiers.map(t => t.amt).join() === "285,350,450,525,450" && PRICING.min === 285);
ok("special-item fees read from JUNK_FEE (fridge 25, mattress 50, window AC 25)", ["freon:25", "mattress:50", "freon_sm:25"].every(s => PRICING.adders.some(a => a.k + ":" + a.amt === s)));

console.log("\n--- who can use it ---");
const S0 = fixture();
ok("active obx crew may use it", !!jc.crewAccount(S0, "chase") && !!jc.crewAccount(S0, "pierce"));
ok("the super-admin owner may use it", !!jc.crewAccount(S0, "ray"));
ok("an inactive member, a jam-only member and an unknown id may NOT", !jc.crewAccount(S0, "gone") && !jc.crewAccount(S0, "jamonly") && !jc.crewAccount(S0, "nobody"));

console.log("\n--- today's list is scoped ---");
const list = jc.todayJobs(S0, NOW);
ok("today + open jobs from the last week only (no ancient, future or deleted jobs)", list.map(j => j.id).join() === "j2,j1");
const v = list.find(j => j.id === "j1");
ok("customer name + phone come through", v.customer === "Pat Couch" && v.phone === "(252) 555-0101");
ok("payout notes and the price in the title are stripped", v.notes === "Two couches upstairs." && v.title === "Couches — Pat Couch");
ok("no email, customer notes, costs or other fields leak", !/pat@x\.com|secret|"cost"/.test(JSON.stringify(list)) && !("email" in v));
ok("quote lines + total come through for pricing", v.quoteLines.length === 1 && v.quoteLines[0].amt === 285 && v.quoteTotal === 285);

console.log("\n--- actions (append-only log, the job record is never written) ---");
let S = fixture(); const chase = jc.crewAccount(S, "chase"), jobBefore = JSON.stringify(S.obx.jobs);
let b = jc.buildAction(S, chase, { act: "arrived", jobId: "j1" }, NOW, PRICING);
ok("arrived → one log record + a post in the job thread (thread created)", b.records.crewLog.length === 1 && b.records.messages.some(m => m.kind === "thread" && m.threadId === "thr_job_j1") && b.records.messages.some(m => !m.kind && /Arrived/.test(m.body)));
ok("the job thread includes the owner and the crew member", b.records.messages.find(m => m.kind).members.indexOf("ray") >= 0 && b.records.messages.find(m => m.kind).members.indexOf("chase") >= 0);
apply(S, b);
ok("arrived twice is refused", !!jc.buildAction(S, chase, { act: "arrived", jobId: "j1" }, NOW + 1, PRICING).error);
const lines4 = [{ k: "t75", name: "¾ trailer", amt: 450, qty: 1 }, { k: "freon", name: "Fridge", amt: 25, qty: 2 }, { k: "mattress", name: "Mattress", amt: 50, qty: 1 }];
b = jc.buildAction(S, chase, { act: "items", jobId: "j1", lines: lines4 }, NOW + 60e3, PRICING); apply(S, b);
let st = jc.jobState(S.obx.crewLog, "j1");
ok("items: total is summed server-side (450 + 2×25 + 50 = 550)", st.total === 550 && st.lines.length === 3);
ok("items log keeps before (the quote) and after", b.records.crewLog[0].before.total === 285 && b.records.crewLog[0].after.total === 550);
ok("bad lines are cleaned (negative price → 0, qty clamped)", jc.cleanLines([{ name: "x", amt: -5, qty: 500 }])[0].amt === 0 && jc.cleanLines([{ amt: 1, qty: 500 }])[0].qty === 99);
b = jc.buildAction(S, chase, { act: "photo", jobId: "j1", key: "before", photoId: "a".repeat(24) + ".jpg" }, NOW + 90e3, PRICING); apply(S, b);
ok("photo: logged under its checklist key and posted with the attachment", jc.jobState(S.obx.crewLog, "j1").photos.before.length === 1 && b.records.messages.some(m => (m.attachments || [])[0] && m.attachments[0].id === "a".repeat(24) + ".jpg"));
ok("a bad photo id is refused", !!jc.buildAction(S, chase, { act: "photo", jobId: "j1", key: "before", photoId: "../data.json" }, NOW, PRICING).error);
ok("checks are refused (card or cash only)", /card or cash/.test(jc.buildAction(S, chase, { act: "pay", jobId: "j1", method: "check", amount: 550 }, NOW, PRICING).error));
ok("cash without a photo is refused", /photo/.test(jc.buildAction(S, chase, { act: "pay", jobId: "j1", method: "cash", amount: 550 }, NOW, PRICING).error));
b = jc.buildAction(S, chase, { act: "pay", jobId: "j1", method: "card", amount: 550, tip: 20 }, NOW + 40 * 60e3, PRICING); apply(S, b);
ok("card payment recorded with the tip kept separate, no flag after a price RAISE", jc.jobState(S.obx.crewLog, "j1").pay.amount === 550 && jc.jobState(S.obx.crewLog, "j1").pay.tip === 20 && !b.flag);
ok("payment posts in the job thread and says the crew keeps the tip", b.records.messages.some(m => /Paid by card: \$550 \+ \$20 tip/.test(m.body)));
ok("a second payment is refused", !!jc.buildAction(S, chase, { act: "pay", jobId: "j1", method: "card", amount: 1 }, NOW + 41 * 60e3, PRICING).error);
ok("the job, quote and customer records were never touched", JSON.stringify(S.obx.jobs) === jobBefore);

console.log("\n--- the flag rule ---");
let F = fixture(); const pierce = jc.crewAccount(F, "pierce");
apply(F, jc.buildAction(F, pierce, { act: "items", jobId: "j1", lines: lines4 }, NOW, PRICING));
apply(F, jc.buildAction(F, pierce, { act: "items", jobId: "j1", lines: [lines4[0]] }, NOW + 10 * 60e3, PRICING));
b = jc.buildAction(F, pierce, { act: "pay", jobId: "j1", method: "card", amount: 450 }, NOW + 14 * 60e3, PRICING);
ok("items trimmed 4 min before payment → flag for Ray", /Lines changed 4 min before payment: 3 → 1 items, \$550 → \$450/.test(b.flag) && /Pierce/.test(b.flag));
let G = fixture();
apply(G, jc.buildAction(G, pierce, { act: "items", jobId: "j1", lines: lines4 }, NOW, PRICING));
apply(G, jc.buildAction(G, pierce, { act: "items", jobId: "j1", lines: [lines4[0]] }, NOW + 60e3, PRICING));
ok("a trim more than 15 min before payment is not flagged", !jc.buildAction(G, pierce, { act: "pay", jobId: "j1", method: "card", amount: 450 }, NOW + 30 * 60e3, PRICING).flag);

console.log("\n--- clock + help ---");
let C = fixture();
b = jc.buildAction(C, chase, { act: "clockin", jobId: "j1" }, NOW, PRICING); apply(C, b);
const e = C.obx.timeclock[0];
ok("clock in writes a timeclock entry in the app's shape", e && e.userId === "chase" && e.clockIn === NOW && e.clockOut === null && e.jobId === "j1" && Array.isArray(e.pings) && e.source === "junk-app");
ok("clocking in twice is refused", !!jc.buildAction(C, chase, { act: "clockin" }, NOW + 1, PRICING).error);
b = jc.buildAction(C, chase, { act: "clockout" }, NOW + 3600e3, PRICING); apply(C, b);
ok("clock out closes the same entry", C.obx.timeclock.length === 1 && C.obx.timeclock[0].clockOut === NOW + 3600e3);
const h = jc.buildHelp(C, chase, { text: "Trailer won't come off the ball", jobId: "j1" }, NOW);
ok("help posts to the Truck thread (owner + crew members) and logs it", h.threadId === "thr_junk_truck" && h.records.messages[0].members.indexOf("ray") >= 0 && h.records.messages[0].members.indexOf("pierce") >= 0 && /\[Couches/.test(h.records.messages[1].body) && h.records.crewLog[0].act === "help");
ok("empty help is refused", !!jc.buildHelp(C, chase, {}, NOW).error);
{ const T = fixture(); apply(T, jc.buildAction(T, chase, { act: "sent_invoice", jobId: "j1" }, NOW, PRICING));
  apply(T, jc.buildAction(T, pierce, { act: "sent_review", jobId: "j1" }, NOW + 5e3, PRICING));
  apply(T, jc.buildAction(T, chase, { act: "sent_invoice", jobId: "j1" }, NOW + 9e3, PRICING));
  const ss = jc.jobState(T.obx.crewLog, "j1").sent;
  ok("Send/Copy is logged: state.sent shows who and when, the latest send wins", ss.invoice.ts === NOW + 9e3 && ss.invoice.by === "Chase" && ss.review.by === "Pierce" && !!jc.buildAction(T, chase, { act: "sent_review", jobId: "nope" }, NOW, PRICING).error); }

console.log("\n--- the HTTP side (in-memory store) ---");
let MEM = fixture(); const saved = [];
MEM.obx.jobs[0].date = jc.nyDay(Date.now()); MEM.obx.jobs[1].date = jc.nyDay(Date.now() - 2 * 864e5); MEM.obx.jobs[4].date = jc.nyDay(Date.now()); MEM.obx.jobs[3].date = jc.nyDay(Date.now() + 864e5);   // "Tomorrow" stays tomorrow, whatever day the suite runs
const t = require("./sync-server.js");
const ctx = { root: __dirname, loadStore: () => JSON.parse(JSON.stringify(MEM)), saveStore: (x) => { MEM = JSON.parse(JSON.stringify(x)); saved.push(1); }, mergeState: t.mergeState, userForToken: (tok) => ({ TCHASE: "chase", TGONE: "gone" })[tok] || null, ceoBuildMessage: t.ceoBuildMessage, pushNotify: () => Promise.resolve(), readBodyUtf8: t.readBodyUtf8 };
const H = jc.make(ctx);
function call(method, url, tok, body) {
  return new Promise(res => {
    const req = new EventEmitter(); req.method = method; req.url = url; req.headers = tok ? { authorization: "Bearer " + tok } : {};
    const out = { code: 0, body: "", writeHead(c) { this.code = c; }, end(b) { this.body = b || ""; res({ code: this.code, json: (() => { try { return JSON.parse(this.body); } catch (e) { return null; } })() }); } };
    H.handle(req, out);
    process.nextTick(() => { if (body !== undefined) req.emit("data", Buffer.from(JSON.stringify(body))); req.emit("end"); });
  });
}
(async () => {
  let r = await call("GET", "/api/junk/today", "TGONE");
  ok("an inactive member gets 403", r.code === 403);
  r = await call("GET", "/api/junk/today", null);
  ok("no token gets 403", r.code === 403);
  r = await call("GET", "/api/junk/today", "TCHASE");
  ok("crew gets today's jobs, the pricing and the checklist, nothing else", r.code === 200 && r.json.jobs.length === 2 && r.json.pricing.tiers.length === 5 && r.json.checklist.length === 9 && !("customers" in r.json) && !("quotes" in r.json));
  ok("the response carries no jam data", !/Jam cust/.test(JSON.stringify(r.json)));
  { // the viewer's own pay from the job (stub engine; the real engine is exercised in apps-api-tests)
    const SP = { j1: { basis: "estimate", cents: { amount: 28500, hardCosts: 0, tax: 7125, business: 4275 }, per: { chase: { field: 13680, sales: 0, admin: 0 }, ray: { field: 0, sales: 2565, admin: 855 } } } };
    const H5 = jc.make(Object.assign({}, ctx, { jobSplits: (st, org, ids, cb) => cb(SP), myPay: require("./job-splits.js").myPay }));
    const r5 = await new Promise(res => { const req = new EventEmitter(); req.method = "GET"; req.url = "/api/junk/today"; req.headers = { authorization: "Bearer TCHASE" };
      H5.handle(req, { writeHead(c) { this.code = c; }, end(b) { res({ code: this.code, json: JSON.parse(b) }); } }); process.nextTick(() => req.emit("end")); });
    const j1 = r5.json.jobs.find(x => x.id === "j1"), raw = JSON.stringify(r5.json);
    ok("crew see their OWN pay from the job ($136.80, estimate) and nobody else's", j1.myPay && j1.myPay.amount === 136.8 && j1.myPay.basis === "estimate" && !/25\.65|8\.55|2565|855|"ray"/.test(raw.replace(/"me":\{[^}]*\}/, "")) && !("payouts" in j1));
    ok("a job the viewer isn't on shows no pay line", r5.json.jobs.filter(x => x.id !== "j1").every(x => x.myPay === null));
  }
  ok("paid status: an invoice-paid quote reads paid by card even with nothing taken on site", (p => p.paid && p.method === "card" && p.balance === 0 && p.amount === 175)(jc.paidOf({ total: 175, paid: true, paidDate: "2026-12-07", payments: [{ amount: 175, method: "Stripe card" }] }, { pay: null })));
  ok("paid status: on-site cash in full reads paid; a part payment shows the balance; nothing yet reads unpaid", jc.paidOf({ total: 285, payments: [] }, { pay: { amount: 285, method: "cash", ts: 1 } }).paid && (p => !p.paid && p.balance === 85)(jc.paidOf({ total: 285, payments: [] }, { pay: { amount: 200, method: "card", ts: 1 } })) && (p => !p.paid && p.balance === 285)(jc.paidOf({ total: 285, payments: [] }, { pay: null })));
  r = await call("POST", "/api/junk/act", "TCHASE", { act: "items", jobId: "j1", lines: lines4 });
  ok("items saved through mergeState; response returns the job view with the new total", r.code === 200 && r.json.job.state.total === 550 && MEM.obx.crewLog.length === 1);
  r = await call("POST", "/api/junk/act", "TCHASE", { act: "items", jobId: "j1", lines: [lines4[0]] });
  r = await call("POST", "/api/junk/act", "TCHASE", { act: "pay", jobId: "j1", method: "card", amount: 450 });
  ok("a trimmed-then-paid job DMs Ray in thr_junk_flags", r.code === 200 && MEM.obx.messages.some(m => m.threadId === "thr_junk_flags" && !m.kind && /Lines changed/.test(m.body)));
  ok("every other record survived the writes (zero loss)", MEM.obx.customers.length === 2 && MEM.obx.quotes.length === 2 && MEM.obx.jobs.length === 5 && MEM.obx.properties.length === 1 && MEM.jam.customers.length === 1 && MEM.users.length === 10);
  r = await call("POST", "/api/junk/help", "TCHASE", { text: "Stuck in sand" });
  ok("help endpoint posts to the Truck thread", r.code === 200 && MEM.obx.messages.some(m => m.threadId === "thr_junk_truck" && /Stuck in sand/.test(m.body)));
  r = await call("POST", "/api/junk/act", "TCHASE", { act: "nope", jobId: "j1" });
  ok("an unknown action is a 400", r.code === 400);

  console.log("\n--- data layer: crewLog is a real, server-only collection (zero loss) ---");
  const STATE = fs.readFileSync(path.join(__dirname, "js", "02-state.js"), "utf8");
  ok("blank() creates crewLog", /crewLog:\[\]/.test(STATE));
  ok("load() backfills crewLog in both blocks", (STATE.match(/S\[b\]\.crewLog=\[\]/g) || []).length >= 2);
  ok("server COLLECTIONS lists crewLog", /"buyItems", "crewLog"\]/.test(fs.readFileSync(path.join(__dirname, "sync-server.js"), "utf8")));
  const legacy = fixture(); delete legacy.obx.crewLog;
  const mig = t.migrateStore(JSON.parse(JSON.stringify(legacy)));
  const filled = t.mergeState(mig, {});
  ok("legacy store (no crewLog) migrates + merges with every record intact and an empty crewLog", Array.isArray(filled.obx.crewLog) && filled.obx.customers.length === 2 && filled.obx.quotes.length === 2 && filled.obx.jobs.length === 5 && filled.obx.properties.length === 1 && filled.users.filter(u => !u.kind).length === 5);
  const withLog = t.mergeState(filled, { obx: { crewLog: MEM.obx.crewLog } });
  const round = t.mergeState(withLog, t.projectForUser(withLog, ["obx", "jam"], { id: "ray", superAdmin: true }));
  ok("crewLog survives a full sync round-trip", round.obx.crewLog.length === MEM.obx.crewLog.length && round.obx.jobs.length === 5 && round.obx.customers.length === 2);
  const evil = { obx: { crewLog: [Object.assign({}, MEM.obx.crewLog[0], { deleted: true, updatedAt: Date.now() + 1e6 })], jobs: [{ id: "jx", updatedAt: 5 }] } };
  jc.stripCrewLogWrites(evil);
  ok("the /sync guard strips ANY client write to crewLog and leaves the rest of the push alone", !("crewLog" in evil.obx) && evil.obx.jobs.length === 1);
  const after = t.mergeState(round, evil);
  ok("so a client can't tombstone a log record", after.obx.crewLog.every(l => !l.deleted) && after.obx.jobs.some(j => j.id === "jx"));
  ok("the sync handler calls the guard before mergeState", /junkCrew\.stripCrewLogWrites\(incomingState\);[\s\S]{0,200}const merged = mergeState\(pre, incomingState\)/.test(fs.readFileSync(path.join(__dirname, "sync-server.js"), "utf8")));

  console.log("\n--- truck-only logins (junkOnly) ---");
  MEM.users.push({ id: "truck", username: "Chase-truck", role: "crew", junkOnly: true, updatedAt: 1 }, { id: "mt", kind: "membership", orgId: "obx", accountId: "truck", role: "crew", active: true, updatedAt: 1 });
  const H2 = jc.make(Object.assign({}, ctx, { userForToken: (tok) => ({ TCHASE: "chase", TTRUCK: "truck" })[tok] || null }));
  const gateCall = (method, url, tok) => { let code = 0, body = ""; const req = { method: method, url: url, headers: tok ? { authorization: "Bearer " + tok } : {} }; const res = { writeHead(c) { code = c; }, end(b) { body = b || ""; } }; const blocked = H2.gate(req, res); return { blocked: blocked, code: code, json: (() => { try { return JSON.parse(body); } catch (e) { return null; } })() }; };
  let g = gateCall("POST", "/sync", "TTRUCK");
  ok("a truck-only token is refused on /sync with junkOnly:true", g.blocked && g.code === 403 && g.json.junkOnly === true);
  g = gateCall("GET", "/api/ceo/todo?biz=obx", "TTRUCK");
  ok("...and on another API route", g.blocked && g.code === 403);
  g = gateCall("GET", "/api/ceo?token=TTRUCK", null);
  ok("...including when the token rides in ?token=", g.blocked && g.code === 403);
  ok("a truck-only token passes the gate on /api/junk/*, /api/upload, /junk and /login", ["/api/junk/today", "/api/upload", "/junk", "/login"].every(u => !gateCall("POST", u, "TTRUCK").blocked));
  ok("a normal crew token and a request with no token are never gated", !gateCall("POST", "/sync", "TCHASE").blocked && !gateCall("GET", "/api/ceo", null).blocked);
  const H2call = (url) => new Promise(res => { const req = new EventEmitter(); req.method = "GET"; req.url = url; req.headers = { authorization: "Bearer TTRUCK" }; const out = { code: 0, body: "", writeHead(c) { this.code = c; }, end(b) { this.body = b || ""; res({ code: this.code, json: JSON.parse(this.body || "{}") }); } }; H2.handle(req, out); process.nextTick(() => req.emit("end")); });
  r = await H2call("/api/junk/today");
  ok("the truck-only account still works in the crew app", r.code === 200 && r.json.me.id === "truck");
  const SRC = fs.readFileSync(path.join(__dirname, "sync-server.js"), "utf8");
  ok("the /sync handler refuses a junkOnly account before any merge", /if \(me && me\.junkOnly === true\)[^\n]*403[\s\S]{0,4000}const merged = mergeState\(pre, incomingState\)/.test(SRC));
  ok("the gate runs first in the request handler", /if \(req\.method === "OPTIONS"\)[^\n]*\n\s*if \(JUNK\.gate\(req, res\)\) return;/.test(SRC));
  ok("/invite and /helper refuse a junkOnly caller", (SRC.match(/junkCrew\.isJunkOnly\(store, puid\)/g) || []).length === 2);
  const preU = { users: [{ id: "truck", username: "Chase-truck", role: "crew", junkOnly: true, updatedAt: 1 }, { id: "chase", username: "Chase", role: "crew", updatedAt: 1 }] };
  let sw = t.sanitizeUserWrites({ users: [{ id: "truck", username: "Chase-truck", role: "crew", junkOnly: false, updatedAt: 9 }] }, preU, "truck", "truck");
  ok("a non-owner can't clear their own junkOnly flag", sw.users[0].junkOnly === true);
  sw = t.sanitizeUserWrites({ users: [{ id: "chase", username: "Chase", role: "crew", junkOnly: true, updatedAt: 9 }] }, preU, "chase", "chase");
  ok("...or set it on themselves", !("junkOnly" in sw.users[0]));
  sw = t.sanitizeUserWrites({ users: [{ id: "truck", username: "Chase-truck", role: "crew", updatedAt: 9 }] }, preU, "chase", "chase");
  ok("...or touch a teammate's account at all", sw.users[0].junkOnly === true && sw.users[0].updatedAt === 1);
  const projU = t.mergeState(t.migrateStore(JSON.parse(JSON.stringify(MEM))), {});
  ok("the flag survives load() + a merge round-trip with every record intact", projU.users.find(u => u.id === "truck").junkOnly === true && projU.users.length === MEM.users.length && projU.obx.jobs.length === 5 && projU.obx.customers.length === 2);

  console.log("\n--- GPS stamps ---");
  const G = fixture(); const chase2 = G.users.find(u => u.id === "chase");
  let gb = jc.buildAction(G, chase2, { act: "clockin", geo: { lat: 36.0789, lng: -75.7031, acc: 35.4, at: NOW } }, NOW, PRICING);
  ok("clock in stores {lat,lng,acc,at} on the log and the timeclock's inLoc", gb.records.crewLog[0].geo.lat === 36.0789 && gb.records.crewLog[0].geo.acc === 35 && gb.records.timeclock[0].inLoc.lng === -75.7031);
  apply(G, gb);
  gb = jc.buildAction(G, chase2, { act: "clockout", geo: { lat: 36.1, lng: -75.71, acc: 1200 } }, NOW + 1000, PRICING);
  ok("clock out stores outLoc (Wi-Fi-grade accuracy recorded as given)", gb.records.timeclock[0].outLoc.acc === 1200 && gb.records.crewLog[0].geo.lng === -75.71);
  gb = jc.buildAction(G, chase2, { act: "arrived", jobId: "j1" }, NOW, PRICING);
  ok("an action with no location still succeeds (geo null)", !gb.error && gb.records.crewLog[0].geo === null);
  gb = jc.buildAction(G, chase2, { act: "started", jobId: "j1", geo: { lat: 999, lng: "x" } }, NOW, PRICING);
  ok("a bad location is dropped, the action still succeeds", !gb.error && gb.records.crewLog[0].geo === null);
  gb = jc.buildAction(G, chase2, { act: "items", jobId: "j1", lines: lines4, geo: { lat: 36, lng: -75 } }, NOW, PRICING);
  ok("non-location actions (price edits) don't carry a location", gb.records.crewLog[0].geo === null);
  const API = fs.readFileSync(path.join(__dirname, "js", "junk", "api.js"), "utf8");
  ok("the tablet asks once, high accuracy, 10 s, and never blocks on failure", /enableHighAccuracy: true, timeout: 10000/.test(API) && /fin\(null\)/.test(API) && !/watchPosition/.test(API));

  console.log("\n--- the shell ---");
  const shell = fs.readFileSync(path.join(__dirname, "junk.html"), "utf8");
  ok("junk.html loads only its own scripts (js/junk/*), never the j-Suite modules", (shell.match(/<script src="([^"]+)"/g) || []).every(s => /js\/junk\//.test(s)) && !/js\/\d\d-/.test(shell));
  const JOBJS = fs.readFileSync(path.join(__dirname, "js", "junk", "job.js"), "utf8");
  ok("payment wording says card or cash and refuses checks, never offers 'cash or check'", /card or cash/i.test(JOBJS) && /No checks\./.test(JOBJS) && !/cash\s*(or|\/)\s*check/i.test(JOBJS));
  console.log("\n--- truck tablet: device pairing, Who's working?, GPS track (Android app) ---");
  const os = require("os");
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "junkdev-"));
  const DATA_BEFORE = fs.existsSync(path.join(__dirname, "data.json")) ? fs.statSync(path.join(__dirname, "data.json")).mtimeMs : null;
  MEM.users.push({ id: "helper1", username: "Dad", name: "Dad", role: "crew", helper: true, status: "helper", updatedAt: 1 }, { id: "mh", kind: "membership", orgId: "obx", accountId: "helper1", role: "crew", active: true, updatedAt: 1 },
    { id: "arch", username: "Old", role: "crew", archived: true, updatedAt: 1 }, { id: "ma", kind: "membership", orgId: "obx", accountId: "arch", role: "crew", active: true, updatedAt: 1 });
  const H3 = jc.make(Object.assign({}, ctx, { root: TMP, deviceFile: path.join(TMP, "junk-devices.json"), trackDir: path.join(TMP, "data-tracks"), distDir: path.join(TMP, "android-dist"),
    userForToken: (tok) => ({ TRAY: "ray", TCHASE: "chase", TTRUCK: "truck" })[tok] || null }));
  const dcall = (method, url, headers, body) => new Promise(res => {
    const req = new EventEmitter(); req.method = method; req.url = url; req.headers = headers || {}; req.socket = { remoteAddress: "10.0.0." + (dcall.ip || 1) };
    const out = { code: 0, writeHead(c) { this.code = c; }, end(b) { res({ code: this.code, json: (() => { try { return JSON.parse(b || ""); } catch (e) { return null; } })() }); } };
    H3.handle(req, out);
    process.nextTick(() => { if (body !== undefined) req.emit("data", Buffer.from(JSON.stringify(body))); req.emit("end"); });
  });
  const B = tok => ({ authorization: "Bearer " + tok });
  let d = await dcall("POST", "/api/junk/paircode", B("TCHASE"));
  ok("a crew member can't make a pairing code (owners only)", d.code === 403);
  d = await dcall("POST", "/api/junk/paircode", B("TRAY"));
  ok("the owner gets a 6-digit code that expires in 10 minutes", d.code === 200 && /^\d{6}$/.test(d.json.code) && Math.abs(d.json.expiresAt - Date.now() - 600000) < 5000);
  const code1 = d.json.code;
  ok("codes are stored only as hashes", !fs.readFileSync(path.join(TMP, "junk-devices.json"), "utf8").includes(code1));
  d = await dcall("POST", "/api/junk/pair", {}, { code: "000000" === code1 ? "111111" : "000000", name: "Truck" });
  ok("a wrong code is refused", d.code === 400 && !d.json.token);
  d = await dcall("POST", "/api/junk/pair", {}, { code: code1, name: "F-150 tablet" });
  ok("the right code returns a device token", d.code === 200 && /^jkd_[a-f0-9]{64}$/.test(d.json.token) && d.json.device.name === "F-150 tablet");
  const DEV = d.json.token, devId = d.json.device.id;
  ok("the device token is stored only as a hash", !fs.readFileSync(path.join(TMP, "junk-devices.json"), "utf8").includes(DEV));
  d = await dcall("POST", "/api/junk/pair", {}, { code: code1, name: "again" });
  ok("a code works once", d.code === 400);
  d = await dcall("POST", "/api/junk/paircode", B("TRAY")); const code2 = d.json.code;
  H3.devices._reset(); const df = JSON.parse(fs.readFileSync(path.join(TMP, "junk-devices.json"), "utf8")); df.codes.forEach(c => { c.exp = Date.now() - 1; }); fs.writeFileSync(path.join(TMP, "junk-devices.json"), JSON.stringify(df)); H3.devices._reset();
  d = await dcall("POST", "/api/junk/pair", {}, { code: code2 });
  ok("an expired code is refused", d.code === 400);
  dcall.ip = 9; let lim = 0; for (let i = 0; i < 11; i++) { d = await dcall("POST", "/api/junk/pair", {}, { code: "123456" }); if (d.code === 429) lim++; } dcall.ip = 1;
  ok("guessing is rate-limited (10 tries per 10 min per address)", lim >= 1);
  const DV = (sess, extra) => Object.assign({ authorization: "Device " + DEV }, sess ? { "x-junk-session": sess } : {}, extra || {});
  const unlock = (person, pin, set) => dcall("POST", "/api/junk/unlock", DV(), { person: person, pin: pin, set: !!set });
  d = await dcall("GET", "/api/junk/crew", DV());
  ok("the roster lists active obx crew + helpers by name (+ whether a PIN is set), never a truck-only login, an archived or inactive member", d.code === 200 && d.json.crew.map(c => c.id).sort().join() === "chase,helper1,pierce,ray" && d.json.crew.every(c => Object.keys(c).join() === "id,name,hasPin" && c.hasPin === false));
  d = await dcall("GET", "/api/junk/today", DV());
  ok("no person session → 403 pickPerson", d.code === 403 && d.json.pickPerson === true);
  d = await dcall("GET", "/api/junk/today", DV(null, { "x-junk-person": "pierce" }));
  ok("a bare person id (X-Junk-Person) is no longer trusted", d.code === 403 && d.json.pickPerson === true);
  d = await dcall("POST", "/api/junk/act", DV(null, { "x-junk-person": "pierce" }), { act: "clockin" });
  ok("a write with no person session is rejected", d.code === 403 && !MEM.obx.timeclock.some(e => e.userId === "pierce" && !e.clockOut));
  d = await unlock("jamonly", "1234", true);
  ok("a person not on the obx roster can't unlock", d.code === 404);
  d = await unlock("arch", "1234", true);
  ok("an archived helper can't unlock", d.code === 404);
  d = await unlock("pierce", "1234", false);
  ok("first pick with no PIN yet → 409 set your PIN", d.code === 409 && d.json.needSet === true);
  d = await unlock("pierce", "12a4", true);
  ok("a PIN is exactly 4 numbers", d.code === 400);
  d = await unlock("pierce", "2580", true);
  ok("setting a PIN returns a person session + a GPS track token", d.code === 200 && /^jks_[a-f0-9]{64}$/.test(d.json.session) && /^jkt_[a-f0-9]{64}$/.test(d.json.track) && d.json.person.id === "pierce");
  const PS = d.json.session, PT = d.json.track;
  const devRaw = () => fs.readFileSync(path.join(TMP, "junk-devices.json"), "utf8");
  ok("the PIN is stored only as a salted hash in junk-devices.json, never the PIN or the tokens", !devRaw().includes('"2580"') && /"pierce":\s*\{\s*"salt"/.test(devRaw()) && !devRaw().includes(PS) && !devRaw().includes(PT));
  ok("PINs never touch the synced store (data.json)", !JSON.stringify(MEM).includes("pins") && !JSON.stringify(MEM).includes(JSON.parse(devRaw()).pins.pierce.hash));
  d = await unlock("pierce", "2580", true);
  ok("a set PIN can't be overwritten by 'set' (it just checks it)", d.code === 200 && JSON.parse(devRaw()).pins.pierce.setAt);
  d = await unlock("pierce", "0000", true);
  ok("...and a wrong PIN with 'set' is still wrong", d.code === 401);
  d = await dcall("GET", "/api/junk/today", DV(PS));
  ok("the session gets today's jobs as that person", d.code === 200 && d.json.me.id === "pierce" && d.json.device.id === devId);
  d = await dcall("GET", "/api/junk/today", DV(PT));
  ok("a GPS track token is not a person session", d.code === 403);
  const tcBefore = MEM.obx.timeclock.length;
  d = await dcall("POST", "/api/junk/act", DV(PS), { act: "clockin" });
  const tcNew = MEM.obx.timeclock.find(e => e.userId === "pierce" && !e.clockOut);
  ok("clock-in lands on the PIN-verified person's userId (so pay works), stamped with the device", d.code === 200 && MEM.obx.timeclock.length === tcBefore + 1 && tcNew && tcNew.deviceId === devId);
  d = await dcall("POST", "/api/junk/act", DV(PS, { "x-junk-person": "chase" }), { act: "arrived", jobId: "j4" });
  const lastLog = MEM.obx.crewLog[MEM.obx.crewLog.length - 1];
  ok("the actor on the crew log comes from the session (a different X-Junk-Person is ignored), with the device id", d.code === 200 && lastLog.userId === "pierce" && lastLog.userName === "Pierce" && lastLog.deviceId === devId);
  d = await unlock("helper1", "1111", true); const HS = d.json.session;
  d = await dcall("POST", "/api/junk/act", DV(HS), { act: "clockin" });
  ok("a no-login helper sets a PIN and clocks in under their own id", d.code === 200 && MEM.obx.timeclock.some(e => e.userId === "helper1" && !e.clockOut));
  d = await dcall("POST", "/api/junk/upload", DV(PS), { dataUrl: "data:image/png;base64,iVBORw0KGgo=" });
  ok("the tablet can upload a photo with a person session", d.code === 200 && /^[a-f0-9]{24}\.png$/.test(d.json.id) && fs.existsSync(path.join(TMP, "uploads", d.json.id)));
  d = await dcall("POST", "/api/junk/upload", DV(PS), { dataUrl: "data:image/svg+xml;base64,PHN2Zz4=" });
  ok("...photos only (no SVG/PDF through the tablet)", d.code === 400);
  const pts = [{ lat: 36.07, lng: -75.7, acc: 12, speed: 13.4, at: Date.now() - 2000 }, { lat: 36.08, lng: -75.71, acc: 15, speed: 0, at: Date.now() }, { lat: 999, lng: 0, at: Date.now() }];
  d = await dcall("POST", "/api/junk/track", DV(null, { "x-junk-person": PT }), { points: pts });
  const dayFile = path.join(TMP, "data-tracks", jc.nyDay(Date.now()) + ".jsonl");
  ok("track batch (the app sends the track token in its person header) saved to data-tracks/<day>.jsonl, bad points dropped", d.code === 200 && d.json.saved === 2 && d.json.dropped === 1 && fs.readFileSync(dayFile, "utf8").trim().split("\n").length === 2);
  const p0 = JSON.parse(fs.readFileSync(dayFile, "utf8").split("\n")[0]);
  ok("each point carries the device and everyone clocked in on it then (Pierce + the helper, with their clock entries)", p0.dev === devId && p0.on.length === 2 && p0.on.some(o => o.uid === "pierce" && o.tc === tcNew.id) && p0.on.some(o => o.uid === "helper1"));
  ok("the track never touches the synced store", !("tracks" in MEM.obx) && !JSON.stringify(MEM).includes("36.07,") && !MEM.obx.crewLog.some(l => l.act === "track"));
  d = await dcall("GET", "/api/junk/today", DV(PS));
  ok("/today on the tablet says who's on the truck", d.code === 200 && d.json.truck.on.map(o => o.id).sort().join() === "helper1,pierce" && d.json.truck.on.some(o => o.name === "Pierce"));
  d = await dcall("POST", "/api/junk/track", { authorization: "Device nope", "x-junk-person": PT }, { points: pts });
  ok("an unpaired/bad device token can't post GPS", d.code === 403);
  d = await unlock("chase", "4321", true); const CT = d.json.track;
  d = await dcall("POST", "/api/junk/track", DV(null, { "x-junk-person": CT }), { points: pts });
  ok("the track is the truck's: Chase (not clocked in) handing the tablet over doesn't stop it while others are on", d.code === 200 && d.json.saved === 2);
  ok("...and his points are still credited to who's actually on the clock", JSON.parse(fs.readFileSync(dayFile, "utf8").trim().split("\n").pop()).on.every(o => o.uid !== "chase"));
  d = await dcall("POST", "/api/junk/track", B("TCHASE"), { points: pts });
  ok("track posts come from the tablet only", d.code === 403);
  d = await dcall("GET", "/api/junk/track?day=" + jc.nyDay(Date.now()), B("TCHASE"));
  ok("reading a track is Ray-only", d.code === 403);
  d = await dcall("GET", "/api/junk/track?day=" + jc.nyDay(Date.now()), DV(PS));
  ok("...the tablet can't read tracks either", d.code === 403);
  d = await dcall("GET", "/api/junk/track?day=" + jc.nyDay(Date.now()), B("TRAY"));
  ok("Ray reads the day's track", d.code === 200 && d.json.points.length === 4);
  /* wrong PINs: 5 → that person is locked for 5 minutes on this tablet */
  await unlock("ray", "9999", true);
  let wr = []; for (let i = 0; i < 4; i++) { d = await unlock("ray", "0000"); wr.push(d.code); }
  ok("wrong PINs say Wrong PIN (401) with tries left", wr.every(c => c === 401) && d.json.error === "Wrong PIN" && d.json.left === 1);
  d = await unlock("ray", "0000");
  ok("the 5th wrong PIN locks that person for 5 minutes", d.code === 429 && /Too many tries, wait 5 minutes/.test(d.json.error) && d.json.retryAt - Date.now() > 290000);
  d = await unlock("ray", "9999");
  ok("...even the right PIN waits out the lock", d.code === 429);
  d = await unlock("pierce", "2580");
  ok("...the lock is per person (Pierce still gets in)", d.code === 200);
  const PS2 = d.json.session;
  /* sessions end: expiry, the picker asking again, clock-out */
  H3.devices._reset(); const dj = JSON.parse(devRaw()); dj.sessions.forEach(x => { if (x.kind === "s" && x.pid === "pierce" && !x.revoked) x.exp = Date.now() - 1; }); fs.writeFileSync(path.join(TMP, "junk-devices.json"), JSON.stringify(dj)); H3.devices._reset();
  d = await dcall("GET", "/api/junk/today", DV(PS2));
  ok("an expired session is rejected", d.code === 403 && d.json.pickPerson === true);
  d = await unlock("pierce", "2580"); const PS3 = d.json.session, PT3 = d.json.track;
  d = await dcall("POST", "/api/junk/lock", DV(PS3));
  d = await dcall("GET", "/api/junk/today", DV(PS3));
  ok("'Who's working?' asked again ends the session (POST /lock)", d.code === 403 && d.json.pickPerson === true);
  d = await unlock("pierce", "2580"); const PS4 = d.json.session, PT4 = d.json.track;
  d = await dcall("POST", "/api/junk/act", DV(PS4), { act: "clockout" });
  ok("clock-out works with the session", d.code === 200 && MEM.obx.timeclock.find(e => e.id === tcNew.id).clockOut > 0);
  d = await dcall("GET", "/api/junk/today", DV(PS4));
  ok("...and ends that person's session", d.code === 403);
  d = await dcall("POST", "/api/junk/track", DV(null, { "x-junk-person": PT4 }), { points: pts });
  ok("...after Pierce clocks out the truck track goes on under the helper only", d.code === 200 && JSON.parse(fs.readFileSync(dayFile, "utf8").trim().split("\n").pop()).on.map(o => o.uid).join() === "helper1");
  d = await dcall("GET", "/api/junk/today", DV(HS));
  ok("...but not anyone else's (the helper is still signed in)", d.code === 200 && d.json.me.id === "helper1");
  d = await dcall("POST", "/api/junk/act", DV(HS), { act: "clockout" });
  d = await dcall("POST", "/api/junk/track", DV(null, { "x-junk-person": CT }), { points: pts });
  ok("nobody clocked in on the truck → track refused (409 clockedOut, the service stops)", d.code === 409 && d.json.clockedOut === true);
  /* owner reset */
  d = await dcall("GET", "/api/junk/pins", B("TCHASE"));
  ok("crew can't see or reset PINs", d.code === 403);
  d = await dcall("GET", "/api/junk/pins", B("TRAY"));
  ok("the owner sees who has a PIN (no hashes)", d.code === 200 && d.json.crew.find(c => c.id === "pierce").hasPin === true && d.json.crew.find(c => c.id === "ray").hasPin === true && !JSON.stringify(d.json).includes("salt"));
  d = await dcall("POST", "/api/junk/pins/reset", B("TCHASE"), { id: "pierce" });
  ok("a crew member can't reset a PIN", d.code === 403);
  d = await unlock("pierce", "2580"); const PS5 = d.json.session;
  d = await dcall("POST", "/api/junk/pins/reset", B("TRAY"), { id: "pierce" });
  ok("the owner resets Pierce's PIN", d.code === 200 && !JSON.parse(devRaw()).pins.pierce);
  d = await dcall("GET", "/api/junk/today", DV(PS5));
  ok("...which ends his open sessions", d.code === 403);
  d = await unlock("pierce", "2580");
  ok("...and his next pick sets a new PIN", d.code === 409 && d.json.needSet === true);
  d = await dcall("GET", "/api/junk/devices", B("TRAY"));
  ok("the owner sees the paired tablet (no token or hash in the list)", d.code === 200 && d.json.devices.length === 1 && !("tokenHash" in d.json.devices[0]) && !JSON.stringify(d.json).includes(DEV));
  ok("a device token is not a j-Suite login: userForToken/sync/gate never see it", t.userForToken ? !t.userForToken(DEV) : true);
  d = await dcall("POST", "/api/junk/devices/revoke", B("TRAY"), { id: devId });
  ok("the owner can revoke it", d.code === 200);
  d = await dcall("GET", "/api/junk/crew", DV());
  ok("a revoked tablet is locked out", d.code === 403);
  d = await dcall("GET", "/api/junk/today", DV(HS));
  ok("...everywhere, even with a live person session", d.code === 403);
  ok("the truck-only gate allows the APK feed", jc.junkOnlyAllowed("/junk/app.apk") && jc.junkOnlyAllowed("/junk/app.json") && !jc.junkOnlyAllowed("/junk/other"));
  const DATA_AFTER = fs.existsSync(path.join(__dirname, "data.json")) ? fs.statSync(path.join(__dirname, "data.json")).mtimeMs : null;
  ok("tests never touched the real data.json", DATA_BEFORE === DATA_AFTER);
  ok("zero loss after all the tablet writes", MEM.obx.customers.length === 2 && MEM.obx.quotes.length === 2 && MEM.obx.jobs.length === 5 && MEM.jam.customers.length === 1);
  fs.rmSync(TMP, { recursive: true, force: true });

  console.log("\n--- the Android bridge (js/junk/native.js) ---");
  const vm = require("vm");
  const NAT = fs.readFileSync(path.join(__dirname, "js", "junk", "native.js"), "utf8");
  const shell2 = fs.readFileSync(path.join(__dirname, "junk.html"), "utf8");
  ok("junk.html loads native.js after api.js and before app.js", shell2.indexOf("js/junk/api.js") < shell2.indexOf("js/junk/native.js") && shell2.indexOf("js/junk/native.js") < shell2.indexOf("js/junk/app.js"));
  const sbA = { window: {}, JK: { tok: "T", person: null }, setTimeout: setTimeout }; sbA.window = sbA;
  vm.runInNewContext(NAT, sbA);
  ok("in a plain browser the bridge is off and the password login token is untouched", sbA.JKN.on === false && sbA.JK.tok === "T");
  const calls = [];
  const sbB = { JK: { tok: "T", person: { id: "x" } }, setTimeout: setTimeout, JunkNative: { getDeviceToken: () => "jkd_abc", setPerson: (p) => calls.push(["person", p]), setTracking: (on, id) => calls.push(["track", on, id]), getLocation: (id) => sbB.window.jkNativeCb(id, JSON.stringify({ lat: 36.1, lng: -75.7, acc: 20 })) } };
  sbB.window = sbB;
  vm.runInNewContext(NAT, sbB);
  ok("inside the app: device token loaded, no remembered person, no password token", sbB.JKN.on === true && sbB.JK.devTok === "jkd_abc" && sbB.JK.person === null && sbB.JK.tok === "");
  const gN = await vm.runInNewContext("jknGeo()", sbB);
  ok("location comes back through the app's callback", gN && gN.lat === 36.1 && gN.acc === 20);
  sbB.JK.data = { clock: { id: "tc1" }, truck: { on: [{ id: "pierce", name: "Pierce" }] } }; vm.runInNewContext('jknPerson({id:"pierce",name:"Pierce",sess:"jks_s",trk:"jkt_t"}); jknTracking();', sbB);
  ok("someone on the truck's clock → the app's tracking service is on (with the picked person's track token, not a bare id)", calls.some(c => c[0] === "track" && c[1] === "1" && c[2] === "jkt_t"));
  ok("the app itself only hears the person's id + name, never their tokens", calls.filter(c => c[0] === "person").every(c => !/jks_|jkt_/.test(c[1])) && calls.some(c => c[0] === "person" && /"pierce"/.test(c[1])));
  calls.length = 0; sbB.JK.data = { clock: null, truck: { on: [{ id: "pierce", name: "Pierce" }] } }; vm.runInNewContext('jknPerson({id:"chase",name:"Chase",sess:"jks_c",trk:"jkt_c"}); jknTracking();', sbB);
  ok("handoff: the picked person isn't clocked in but someone else is → tracking stays on", calls.filter(c => c[0] === "track").pop()[1] === "1");
  calls.length = 0; sbB.JK.data = { clock: null, truck: { on: [] } }; vm.runInNewContext("jknTracking();", sbB);
  ok("nobody on the truck's clock → tracking off", calls.filter(c => c[0] === "track").pop()[1] === "");
  vm.runInNewContext('JKN_CREW=[{id:"pierce",name:"Pierce",hasPin:true},{id:"chase",name:"Chase",hasPin:false}]; jkRender=function(){}; jknPick("chase");', sbB);
  ok("picking someone with no PIN opens 'pick a PIN'; with a PIN opens the PIN pad", vm.runInNewContext("JKN_PIN.mode", sbB) === "set" && (vm.runInNewContext('jknPick("pierce"); JKN_PIN.mode', sbB) === "enter"));
  vm.runInNewContext('jknPick("chase"); "1234".split("").forEach(jknPinKey); "1235".split("").forEach(jknPinKey);', sbB);
  ok("set + confirm that don't match start over with a clear message", vm.runInNewContext("JKN_PIN.mode + '|' + JKN_PIN.err", sbB) === "set|Those didn't match. Pick one again.");
  const APIJS = fs.readFileSync(path.join(__dirname, "js", "junk", "api.js"), "utf8"), APPJS = fs.readFileSync(path.join(__dirname, "js", "junk", "app.js"), "utf8");
  ok("requests from the app send the device token + the person session (not a bare person id)", /"Device " \+ JK\.devTok/.test(APIJS) && /X-Junk-Session/.test(APIJS) && !/X-Junk-Person/.test(APIJS));
  ok("photos from the app go to /api/junk/upload", /JK\.devTok \? "\/api\/junk\/upload"/.test(APIJS));
  ok("a clock-out in the app asks who's working again", /if \(out\) return jknSwitch\(\)/.test(APPJS));
  const pb = jc.buildAction(fixture(), fixture().users.find(u => u.id === "chase"), { act: "pay", jobId: "j1", method: "card", amount: 285, squareTx: "abc_123" }, NOW, PRICING);
  ok("a Square transaction id from the app is kept on the payment", pb.records.crewLog[0].after.squareTx === "abc_123");
  const pb2 = jc.buildAction(fixture(), fixture().users.find(u => u.id === "chase"), { act: "pay", jobId: "j1", method: "card", amount: 285, squareTx: "<script>" }, NOW, PRICING);
  ok("...and junk in that field is dropped", pb2.records.crewLog[0].after.squareTx === "");

  console.log("\n--- APK self-update feed ---");
  const TMP2 = fs.mkdtempSync(path.join(require("os").tmpdir(), "junkdist-"));
  const H4 = jc.make(Object.assign({}, ctx, { root: TMP2, deviceFile: path.join(TMP2, "d.json"), trackDir: path.join(TMP2, "t"), distDir: path.join(TMP2, "android-dist") }));
  const serve = (url) => new Promise(res => { let code = 0; const chunks = []; const out = new (require("stream").Writable)({ write(c, e, cb) { chunks.push(c); cb(); } }); out.writeHead = (c) => { code = c; }; out.on("finish", () => res({ code: code, body: Buffer.concat(chunks).toString() })); const end0 = out.end.bind(out); out.end = (b) => { if (b) chunks.push(Buffer.from(b)); end0(); }; H4.serveDist({ url: url }, out); });
  let sd = await serve("/junk/app.json");
  ok("no build yet → 404", sd.code === 404);
  fs.mkdirSync(path.join(TMP2, "android-dist")); fs.writeFileSync(path.join(TMP2, "android-dist", "app.json"), '{"versionCode":2,"url":"/junk/app.apk"}'); fs.writeFileSync(path.join(TMP2, "android-dist", "app.apk"), "APKBYTES");
  sd = await serve("/junk/app.json");
  ok("serves app.json", sd.code === 200 && JSON.parse(sd.body).versionCode === 2);
  sd = await serve("/junk/app.apk");
  ok("serves the APK", sd.code === 200 && sd.body === "APKBYTES");
  ok("the server routes /junk/app.(apk|json) to it", /\/\^\\\/junk\\\/app\\\.\(apk\|json\)\$\/\.test\(req\.url\.split\("\?"\)\[0\]\)\) return JUNK\.serveDist/.test(fs.readFileSync(path.join(__dirname, "sync-server.js"), "utf8")));
  ok("device tokens, tracks and the APK feed are gitignored", ["junk-devices.json", "data-tracks/", "android-dist/"].every(s => fs.readFileSync(path.join(__dirname, ".gitignore"), "utf8").includes(s)));
  fs.rmSync(TMP2, { recursive: true, force: true });

  console.log("\n=========  " + pass + " passed, " + fail + " failed  =========");
  process.exit(fail ? 1 : 0);
})();
