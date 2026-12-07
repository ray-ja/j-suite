// node apps-api-tests.js — the spin-off apps' server (apps-api.js) + the shared record builders (js/apps/record-core.js)
//   1. parity: record-core builds the SAME records as the main app's own save paths (run side by side in a vm)
//   2. permissions on every route · 3. replays never duplicate · 4. j-Suite soft locks are honoured
//   5. data safety: quote → book → pay on the realistic pre-change fixture, then a sync round-trip, zero loss
const fs = require("fs"), path = require("path"), vm = require("vm");
const RC = require("./js/apps/record-core.js");
const srv = require("./sync-server.js");
const junkCrew = require("./junk-crew.js");
const appsApi = require("./apps-api.js");
const yard = require("./js/206-yard-quote.js");
const JP = require("./js/apps/jam/packages.js");
let pass = 0, fail = 0;
const ok = (n, c, info) => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL " + n + (info !== undefined ? "\n       " + JSON.stringify(info).slice(0, 900) : "")); } };
const clone = o => JSON.parse(JSON.stringify(o));
const sortKeys = o => Array.isArray(o) ? o.map(sortKeys) : (o && typeof o === "object" ? Object.keys(o).sort().reduce((m, k) => (m[k] = sortKeys(o[k]), m), {}) : o);
const same = (a, b) => JSON.stringify(sortKeys(clone(a))) === JSON.stringify(sortKeys(clone(b)));
const NOW = Date.parse("2026-12-03T15:00:00Z"), TODAY = "2026-12-03", T0 = Date.now();

/* ---- pull a function out of a main-app file by brace matching (the real code, not a copy) ---- */
function grab(file, start) {
  const src = fs.readFileSync(path.join(__dirname, "js", file), "utf8"), i = src.indexOf(start);
  if (i < 0) throw new Error("missing " + start + " in " + file);
  let d = 0, j = src.indexOf("{", i);
  for (; j < src.length; j++) { if (src[j] === "{") d++; else if (src[j] === "}" && --d === 0) break; }
  return src.slice(i, j + 1) + ";\n";
}
const MAIN = [
  grab("02-state.js", "function itemsCost("), "var MILEAGE_RATE=0.725;\n", grab("20-quote-wizard-configurable-sl.js", "function mileageCost("),
  grab("08-quotes.js", "function nextQuoteNum("), grab("23-guided-quote-wizard.js", "function wizExtraDaysCost("),
  grab("23-guided-quote-wizard.js", "function wizResolveCust("), grab("23-guided-quote-wizard.js", "window.wizPersist=function"),
  grab("95-job-po.js", "function nextJobPONum("), grab("95-job-po.js", "function jobEnsurePO("),
  grab("09-schedule.js", "function quoteJobTitle("), grab("09-schedule.js", "window.acceptQuoteToJob=function"),
  grab("50-receivables.js", "function quoteTotalAmt("), grab("50-receivables.js", "function quotePaidAmt("), grab("50-receivables.js", "function quoteBalAmt("),
  grab("50-receivables.js", "function recReconcilePaid("), grab("50-receivables.js", "window.savePayment = function"),
  grab("40-finance.js", "window.syncQuoteIncome = function"), grab("07-properties-own-entity-m-n-wi.js", "window.addNote=function")].join("");
function mainApp(slab, vals, ids) {
  const sb = { D: () => slab, BIZ: { obx: {}, jam: { recurring: false } }, S: { biz: vals.biz || "obx" }, openCustomer() {}, today: () => TODAY, now: () => NOW, uid: () => ids.shift(), save() {}, render() {}, closeModal() {}, money: n => "$" + n, fmtDate: d => d,
    touch: r => { r.updatedAt = NOW; r.editedBy = "u1"; r.editedAt = NOW; return r; }, curUser: () => ({ id: "u1", username: "Ray" }), geocodeProp() {}, val: id => vals[id],
    actProps: () => (slab.properties || []).filter(p => p && !p.deleted), JOBCREW: new Set(vals.crew || []), WZ: vals.WZ };
  sb.window = sb; vm.createContext(sb); vm.runInContext(MAIN, sb); return sb;
}
const CTX = { now: NOW, userId: "u1", userName: "Ray", today: TODAY, mileRate: 0.725 };

console.log("\n--- 1. record-core builds what the main app builds ---");
const fx0 = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "data-pre-scheduler.json"), "utf8"));
const yc = yard.yqCalc({ leaf: "big", trees: 2, gutterFt: 140, miles: 18 });
const custIn = { name: "Nags Head Rentals", phone: "252-555-0177", address: "9 Dune St, Nags Head NC" };
let A = clone(fx0.obx), M = mainApp(A, { WZ: { cust: Object.assign({ source: "", notes: "", id: "", propertyId: "", soldBy: "u1" }, custIn), items: yard.yqItems(yc), recurring: false, disc: 0, miles: yc.miles, days: 1, hours: 0, haul: "pickup", invoiced: false, paid: false, paymentLink: "", finalPrice: 0, adjNote: "" } }, ["cNEW", "pNEW", "qNEW"]);
const mq = M.wizPersist();
const B = clone(fx0.obx), r = RC.resolveCustomer(B, Object.assign({ newId: "cNEW", newPropId: "pNEW", soldBy: "u1" }, custIn), CTX);
const rq = RC.buildQuote(B, null, { id: "qNEW", items: yard.yqItems(yc), miles: yc.miles, crewN: 1, customer: { name: custIn.name, address: custIn.address } }, r, CTX);
ok("new customer = js/23 wizResolveCust's", same(r.out.customers[0], A.customers.find(c => c.id === "cNEW")), [r.out.customers[0], A.customers.find(c => c.id === "cNEW")]);
ok("new property = js/23 wizResolveCust's", same(r.out.properties[0], A.properties.find(p => p.id === "pNEW")));
ok("yard quote = js/23 wizPersist's (every field, incl. num, cost, items)", same(rq, mq), [rq, mq]);
ok("quote number continues the org's sequence like nextQuoteNum (" + rq.num + ")", rq.num === mq.num && rq.num === 1);
// existing customer, matched by name, address already on file
A = clone(fx0.obx); M = mainApp(A, { WZ: { cust: { name: "seaside mgmt", phone: "", address: "55 Duck Rd, Duck NC", source: "", notes: "", id: "", propertyId: "", soldBy: "" }, items: yard.yqItems(yc), recurring: false, disc: 0, miles: 5, days: 1 } }, ["qE"]);
const mq2 = M.wizPersist(), r2 = RC.resolveCustomer(fx0.obx, { name: "seaside mgmt", address: "55 Duck Rd, Duck NC", newId: "x1", newPropId: "x2" }, CTX);
const rq2 = RC.buildQuote(fx0.obx, null, { id: "qE", items: yard.yqItems(yc), miles: 5, crewN: 1, customer: { name: "seaside mgmt", address: "55 Duck Rd, Duck NC" } }, r2, CTX);
ok("existing customer: matched by name, linked to the property on file, no new records", r2.cust.id === "c1" && r2.prop.id === "p1" && !r2.out.customers.length && !r2.out.properties.length);
ok("existing-customer quote = wizPersist's", same(rq2, mq2), [rq2, mq2]);
// accept → job
A = clone(fx0.obx); A.quotes.push(clone(mq)); A.customers.push(clone(r.out.customers[0])); A.properties.push(clone(r.out.properties[0]));
M = mainApp(A, { j_date: "2026-12-05", j_time: "09:00", crew: ["u2"] }, ["jNEW"]); M.acceptQuoteToJob("qNEW");
const B2 = clone(fx0.obx); B2.quotes.push(clone(rq)); B2.customers.push(clone(r.out.customers[0])); B2.properties.push(clone(r.out.properties[0]));
const acc = RC.acceptToJob(B2, rq, { jobId: "jNEW", date: "2026-12-05", time: "09:00", crew: ["u2"] }, CTX);
ok("booked job = js/09 acceptQuoteToJob's (title, crew, PO number…)", same(acc.job, A.jobs.find(j => j.id === "jNEW")), [acc.job, A.jobs.find(j => j.id === "jNEW")]);
ok("accepted quote = js/09's", same(acc.quote, A.quotes.find(q => q.id === "qNEW")));
ok("customer goes Won like js/09", acc.customer && acc.customer.status === "Won" && A.customers.find(c => c.id === "cNEW").status === "Won");
// pay cash → income
const amt = mq.total;
M = mainApp(A, { pay_amt: String(amt), pay_date: TODAY, pay_method: "Cash", pay_ref: "" }, ["payNEW"]); M.savePayment("qNEW");
B2.jobs.push(acc.job); B2.quotes = B2.quotes.map(q => q.id === "qNEW" ? acc.quote : q); B2.customers = B2.customers.map(c => c.id === "cNEW" ? acc.customer : c);
const pd = RC.addPayment(acc.quote, { id: "payNEW", amount: amt, method: "Cash", ref: "", date: TODAY }, CTX), inc = RC.quoteIncome(B2, pd.quote, CTX);
ok("cash payment = js/50 savePayment's (appended, paid, paidDate)", same(pd.quote, A.quotes.find(q => q.id === "qNEW")), [pd.quote, A.quotes.find(q => q.id === "qNEW")]);
ok("income = js/40 syncQuoteIncome's inc_q_<id> (amount, crew, originator)", same(inc, A.income.find(e => e.id === "inc_q_qNEW")), [inc, (A.income || [])[0]]);
ok("a partial payment leaves it unpaid and books no income", (() => { const p = RC.addPayment(acc.quote, { id: "p1x", amount: 10, method: "Cash" }, CTX); return !p.quote.paid && RC.quoteIncome(B2, p.quote, CTX) === null; })());

console.log("\n--- junk prices come from js/21 ---");
const api0 = appsApi.make({ root: __dirname, junkCrew: junkCrew, loadStore: () => ({}), userTokenRec: () => null });
const P = api0.junkPricing();
ok("tiers, minimums and item fees read from js/21 (1 person $175, 2 people $285, fridge $25, mattress $50)", P && P.min1 === 175 && P.min === 285 && P.adders.some(a => a.k === "freon" && a.amt === 25) && P.adders.some(a => a.k === "mattress" && a.amt === 50));
const jc1 = RC.junkCalc(P, { tier: "t25", crew: 1, adders: { mattress: 1 }, miles: 20 }), jc2 = RC.junkCalc(P, { tier: "t25", crew: 2 });
ok("¼ trailer is the crew-size minimum; adders add (175 + 50)", jc1.price === 225 && jc2.price === 285);
ok("drive knobs read from js/21 + js/70 (30 RT mi / 45 RT min included, 72.5¢, $93.75/hr loaded)", P.drive && P.drive.inclRt === 30 && P.drive.inclMin === 45 && P.drive.mileage === 0.725 && P.drive.loaded === 93.75);
const far1 = RC.junkCalc(P, { tier: "t25", crew: 1, drive: { rt: 50, min: 80 } }), far2 = RC.junkCalc(P, { tier: "t25", crew: 2, drive: { rt: 50, min: 80 } });
const near = RC.junkCalc(P, { tier: "t25", crew: 1, drive: { rt: 20, min: 30 } }), junkDrv = RC.junkCalc(P, { tier: "t25", crew: 1, drive: { rt: "x", min: 80 } });
ok("far drive = js/21 junkDriveCharge past the radius (20 mi × .725 + crew × 35 min × $93.75): $69 solo, $124 two", far1.price === 175 + 69 && far2.price === 285 + 124 && far1.lines.some(l => l.name === "Drive (far)" && l.cost === 0));
ok("inside the radius or a bad drive adds nothing; the drive's miles replace the 20-mi default", near.price === 175 && near.lines.length === 1 && junkDrv.price === 175 && far1.miles === 50 + P.dumpRt);
ok("junk lines are bandKey junk (OBX Junk Co. brand) with hard-cost disposal > 0", jc1.lines.every(l => l.bandKey === "junk") && jc1.lines[0].cost > 0);

/* ---- the HTTP side, in memory ---- */
function harness(store) {
  const h = { store: store, saves: 0 };
  const toks = { tOwner: { userId: "u1", issued: NOW }, tAdmin: { userId: "u4", issued: NOW }, tCrew: { userId: "u2", issued: NOW }, tSuper: { userId: "su", issued: NOW }, tJam: { userId: "u5", issued: NOW }, tTruck: { userId: "u6", issued: NOW }, tOld: { userId: "u7", issued: NOW - 1e6 }, tChase: { userId: "u3", issued: NOW } };
  h.api = appsApi.make({ root: __dirname, build: "t", junkCrew: junkCrew, loadStore: () => clone(h.store), saveStore: s => { h.saves++; h.store = clone(s); }, mergeState: srv.mergeState, userTokenRec: t => toks[t] || null, readBodyUtf8: (req, l, cb) => cb(req.body) });
  h.call = (method, url, tok, body) => {
    const res = { writeHead(c) { this.code = c; }, end(b) { this.body = b; } };
    h.api.handle({ method: method, url: url, headers: tok ? { authorization: "Bearer " + tok } : {}, body: body === undefined ? "" : JSON.stringify(body) }, res);
    return { code: res.code, j: JSON.parse(res.body || "{}") };
  };
  return h;
}
function withPeople(s) {
  s.users.push({ id: "u4", username: "Ann", updatedAt: 1 }, { id: "su", username: "Boss", superAdmin: true, updatedAt: 1 }, { id: "u5", username: "Jam", updatedAt: 1 }, { id: "u6", username: "Truck", junkOnly: true, updatedAt: 1 }, { id: "u7", username: "Gone", logoutAt: NOW - 10, updatedAt: 1 },
    { id: "m1", kind: "membership", orgId: "obx", accountId: "u1", role: "owner", active: true, updatedAt: 1 }, { id: "m2", kind: "membership", orgId: "obx", accountId: "u2", role: "crew", active: true, updatedAt: 1 },
    { id: "m3", kind: "membership", orgId: "obx", accountId: "u4", role: "admin", active: true, updatedAt: 1 }, { id: "m5", kind: "membership", orgId: "jam", accountId: "u5", role: "owner", active: true, updatedAt: 1 },
    { id: "m6", kind: "membership", orgId: "obx", accountId: "u6", role: "owner", active: true, updatedAt: 1 }, { id: "m7", kind: "membership", orgId: "obx", accountId: "u7", role: "owner", active: true, updatedAt: 1 });
  return s;
}
const fresh = () => { const s = clone(fx0); delete s._note; return withPeople(s); };
const quoteBody = (o) => Object.assign({ id: "q_app_000001", op: "op_1", kind: "yard", sel: { leaf: "small", miles: 10 }, customer: { name: "Kitty Hawk Kim", phone: "252-555-0123", address: "4 Pier Rd, Kitty Hawk NC", newId: "c_app_000001", newPropId: "p_app_000001" } }, o || {});

console.log("\n--- 2. permissions on every route ---");
let H = harness(fresh());
const routes = [["GET", "/api/app/obx/today"], ["GET", "/api/app/obx/customers?q=sea"], ["GET", "/api/app/obx/quote?id=q1"], ["POST", "/api/app/obx/quote", quoteBody()], ["POST", "/api/app/obx/book", { quoteId: "q2", jobId: "j_app_000001", date: TODAY }], ["POST", "/api/app/obx/pay", { quoteId: "q2", payId: "pay_app_00001", method: "cash", amount: 5 }],
  ["POST", "/api/app/obx/note", { customerId: "c1", noteId: "n_app_000001", text: "hi" }], ["POST", "/api/app/obx/next", { customerId: "c1", next: TODAY }]];
routes.forEach(([m, u, b]) => {
  const st0 = JSON.stringify(H.store);
  const codes = ["", "nope", "tCrew", "tJam", "tTruck", "tOld"].map(t => H.call(m, u, t, b).code);
  ok(m + " " + u.split("?")[0] + ": no token/unknown → 401, crew/jam-only/truck-only → 403, logged-out-everywhere → 401; nothing written", codes.join() === "401,401,403,403,403,401" && JSON.stringify(H.store) === st0, codes);
});
ok("owner, admin and super-admin may read Today", ["tOwner", "tAdmin", "tSuper"].every(t => H.call("GET", "/api/app/obx/today", t).code === 200));
ok("an unknown app is 404", H.call("GET", "/api/app/zzz/today", "tOwner").code === 404 && H.call("GET", "/api/app/obx/nothing", "tOwner").code === 404);
const td = H.call("GET", "/api/app/obx/today", "tOwner").j;
ok("Today never ships the store: no passhash, tokens, other orgs or account records", !/passhash|calToken|Hatteras Holdings|"users"/.test(JSON.stringify(td)) && td.crew.every(c => Object.keys(c).join() === "id,name"));
ok("customer search finds by name and by phone digits", H.call("GET", "/api/app/obx/customers?q=seaside", "tOwner").j.customers[0].id === "c1" && H.call("GET", "/api/app/obx/customers?q=0101", "tOwner").j.customers.some(c => c.id === "c1"));
ok("a client org id is ignored (writes land in obx, not jam)", (() => { const r = H.call("POST", "/api/app/obx/quote", "tOwner", quoteBody({ org: "jam" })); return r.code === 200 && H.store.obx.quotes.some(q => q.id === "q_app_000001") && !H.store.jam.quotes.some(q => q.id === "q_app_000001"); })());
ok("cost/margin go to owner/admin, never to a crew role", (() => { const q = H.store.obx.quotes.find(x => x.id === "q_app_000001"); return "margin" in H.api.quoteView(H.store, H.store.obx, q, "admin") && !("cost" in H.api.quoteView(H.store, H.store.obx, q, "crew")) && !("margin" in H.api.quoteView(H.store, H.store.obx, q, "crew")); })());

ok("light leaf cleanup ($195) prices through the app route from js/206", (() => { const h = harness(fresh()), r = h.call("POST", "/api/app/obx/quote", "tOwner", quoteBody({ sel: { leaf: "light", miles: 10 } })); const q = h.store.obx.quotes.find(x => x.id === "q_app_000001"); return r.code === 200 && r.j.quote.total === 195 && q.items.length === 1 && q.items[0].name === "Light leaf cleanup (small yard, light leaves)"; })());
ok("gutter cleaning (200 ft = $250) prices through the app route from js/206", (() => { const h = harness(fresh()), r = h.call("POST", "/api/app/obx/quote", "tOwner", quoteBody({ sel: { gutterFt: 200, miles: 10 } })); const q = h.store.obx.quotes.find(x => x.id === "q_app_000001"); return r.code === 200 && r.j.quote.total === 250 && q.items.length === 1 && q.items[0].name === "Gutter cleaning (one-story, ground level), 200 ft, debris bagged and hauled"; })());
ok("the OBX quote screen offers gutter cleaning with a feet input", (() => {
  const sb = { window: {}, YQ_PRICES: yard.YQ_PRICES, YQ_LEAF: yard.YQ_LEAF, YQ_MILES_DEF: yard.YQ_MILES_DEF, apMoney: n => "$" + n, apStep: () => "", apCacheGet: () => null, apCacheSet() {}, apId: k => k + "1", apEsc: x => String(x) };
  vm.createContext(sb); vm.runInContext(fs.readFileSync(path.join(__dirname, "js", "apps", "obx", "quote.js"), "utf8") + ";OQ={kind:'yard',sel:{leaf:'',gutterFt:150,custom:[]}};this.__h=oqYardView();", sb);
  const h = sb.__h; return h.indexOf("Gutter cleaning") >= 0 && h.indexOf("$150 up to 120 ft") >= 0 && h.indexOf("$1.25/ft over") >= 0 && /value="150"[^>]*oqNum\('gutterFt'/.test(h);
})());
ok("the OBX quote screen shows the light tile first ($195), then small, then big", (() => {
  const sb = { window: {}, YQ_PRICES: yard.YQ_PRICES, YQ_LEAF: yard.YQ_LEAF, YQ_MILES_DEF: yard.YQ_MILES_DEF, apMoney: n => "$" + n, apStep: () => "", apCacheGet: () => null, apCacheSet() {}, apId: k => k + "1", apEsc: x => String(x) };
  vm.createContext(sb); vm.runInContext(fs.readFileSync(path.join(__dirname, "js", "apps", "obx", "quote.js"), "utf8") + ";OQ={kind:'yard',sel:{leaf:'',custom:[]}};this.__h=oqYardView();", sb);
  const h = sb.__h, i = [h.indexOf("Light leaves"), h.indexOf("Small yard"), h.indexOf("Big yard")];
  return i[0] >= 0 && i[0] < i[1] && i[1] < i[2] && h.indexOf("$195") > i[0] && h.indexOf("$195") < i[1];
})());

console.log("\n--- 3. replays never duplicate ---");
H = harness(fresh());
const q1 = H.call("POST", "/api/app/obx/quote", "tOwner", quoteBody());
const nQ = H.store.obx.quotes.length, nC = H.store.obx.customers.length, nP = H.store.obx.properties.length, savedQ = clone(H.store.obx.quotes.find(q => q.id === "q_app_000001"));
const q1b = H.call("POST", "/api/app/obx/quote", "tOwner", quoteBody());
ok("quote saved: server number, server-stamped updatedAt, priced by js/206 ($350 small yard)", q1.code === 200 && q1.j.quote.num === 1 && q1.j.quote.total === 350 && savedQ.updatedAt >= T0 && savedQ.appSrc === "obx-app");
ok("the same save replayed: still one quote, one customer, one property, record untouched", q1b.code === 200 && H.store.obx.quotes.length === nQ && H.store.obx.customers.length === nC && H.store.obx.properties.length === nP && same(H.store.obx.quotes.find(q => q.id === "q_app_000001"), savedQ));
const q1c = H.call("POST", "/api/app/obx/quote", "tOwner", quoteBody({ op: "op_2", sel: { leaf: "big", miles: 10 } }));
ok("a new save of the same draft updates it (same id, same number, new price)", q1c.code === 200 && H.store.obx.quotes.length === nQ && q1c.j.quote.num === 1 && q1c.j.quote.total === 550);
const bk = { quoteId: "q_app_000001", jobId: "j_app_000001", date: "2026-12-05", time: "10:00", crew: ["u2", "intruder"], op: "op_b1", notes: "  Pile under the house; sofa may be a sleeper.  " };
const b1 = H.call("POST", "/api/app/obx/book", "tOwner", bk), nJ = H.store.obx.jobs.length;
const b2 = H.call("POST", "/api/app/obx/book", "tOwner", Object.assign({}, bk, { jobId: "j_app_000002" }));
const job = H.store.obx.jobs.find(j => j.id === "j_app_000001");
ok("booked: one job, quote accepted, crew limited to the obx roster, PO number assigned", b1.code === 200 && job && job.crew.join() === "u2" && job.poNum === 1001 && H.store.obx.quotes.find(q => q.id === "q_app_000001").jobId === job.id);
ok("book notes land on the job, trimmed, and a replay doesn't repeat them", job.notes === "Pile under the house; sofa may be a sleeper.");
ok("the booking replayed: still one job", b2.code === 200 && H.store.obx.jobs.length === nJ && !H.store.obx.jobs.some(j => j.id === "j_app_000002"));
ok("an accepted quote can't be re-priced from the app (409, edit in j-Suite)", H.call("POST", "/api/app/obx/quote", "tOwner", quoteBody({ op: "op_3" })).code === 409);
const pay = { quoteId: "q_app_000001", payId: "pay_app_000001", method: "cash", amount: 550 };
const p1 = H.call("POST", "/api/app/obx/pay", "tOwner", pay), p2 = H.call("POST", "/api/app/obx/pay", "tOwner", pay);
const qp = H.store.obx.quotes.find(q => q.id === "q_app_000001"), incs = (H.store.obx.income || []).filter(e => e.id === "inc_q_q_app_000001");
ok("cash payment: appended, quote paid", p1.code === 200 && p1.j.quote.paid && qp.payments.length === 1 && qp.payments[0].method === "Cash");
ok("the payment replayed: still one payment", p2.code === 200 && qp.payments.length === 1);
ok("paid on the server books the income (inc_q_<id>, $550, crew from the job) — no main-app round trip needed", incs.length === 1 && incs[0].amount === 550 && incs[0].crew.join() === "u2" && !incs[0].deleted);
ok("check needs no photo; a bad method or amount is refused", H.call("POST", "/api/app/obx/pay", "tOwner", { quoteId: "q2", payId: "pay_app_000009", method: "venmo", amount: 5 }).code === 400 && H.call("POST", "/api/app/obx/pay", "tOwner", { quoteId: "q2", payId: "pay_app_000009", method: "check", amount: 0 }).code === 400);
ok("a card link is stored for the webhook (metadata.quoteId already matches)", H.call("POST", "/api/app/obx/pay", "tOwner", { quoteId: "q2", method: "link", url: "https://buy.stripe.com/test_abc", linkId: "plink_123" }).code === 200 && H.store.obx.quotes.find(q => q.id === "q2").stripeLinkId === "plink_123");
ok("a non-Stripe link is refused", H.call("POST", "/api/app/obx/pay", "tOwner", { quoteId: "q2", method: "link", url: "https://evil.example/x", linkId: "plink_1" }).code === 400);

console.log("\n--- 4. j-Suite soft locks win ---");
H = harness(fresh());
H.store.obx.locks = [{ id: "lk_quote_q2", entity: "quote", recId: "q2", userId: "u4", name: "Ann", ts: Date.now(), updatedAt: Date.now() }];
const st1 = JSON.stringify(H.store.obx.quotes);
ok("pay on a quote open in j-Suite → 409 naming who, nothing written", (r => r.code === 409 && /Ann/.test(r.j.error))(H.call("POST", "/api/app/obx/pay", "tOwner", { quoteId: "q2", payId: "pay_app_000003", method: "cash", amount: 5 })) && JSON.stringify(H.store.obx.quotes) === st1);
ok("book on a quote open in j-Suite → 409", H.call("POST", "/api/app/obx/book", "tOwner", { quoteId: "q2", jobId: "j_app_000003", date: TODAY }).code === 409);
H.store.obx.locks[0].ts = Date.now() - RC.LOCK_TTL - 1000;
ok("an expired lock (no heartbeat) doesn't block", H.call("POST", "/api/app/obx/book", "tOwner", { quoteId: "q2", jobId: "j_app_000003", date: TODAY }).code === 200);
H.store.obx.locks = [{ id: "lk_quote_q1", userId: "u1", name: "Ray", ts: Date.now(), updatedAt: 1 }];
ok("my own lock doesn't block me", H.call("POST", "/api/app/obx/pay", "tOwner", { quoteId: "q1", payId: "pay_app_000004", method: "check", amount: 480, ref: "1042" }).code === 200);

console.log("\n--- 5. data safety: fixture → quote, book, pay → sync round-trip, zero loss ---");
const base = fresh(); H = harness(clone(base));
const census = s => { const c = {}; ["obx", "jam"].forEach(b => Object.keys(s[b] || {}).forEach(k => { if (Array.isArray(s[b][k])) c[b + "." + k] = s[b][k].map(r => r.id).sort(); })); c.users = (s.users || []).map(u => u.id).sort(); return c; };
H.call("POST", "/api/app/obx/quote", "tOwner", quoteBody({ customer: { id: "c1", propertyId: "p2", newId: "c_app_000009", newPropId: "p_app_000009" }, kind: "junk", sel: { tier: "t50", crew: 2, adders: { freon: 1 } } }));
H.call("POST", "/api/app/obx/book", "tOwner", { quoteId: "q_app_000001", jobId: "j_app_000001", date: "2026-12-06", crew: ["u1"] });
const tot = H.store.obx.quotes.find(q => q.id === "q_app_000001").total;
H.call("POST", "/api/app/obx/pay", "tOwner", { quoteId: "q_app_000001", payId: "pay_app_000001", method: "check", amount: tot, ref: "77" });
const after = H.store, b4 = census(base), af = census(after);
ok("every customer, property, quote, job and account in the fixture survives", Object.keys(b4).every(k => b4[k].every(id => (af[k] || []).indexOf(id) >= 0)), { b4, af });
ok("records the app didn't touch are byte-identical", ["customers", "properties", "quotes", "jobs"].every(k => base.obx[k].filter(r => !["c1", "q_app_000001"].includes(r.id)).every(r => same(r, after.obx[k].find(x => x.id === r.id)))) && same(base.jam, Object.keys(base.jam).reduce((m, k) => (m[k] = after.jam[k], m), {})) && base.users.every(u => same(u, after.users.find(x => x.id === u.id))), ["customers", "properties", "quotes", "jobs"].map(k => base.obx[k].filter(r => !same(r, after.obx[k].find(x => x.id === r.id))).map(r => k + ":" + r.id)).concat(Object.keys(base.jam).filter(k => !same(base.jam[k], after.jam[k])), base.users.filter(u => !same(u, after.users.find(x => x.id === u.id))).map(u => u.id)));
ok("junk quote is kind junk on the existing customer + property, no new customer", (q => q.kind === "junk" && q.customerId === "c1" && q.propertyId === "p2")(after.obx.quotes.find(q => q.id === "q_app_000001")) && after.obx.customers.length === base.obx.customers.length);
ok("new: 1 quote, 1 job, 1 income; quote paid by check", af["obx.quotes"].length === b4["obx.quotes"].length + 1 && af["obx.jobs"].length === b4["obx.jobs"].length + 1 && (after.obx.income || []).length === 1 && after.obx.quotes.find(q => q.id === "q_app_000001").paid);
// round trip: a phone that never saw the app's writes pushes its stale store; then a fresh device pulls
const stalePush = clone(base); const rt = srv.mergeState(after, stalePush), pulled = srv.mergeState(rt, {});
const cr = census(pulled);
ok("a stale phone pushing its old copy loses nothing the app wrote (LWW keeps the newer records)", Object.keys(af).every(k => af[k].every(id => (cr[k] || []).indexOf(id) >= 0)) && pulled.obx.quotes.find(q => q.id === "q_app_000001").paid && pulled.obx.jobs.some(j => j.id === "j_app_000001"));
ok("a fresh pull is zero-loss end to end", same(census(pulled), census(srv.mergeState(pulled, {}))));
ok("migrateStore (load) keeps every app record", (m => ["obx.quotes", "obx.jobs", "obx.income", "obx.customers"].every(k => af[k].every(id => (census(m)[k] || []).indexOf(id) >= 0)))(srv.migrateStore(clone(pulled))));

/* ================= /jam: Jamieson Automation (org jam) ================= */
console.log("\n--- 6. jam: record-core parity (packages quote, note, next) ---");
const pkSel = { pk: { tv: 2, wifi: 1, music: 1 }, miles: 30 }, pc = JP.calc(pkSel);
ok("packages price from the one block: TV $279 + 2nd TV $179 + Wi-Fi $449 + Music Zone $1,295", pc.price === 279 + 179 + 449 + 1295 && pc.lines.length === 4 && pc.miles === 30);
const jcIn = { name: "Gather at Village Beach Club", phone: "252-597-9937", address: "1 Beach Club Dr, Nags Head NC" };
let JA = clone(fx0.jam); M = mainApp(JA, { biz: "jam", WZ: { cust: Object.assign({ source: "", notes: "", id: "", propertyId: "", soldBy: "u5" }, jcIn), items: pc.lines, recurring: false, disc: 0, miles: pc.miles, days: 1, hours: 0, haul: "pickup", invoiced: false, paid: false, paymentLink: "", finalPrice: 0, adjNote: "" } }, ["cJ", "pJ", "qJ"]);
const mjq = M.wizPersist(), jr = RC.resolveCustomer(clone(fx0.jam), Object.assign({ newId: "cJ", newPropId: "pJ", soldBy: "u5" }, jcIn), CTX);
const rjq = RC.buildQuote(clone(fx0.jam), null, { id: "qJ", items: pc.lines, miles: pc.miles, crewN: 1, customer: { name: jcIn.name, address: jcIn.address } }, jr, CTX);
ok("jam package quote = js/23 wizPersist's on the jam slab (every field)", same(rjq, mjq), [rjq, mjq]);
JA = clone(fx0.jam); JA.customers[0].notes = [];
M = mainApp(JA, { f_note: "Called, left a message" }, []); M.addNote("jc1");
const mn = JA.customers[0].notes[0], rn = RC.addNote(clone(fx0.jam.customers[0]), { id: "n_app_000001", text: "Called, left a message" }, CTX).customer.notes[0];
ok("logged note = js/07 addNote's {t, text} (plus id for replays and who)", mn.text === rn.text && /^\d{1,2}\/\d{1,2}\/\d{4}, \d{1,2}:\d{2}:\d{2} [AP]M$/.test(rn.t) && /^\d{1,2}\/\d{1,2}\/\d{4}, /.test(mn.t) && Object.keys(mn).every(k => k in rn) && Object.keys(rn).filter(k => !(k in mn)).sort().join() === "by,id", [mn, rn]);
ok("a legacy string note is kept as the first entry", (r => r.notes.length === 2 && r.notes[0].text === "From website form" && r.notes[1].text === "x")(RC.addNote({ id: "w1", notes: "From website form" }, { id: "n_app_000002", text: "x" }, CTX).customer));
ok("next follow-up = js/06's c.next, stamped; same date again is a no-op", (r => r.customer.next === "2026-12-08" && r.customer.updatedAt === NOW && RC.setNext(r.customer, "2026-12-08", CTX).already)(RC.setNext({ id: "x", next: "" }, "2026-12-08", CTX)));

console.log("\n--- 7. jam: permissions on every route ---");
const soon = RC.nyDay(Date.now() + 2 * 864e5), later = RC.nyDay(Date.now() + 30 * 864e5);
function jamFresh() {
  const s = fresh();
  s.users.push({ id: "m8", kind: "membership", orgId: "jam", accountId: "u3", role: "crew", active: true, updatedAt: 1 }, { id: "m9", kind: "membership", orgId: "jam", accountId: "u6", role: "owner", active: true, updatedAt: 1 },
    { id: "m10", kind: "membership", orgId: "jam", accountId: "u7", role: "owner", active: true, updatedAt: 1 }, { id: "m11", kind: "membership", orgId: "jam", accountId: "u4", role: "admin", active: false, updatedAt: 1 });
  s.jam.customers.push({ id: "lead_pier", name: "", company: "Nags Head Pier", status: "Lead", next: soon, phone: "2524414200", email: "info@nagsheadpier.com", town: "Nags Head", notes: [{ t: "12/3/2026, 5:46:02 AM", text: "cold email" }], updatedAt: 5 },
    { id: "lead_salt", name: "", company: "Salt & Cypress", status: "Lead", next: later, phone: "2524210257", notes: "From website form", updatedAt: 5 });
  return s;
}
H = harness(jamFresh());
const jamQ = (o) => Object.assign({ id: "q_jam_000001", op: "op_j1", kind: "pkg", sel: { pk: { tv: 1 }, miles: 20 }, customer: { id: "lead_pier", name: "", phone: "", address: "Pier Rd, Nags Head NC", newId: "c_jam_000001", newPropId: "p_jam_000001" } }, o || {});
const jamRoutes = [["GET", "/api/app/jam/today"], ["GET", "/api/app/jam/customers?q=pier"], ["GET", "/api/app/jam/customers?leads=1"], ["GET", "/api/app/jam/quote?id=jq1"], ["POST", "/api/app/jam/quote", jamQ()],
  ["POST", "/api/app/jam/book", { quoteId: "jq1", jobId: "j_jam_000001", date: TODAY }], ["POST", "/api/app/jam/pay", { quoteId: "jq1", payId: "pay_jam_00001", method: "cash", amount: 5 }],
  ["POST", "/api/app/jam/note", { customerId: "lead_pier", noteId: "n_jam_000001", text: "called" }], ["POST", "/api/app/jam/next", { customerId: "lead_pier", next: "2026-12-10" }]];
jamRoutes.forEach(([m, u, b]) => {
  const st0 = JSON.stringify(H.store);
  const codes = ["", "nope", "tOwner", "tAdmin", "tCrew", "tChase", "tTruck", "tOld"].map(t => H.call(m, u, t, b).code);
  ok("jam " + m + " " + u.split("?")[0] + ": no token → 401, obx-only owner / inactive jam admin / crew / jam crew → 403, truck-only → 403, logged out → 401; nothing written", codes.join() === "401,401,403,403,403,403,403,401" && JSON.stringify(H.store) === st0, codes);
});
ok("the jam owner and the super-admin may use /jam", ["tJam", "tSuper"].every(t => H.call("GET", "/api/app/jam/today", t).code === 200));
ok("the jam owner can't use /obx (org checked on the server)", H.call("GET", "/api/app/obx/today", "tJam").code === 403 && H.call("POST", "/api/app/obx/note", "tJam", { customerId: "c1", noteId: "n_x_000001", text: "x" }).code === 403);
ok("a jam write never lands in obx, even naming an obx customer", H.call("POST", "/api/app/jam/note", "tJam", { customerId: "c1", noteId: "n_x_000002", text: "x" }).code === 404 && !JSON.stringify(H.store.obx).includes("n_x_000002"));
const jt0 = H.call("GET", "/api/app/jam/today", "tJam").j;
ok("jam Today: leads due this week (next date) only, no junk pricing, no store", jt0.leadsDue.map(c => c.id).join() === "lead_pier" && jt0.leadsDue[0].next === soon && !("junk" in jt0) && !/passhash|calToken|Seaside/.test(JSON.stringify(jt0)));
const jl = H.call("GET", "/api/app/jam/customers?leads=1", "tJam").j.customers;
ok("Leads list: only status Lead, soonest follow-up first, business name + email + last note", jl.map(c => c.id).join() === "lead_pier,lead_salt" && jl[0].name === "Nags Head Pier" && jl[0].email === "info@nagsheadpier.com" && jl[1].notes[0].text === "From website form");
ok("a package quote saves on jam, priced by the server ($279), cost for the owner only", (r => r.code === 200 && r.j.quote.total === 279 && "margin" in r.j.quote && H.store.jam.quotes.some(q => q.id === "q_jam_000001" && q.appSrc === "jam-app" && !q.kind))(H.call("POST", "/api/app/jam/quote", "tJam", jamQ())));
ok("the client's prices are ignored: the server re-prices from packages.js", (r => r.code === 200 && r.j.quote.total === 449)(H.call("POST", "/api/app/jam/quote", "tJam", jamQ({ op: "op_j2", sel: { pk: { wifi: 1 }, price: 1 }, items: [{ name: "free", price: 0 }] }))));
ok("a yard or junk quote is refused on /jam; a package on /obx is refused", H.call("POST", "/api/app/jam/quote", "tJam", jamQ({ op: "op_j3", kind: "yard" })).code === 400 && H.call("POST", "/api/app/obx/quote", "tOwner", quoteBody({ kind: "pkg", sel: { pk: { tv: 1 } } })).code === 400);
ok("crew never sees cost on a jam quote", (q => !("cost" in H.api.quoteView(H.store, H.store.jam, q, "crew")))(H.store.jam.quotes.find(x => x.id === "q_jam_000001")));

console.log("\n--- 8. jam: replays never duplicate ---");
H = harness(jamFresh());
const nb = { customerId: "lead_pier", noteId: "n_jam_000001", text: "Called the manager, call back Tuesday", op: "op_n1" };
const n1 = H.call("POST", "/api/app/jam/note", "tJam", nb), sv1 = H.saves, n2 = H.call("POST", "/api/app/jam/note", "tJam", nb);
const pier = () => H.store.jam.customers.find(c => c.id === "lead_pier");
ok("note logged: appended after the old note, stamped, answer is the customer", n1.code === 200 && pier().notes.length === 2 && pier().notes[1].text === nb.text && pier().notes[1].by === "Jam" && pier().updatedAt >= T0 && n1.j.customer.notes.slice(-1)[0].text === nb.text);
ok("the note replayed: still one, nothing saved", n2.code === 200 && pier().notes.length === 2 && H.saves === sv1);
const x1 = H.call("POST", "/api/app/jam/next", "tJam", { customerId: "lead_pier", next: "2026-12-10" }), sv2 = H.saves, x2 = H.call("POST", "/api/app/jam/next", "tJam", { customerId: "lead_pier", next: "2026-12-10" });
ok("next date set; replayed: nothing saved", x1.code === 200 && pier().next === "2026-12-10" && x2.code === 200 && H.saves === sv2 && x1.j.customer.next === "2026-12-10");
ok("bad date / empty note / unknown customer refused", H.call("POST", "/api/app/jam/next", "tJam", { customerId: "lead_pier", next: "12/10" }).code === 400 && H.call("POST", "/api/app/jam/note", "tJam", { customerId: "lead_pier", noteId: "n_jam_000009", text: " " }).code === 400 && H.call("POST", "/api/app/jam/note", "tJam", { customerId: "nobody", noteId: "n_jam_000009", text: "x" }).code === 404);
ok("clearing the next date works", H.call("POST", "/api/app/jam/next", "tJam", { customerId: "lead_pier", next: "" }).code === 200 && pier().next === "");
H.store.jam.locks = [{ id: "lk_customer_lead_salt", userId: "u1", name: "Ray", ts: Date.now(), updatedAt: Date.now() }];
ok("a lead open in j-Suite (soft lock) → 409, nothing written", (st => H.call("POST", "/api/app/jam/note", "tJam", { customerId: "lead_salt", noteId: "n_jam_000005", text: "x" }).code === 409 && JSON.stringify(H.store.jam.customers) === st)(JSON.stringify(H.store.jam.customers)));
const jq1 = H.call("POST", "/api/app/jam/quote", "tJam", jamQ()), nJQ = H.store.jam.quotes.length;
H.call("POST", "/api/app/jam/quote", "tJam", jamQ());
ok("the package quote replayed: still one quote, the lead goes Quoted", jq1.code === 200 && H.store.jam.quotes.length === nJQ && pier().status === "Quoted");
const jb = { quoteId: "q_jam_000001", jobId: "j_jam_000001", date: soon, time: "10:00", crew: ["u5", "u1"], op: "op_jb" };
H.call("POST", "/api/app/jam/book", "tJam", jb); const nJJ = H.store.jam.jobs.length; H.call("POST", "/api/app/jam/book", "tJam", Object.assign({}, jb, { jobId: "j_jam_000002" }));
ok("booked once; crew limited to the jam roster (Ray isn't in jam here)", H.store.jam.jobs.length === nJJ && H.store.jam.jobs.find(j => j.id === "j_jam_000001").crew.join() === "u5");
ok("jam Today lists the booked job this week", H.call("GET", "/api/app/jam/today", "tJam").j.jobs.some(j => j.id === "j_jam_000001" && j.total === 279));
const jp = { quoteId: "q_jam_000001", payId: "pay_jam_000001", method: "check", amount: 279, ref: "1201" };
H.call("POST", "/api/app/jam/pay", "tJam", jp); H.call("POST", "/api/app/jam/pay", "tJam", jp);
const jqp = H.store.jam.quotes.find(q => q.id === "q_jam_000001"), jinc = (H.store.jam.income || []).filter(e => e.id === "inc_q_q_jam_000001");
ok("check paid once; the income books in jam (inc_q_, $279), none in obx", jqp.paid && jqp.payments.length === 1 && jinc.length === 1 && jinc[0].amount === 279 && !(H.store.obx.income || []).some(e => e.id === "inc_q_q_jam_000001"));
ok("a card link is stored on the jam quote for the webhook", H.call("POST", "/api/app/jam/pay", "tJam", { quoteId: "jq1", method: "link", url: "https://buy.stripe.com/test_j", linkId: "plink_jam1" }).code === 200 && H.store.jam.quotes.find(q => q.id === "jq1").stripeLinkId === "plink_jam1");

ok("the jam screens render: package tiles with prices, a lead's call/text/email, note + next-date controls", (() => {
  const sb = { window: {}, JP: JP, RC: RC, apMoney: n => "$" + n, apEsc: x => String(x == null ? "" : x), apStep: (l, sub, v) => "<step>" + l + "|" + sub + "|" + v + "</step>", apCacheGet: () => null, apCacheSet() {}, apId: k => k + "_1",
    apMoneyStrip: m => "<strip " + m.price + ">", apTel: p => "tel:" + p, apMap: a => "map:" + a, apToday: () => "2026-12-03", apDay: d => d, apTime: t => t, AP: {}, document: { getElementById: () => null } };
  vm.createContext(sb);
  ["packages.js", "today.js", "quote.js"].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, "js", "apps", "jam", f), "utf8"), sb));
  vm.runInContext("jqNew(); JQ.sel.pk.tv = 2; this.__q = jqView(); JT.open = 'list:L1'; this.__c = jtCust({ id: 'L1', name: 'Nags Head Pier', status: 'Lead', next: '2026-12-02', phone: '2524414200', email: 'info@nagsheadpier.com', notes: [{ text: 'cold email' }] }, 'list');", sb);
  const q = sb.__q, c = sb.__c;
  return q.indexOf("TV on the Wall|$279, $179 each more|2") >= 0 && q.indexOf("Menu Board Starter") >= 0 && q.indexOf("<strip 458>") >= 0 && q.indexOf("Homes") < q.indexOf("Businesses") && !/camera|lock|dimmer/i.test(q)
    && c.indexOf("tel:2524414200") >= 0 && c.indexOf("sms:2524414200") >= 0 && c.indexOf("mailto:info@nagsheadpier.com") >= 0 && /class="warn">Next: 2026-12-02 \(overdue\)/.test(c) && c.indexOf("Log note") >= 0 && c.indexOf("Set next date") >= 0 && c.indexOf("+1 week") >= 0 && c.indexOf("cold email") >= 0;
})());

console.log("\n--- 9. jam: fixture → note, next, quote, book, pay → sync round-trip, zero loss ---");
const jbase = jamFresh(); H = harness(clone(jbase));
H.call("POST", "/api/app/jam/note", "tJam", { customerId: "jc1", noteId: "n_jam_000101", text: "walked the property" });
H.call("POST", "/api/app/jam/next", "tJam", { customerId: "lead_salt", next: "2026-12-08" });
H.call("POST", "/api/app/jam/quote", "tJam", jamQ({ customer: { id: "jc1", propertyId: "", address: "12 Sound Side Rd, Kill Devil Hills NC", newId: "c_jam_000009", newPropId: "p_jam_000009" }, sel: { pk: { menu: 2 }, miles: 25 } }));
H.call("POST", "/api/app/jam/book", "tJam", { quoteId: "q_jam_000001", jobId: "j_jam_000001", date: soon, crew: ["u5"] });
H.call("POST", "/api/app/jam/pay", "tJam", { quoteId: "q_jam_000001", payId: "pay_jam_000001", method: "cash", amount: 1295 + 795 });
const jafter = H.store, jb4 = census(jbase), jaf = census(jafter);
ok("every customer, property, quote, job and account in the fixture survives", Object.keys(jb4).every(k => jb4[k].every(id => (jaf[k] || []).indexOf(id) >= 0)), { jb4, jaf });
ok("obx records untouched byte for byte; jam records the app didn't touch unchanged", Object.keys(jbase.obx).filter(k => Array.isArray(jbase.obx[k])).every(k => jbase.obx[k].every(r => same(r, (jafter.obx[k] || []).find(x => x.id === r.id)))) && ["customers", "properties", "quotes", "jobs"].every(k => jbase.jam[k].filter(r => !["jc1", "lead_salt"].includes(r.id)).every(r => same(r, jafter.jam[k].find(x => x.id === r.id)))));
ok("new in jam: 1 quote ($2,090), 1 job, 1 income, 1 property; the lead's note kept + added", jaf["jam.quotes"].length === jb4["jam.quotes"].length + 1 && jaf["jam.jobs"].length === jb4["jam.jobs"].length + 1 && (jafter.jam.income || []).length === 1 && jafter.jam.quotes.find(q => q.id === "q_jam_000001").total === 2090 && jafter.jam.quotes.find(q => q.id === "q_jam_000001").paid && jafter.jam.customers.find(c => c.id === "lead_salt").notes === "From website form" && jafter.jam.customers.find(c => c.id === "jc1").notes.length === 1);
const jrt = srv.mergeState(jafter, clone(jbase)), jpulled = srv.mergeState(jrt, {});
ok("a stale phone pushing its old copy loses nothing the app wrote", Object.keys(jaf).every(k => jaf[k].every(id => (census(jpulled)[k] || []).indexOf(id) >= 0)) && jpulled.jam.customers.find(c => c.id === "lead_salt").next === "2026-12-08" && jpulled.jam.customers.find(c => c.id === "jc1").notes.length === 1 && jpulled.jam.quotes.find(q => q.id === "q_jam_000001").paid);
ok("migrateStore (load) keeps every jam app record", (m => ["jam.quotes", "jam.jobs", "jam.income", "jam.customers", "jam.properties"].every(k => jaf[k].every(id => (census(m)[k] || []).indexOf(id) >= 0)))(srv.migrateStore(clone(jpulled))));

(async () => {
  console.log("\n--- 10. junk drive: the server works it out (the phone's numbers are ignored) ---");
  const st = fresh(); st.obx.docs = (st.obx.docs || []).concat([{ id: "homeBase", lat: 36.06, lng: -75.69, updatedAt: 1 }]);
  const asked = [], dh = { store: st };
  const toks = { tOwner: { userId: "u1", issued: NOW } };
  dh.api = appsApi.make({ root: __dirname, build: "t", junkCrew: junkCrew, loadStore: () => clone(dh.store), saveStore: s => { dh.store = clone(s); }, mergeState: srv.mergeState, userTokenRec: t => toks[t] || null, readBodyUtf8: (req, l, cb) => cb(req.body),
    driveFor: (root, base, to) => { asked.push(to); return Promise.resolve(/nowhere/i.test(to.address || "") ? null : { miles: 25, rt: 50, min: 80, lat: 36.01, lng: -75.71 }); } });
  const acall = (url, body) => new Promise(done => { const res = { writeHead(c) { this.code = c; }, end(b) { done({ code: this.code, j: JSON.parse(b || "{}") }); } }; dh.api.handle({ method: "POST", url: url, headers: { authorization: "Bearer tOwner" }, body: JSON.stringify(body) }, res); });
  const cust = { name: "Amy Test", phone: "252-555-0142", address: "100 Harbour Dr, Kill Devil Hills, NC", newId: "c_drv_000001", newPropId: "p_drv_000001" };
  let r = await acall("/api/app/obx/preview", { kind: "junk", sel: { tier: "t25", crew: 1, drive: { rt: 0, min: 0 } }, customer: cust });
  ok("preview: the server's drive (50 mi / 80 min) adds Drive (far) $69 to the $175 solo minimum; nothing saved", r.code === 200 && r.j.total === 244 && r.j.lines.some(l => l.name === "Drive (far)" && l.price === 69) && r.j.drive.counted && r.j.drive.min === 80 && !dh.store.obx.quotes.some(q => q.id === "q_drv_000001"));
  r = await acall("/api/app/obx/quote", { id: "q_drv_000001", op: "op_drv1", kind: "junk", sel: { tier: "t25", crew: 1, drive: { rt: 999, min: 999 } }, customer: cust });
  const nq = dh.store.obx.quotes.find(q => q.id === "q_drv_000001"), np = dh.store.obx.properties.find(x => x.id === "p_drv_000001");
  ok("quote: a phone-sent drive is replaced by the server's ($244, not a 999-mile charge); the new address keeps its map point", r.code === 200 && nq && nq.total === 244 && np && np.lat === 36.01 && np.lng === -75.71);
  r = await acall("/api/app/obx/preview", { kind: "junk", sel: { tier: "t25", crew: 1 }, customer: Object.assign({}, cust, { address: "Nowhere at all" }) });
  ok("an address the map can't find: no drive line, a plain note, the price still works", r.code === 200 && r.j.total === 175 && r.j.drive.counted === false && /not counted/.test(r.j.drive.note));
  r = await acall("/api/app/obx/preview", { kind: "junk", sel: { tier: "t25", crew: 1 }, customer: { id: "c1", propertyId: "p_drv_000001" } });
  ok("a saved property is measured from its stored point, not re-geocoded", r.code === 200 && asked[asked.length - 1].lat === 36.01);
  console.log("\n--- 11. keep for resale: upside only, Ray's alone ---");
  const keep = [{ name: "Console piano", est: 400 }, { name: "  Wood dresser ", est: "120.4" }, { name: "", est: 50 }, { name: "Evil", est: -9 }];
  r = await acall("/api/app/obx/preview", { kind: "junk", sel: { tier: "t25", crew: 1 }, customer: Object.assign({}, cust, { address: "Nowhere" }), keep: keep });
  ok("preview: keep cleaned (trimmed, whole $, blanks dropped, no negatives) with +$ upside; the price doesn't move", r.j.total === 175 && r.j.keep.length === 3 && r.j.keep[1].name === "Wood dresser" && r.j.keep[1].est === 120 && r.j.keep[2].est === 0 && r.j.keepTotal === 520);
  r = await acall("/api/app/obx/quote", { id: "q_drv_000002", op: "op_drv2", kind: "junk", sel: { tier: "t25", crew: 1 }, customer: Object.assign({}, cust, { address: "Nowhere" }), keep: keep });
  const kq = dh.store.obx.quotes.find(q => q.id === "q_drv_000002");
  ok("junk quotes get their own invoice page token (customers get /i/<token>, not a raw pay link)", /^[0-9a-f]{32}$/.test(kq.invoiceToken) && r.j.quote.invoiceUrl === "https://app.jsuite.dev/i/" + kq.invoiceToken);
  ok("quote: keep saved on the quote, total unchanged, the owner's view shows +$520", r.code === 200 && kq.keep.length === 3 && kq.total === 175 && r.j.quote.keepTotal === 520);
  r = await acall("/api/app/obx/quote", { id: "q_drv_000002", op: "op_drv3", kind: "junk", sel: { tier: "t50", crew: 1 }, customer: Object.assign({}, cust, { address: "Nowhere" }) });
  ok("re-saving the draft without keep leaves the keep list alone", dh.store.obx.quotes.find(q => q.id === "q_drv_000002").keep.length === 3);
  const kept = srv.migrateStore(clone(dh.store)), kmerged = srv.mergeState(clone(base), { obx: { quotes: dh.store.obx.quotes } });
  ok("migration: keep survives load() and a sync round-trip", kept.obx.quotes.find(q => q.id === "q_drv_000002").keep.length === 3 && kmerged.obx.quotes.find(q => q.id === "q_drv_000002").keep[0].est === 400);
  const jv = junkCrew.jobView({ obx: { quotes: [kq], customers: [], jobs: [] } }, { id: "jk", quoteId: "q_drv_000002", title: "t" }, []);
  ok("crew job view: keep names for the 'don't dump' chip, never the $", jv.keep.length === 3 && jv.keep[0].name === "Console piano" && !("est" in jv.keep[0]));
  r = await acall("/api/app/obx/quote", { id: "q_drv_000003", op: "op_drv4", kind: "junk", sel: { tier: "t25", crew: 1 }, customer: { name: "Amy", address: "Nowhere", newId: "c_drv_000003", newPropId: "p_drv_000003" } });
  const amy = dh.store.obx.customers.find(c => c.id === "c_drv_000003"), full = dh.store.obx.customers.find(c => c.id === "c_drv_000001");
  ok("first name + area, no phone: saved, flagged for the card form to fill in; a full customer isn't flagged", r.code === 200 && amy && amy.nameFromPayment === true && !full.nameFromPayment);
  console.log("\n--- 12. send-to-customer texts (server-built) ---");
  r = await acall("/api/app/obx/reviewlink", { url: "javascript:alert(1)" });
  ok("review link: only a Google link is accepted", r.code === 400);
  r = await acall("/api/app/obx/reviewlink", { url: "https://g.page/r/JUNKTEST/review" });
  ok("review link saved as obx docs reviewlink_junk", r.code === 200 && dh.store.obx.docs.find(d => d.id === "reviewlink_junk").text === "https://g.page/r/JUNKTEST/review");
  const aq = dh.store.obx.quotes.find(q => q.id === "q_drv_000003"), ac = dh.store.obx.customers.find(c => c.id === "c_drv_000003");
  const tx = junkCrew.custTexts(dh.store, aq, Object.assign({}, ac, { name: "Amy (Colington Harbour)" }));
  ok("texts: first name from a placeholder, the /i/ invoice with the amount, the junk review link", tx.firstName === "Amy" && tx.invoiceText === "Hi Amy, thanks for having us out today. Here's your invoice for $175: https://app.jsuite.dev/i/" + aq.invoiceToken && tx.reviewText === "Hi Amy, thanks again for having us out! If we did right by you, a quick review really helps our small crew: https://g.page/r/JUNKTEST/review");
  ok("with no override, the review link comes from the org's own setting (registry reviewLink)", junkCrew.reviewUrlOf({ obx: {}, registry: [{ id: "obx", reviewLink: "https://g.page/r/ORG/review" }] }) === "https://g.page/r/ORG/review");
  const t0 = junkCrew.custTexts({ obx: {} }, { total: 285 }, { name: "" });
  ok("no token / no review link → those texts are empty (the screen hides them)", t0.invoiceText === "" && t0.reviewText === "" && t0.firstName === "");
  console.log("\n--- 13. /api/app/junk: the junk screens can only see and make junk ---");
  const jget = (url) => { const res = { writeHead(c) { this.code = c; }, end(b) { this.body = b; } }; dh.api.handle({ method: "GET", url: url, headers: { authorization: "Bearer tOwner" } }, res); return { code: res.code, j: JSON.parse(res.body || "{}") }; };
  const S0 = dh.store.obx, other = S0.quotes.find(q => q && !q.deleted && q.kind !== "junk"), otherCust = other && S0.customers.find(c => c.id === other.customerId);
  ok("fixture has a non-junk quote to hide", !!other && !!otherCust);
  r = await acall("/api/app/junk/quote", { id: "q_jx_0000001", op: "op_jx1", kind: "yard", sel: { leaf: "small", miles: 10 }, customer: cust });
  ok("a yard (OBX Lot Solutions) quote can't be made from the junk API", r.code === 400 && !dh.store.obx.quotes.some(q => q.id === "q_jx_0000001"));
  ok("a non-junk quote can't be opened", jget("/api/app/junk/quote?id=" + other.id).code === 404);
  r = await acall("/api/app/junk/book", { quoteId: other.id, jobId: "j_jx_0000001", date: "2026-12-09" });
  ok("…or booked", r.code === 404);
  r = await acall("/api/app/junk/pay", { quoteId: other.id, payId: "pay_jx_00001", method: "cash", amount: 1 });
  ok("…or paid", r.code === 404);
  const jt = jget("/api/app/junk/today");
  ok("today: only junk quotes and jobs from junk quotes; junk prices included; no payout run", jt.code === 200 && jt.j.openQuotes.every(q => q.kind === "junk") && !!jt.j.junk && jget("/api/app/junk/payrun").code === 404);
  const onlyOther = S0.customers.find(c => c && !c.deleted && S0.quotes.some(q => q && !q.deleted && q.customerId === c.id) && !S0.quotes.some(q => q && !q.deleted && q.customerId === c.id && q.kind === "junk"));
  const jc = jget("/api/app/junk/customers?q=" + encodeURIComponent(String(onlyOther.name).slice(0, 6)));
  ok("customers: someone with only Lot Solutions work isn't listed; junk customers are", !jc.j.customers.some(c => c.id === onlyOther.id) && jget("/api/app/junk/customers?q=Amy").j.customers.length >= 1);
  r = await acall("/api/app/junk/quote", { id: "q_jx_0000002", op: "op_jx2", kind: "junk", sel: { tier: "t25", crew: 1 }, customer: { id: onlyOther.id, address: "Nowhere", newId: "c_jx_000002", newPropId: "p_jx_000002" } });
  ok("a Lot Solutions-only customer can't be pulled into a junk quote by id", r.code === 400);
  r = await acall("/api/app/junk/preview", { kind: "junk", sel: { tier: "t25", crew: 1 }, customer: { address: "Nowhere" } });
  ok("junk preview works the same", r.code === 200 && r.j.total === 175);
  console.log("\n--- 14. who gets what from a job: the app's own pay engine ---");
  const JS = require("./job-splits.js"), eng = clone(dh.store);
  const ej = eng.obx.jobs.find(j => j && !j.deleted && j.quoteId && eng.obx.quotes.some(q => q && q.id === j.quoteId && +(q.finalPrice || q.total) > 0));
  const real = await new Promise(res => JS.jobSplits(eng, "obx", [ej.id], res));
  const sp = real[ej.id], c = sp && sp.cents, perSum = sp ? Object.keys(sp.per).reduce((t, id) => t + sp.per[id].field + sp.per[id].sales + sp.per[id].admin, 0) : -1;
  ok("the real engine splits a fixture job: tax + business + people + hard costs = the price, to the cent", !!sp && ["estimate", "owed", "final"].indexOf(sp.basis) >= 0 && c.tax + c.business + perSum + c.hardCosts === c.amount);
  const po = JS.payouts(sp, id => "N" + id);
  ok("owner payouts list names, roles and dollars from it", po && po.people.length > 0 && po.people.every(x => /^N/.test(x.name) && ["field", "sales", "admin"].indexOf(x.role) >= 0 && x.amount > 0) && po.total === c.amount / 100);
  const again = await new Promise(res => JS.jobSplits(eng, "obx", [ej.id], res));
  ok("nothing changed → the second ask is the memoised answer", again === real);
  const dh2 = appsApi.make({ root: __dirname, build: "t", junkCrew: junkCrew, loadStore: () => clone(dh.store), saveStore: () => {}, mergeState: srv.mergeState, userTokenRec: t => toks[t] || null, readBodyUtf8: (req, l, cb) => cb(req.body),
    jobSplits: (st, org, ids, cb) => cb(Object.fromEntries(ids.map(id => [id, { basis: "estimate", cents: { amount: 17500, hardCosts: 0, tax: 4375, business: 2625 }, per: { u2: { field: 8400, sales: 0, admin: 0 } } }]))), payouts: JS.payouts });
  await acall("/api/app/junk/book", { quoteId: "q_drv_000001", jobId: "j_drv_000001", date: RC.nyDay(Date.now()), crew: ["u2"], op: "op_drvb" });
  const tj = await new Promise(res => dh2.handle({ method: "GET", url: "/api/app/junk/today", headers: { authorization: "Bearer tOwner" } }, { writeHead(c) { this.code = c; }, end(b) { res({ code: this.code, j: JSON.parse(b) }); } }));
  ok("owner today: every job carries payouts and paid status", tj.code === 200 && tj.j.jobs.length > 0 && tj.j.jobs.every(j => j.payouts && j.payouts.people[0].amount === 84 && j.paidStatus && typeof j.paidStatus.paid === "boolean"));
  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})();
