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

console.log("\n--- the HTTP side (in-memory store) ---");
let MEM = fixture(); const saved = [];
MEM.obx.jobs[0].date = jc.nyDay(Date.now()); MEM.obx.jobs[1].date = jc.nyDay(Date.now() - 2 * 864e5); MEM.obx.jobs[4].date = jc.nyDay(Date.now());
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
  console.log("\n=========  " + pass + " passed, " + fail + " failed  =========");
  process.exit(fail ? 1 : 0);
})();
