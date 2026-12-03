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
  grab("40-finance.js", "window.syncQuoteIncome = function")].join("");
function mainApp(slab, vals, ids) {
  const sb = { D: () => slab, BIZ: { obx: {} }, S: { biz: "obx" }, today: () => TODAY, now: () => NOW, uid: () => ids.shift(), save() {}, render() {}, closeModal() {}, money: n => "$" + n, fmtDate: d => d,
    touch: r => { r.updatedAt = NOW; r.editedBy = "u1"; r.editedAt = NOW; return r; }, curUser: () => ({ id: "u1", username: "Ray" }), geocodeProp() {}, val: id => vals[id],
    actProps: () => (slab.properties || []).filter(p => p && !p.deleted), JOBCREW: new Set(vals.crew || []), WZ: vals.WZ };
  sb.window = sb; vm.createContext(sb); vm.runInContext(MAIN, sb); return sb;
}
const CTX = { now: NOW, userId: "u1", userName: "Ray", today: TODAY, mileRate: 0.725 };

console.log("\n--- 1. record-core builds what the main app builds ---");
const fx0 = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "data-pre-scheduler.json"), "utf8"));
const yc = yard.yqCalc({ leaf: "big", trees: 2, hedgeFt: 40, miles: 18 });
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
ok("junk lines are bandKey junk (OBX Junk Co. brand) with hard-cost disposal > 0", jc1.lines.every(l => l.bandKey === "junk") && jc1.lines[0].cost > 0);

/* ---- the HTTP side, in memory ---- */
function harness(store) {
  const h = { store: store, saves: 0 };
  const toks = { tOwner: { userId: "u1", issued: NOW }, tAdmin: { userId: "u4", issued: NOW }, tCrew: { userId: "u2", issued: NOW }, tSuper: { userId: "su", issued: NOW }, tJam: { userId: "u5", issued: NOW }, tTruck: { userId: "u6", issued: NOW }, tOld: { userId: "u7", issued: NOW - 1e6 } };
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
const routes = [["GET", "/api/app/obx/today"], ["GET", "/api/app/obx/customers?q=sea"], ["GET", "/api/app/obx/quote?id=q1"], ["POST", "/api/app/obx/quote", quoteBody()], ["POST", "/api/app/obx/book", { quoteId: "q2", jobId: "j_app_000001", date: TODAY }], ["POST", "/api/app/obx/pay", { quoteId: "q2", payId: "pay_app_00001", method: "cash", amount: 5 }]];
routes.forEach(([m, u, b]) => {
  const st0 = JSON.stringify(H.store);
  const codes = ["", "nope", "tCrew", "tJam", "tTruck", "tOld"].map(t => H.call(m, u, t, b).code);
  ok(m + " " + u.split("?")[0] + ": no token/unknown → 401, crew/jam-only/truck-only → 403, logged-out-everywhere → 401; nothing written", codes.join() === "401,401,403,403,403,401" && JSON.stringify(H.store) === st0, codes);
});
ok("owner, admin and super-admin may read Today", ["tOwner", "tAdmin", "tSuper"].every(t => H.call("GET", "/api/app/obx/today", t).code === 200));
ok("an unknown app is 404", H.call("GET", "/api/app/jam/today", "tOwner").code === 404 && H.call("GET", "/api/app/obx/nothing", "tOwner").code === 404);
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
const bk = { quoteId: "q_app_000001", jobId: "j_app_000001", date: "2026-12-05", time: "10:00", crew: ["u2", "intruder"], op: "op_b1" };
const b1 = H.call("POST", "/api/app/obx/book", "tOwner", bk), nJ = H.store.obx.jobs.length;
const b2 = H.call("POST", "/api/app/obx/book", "tOwner", Object.assign({}, bk, { jobId: "j_app_000002" }));
const job = H.store.obx.jobs.find(j => j.id === "j_app_000001");
ok("booked: one job, quote accepted, crew limited to the obx roster, PO number assigned", b1.code === 200 && job && job.crew.join() === "u2" && job.poNum === 1001 && H.store.obx.quotes.find(q => q.id === "q_app_000001").jobId === job.id);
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

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
