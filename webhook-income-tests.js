// node webhook-income-tests.js — a Stripe webhook that marks a quote paid also books its inc_q_<id> income (2026-12-03).
//   1. each path (plain card link · hosted scoped link · final installment) writes the income record js/40 syncQuoteIncome
//      would write, field for field (the real js/40 function, run in a vm over the same post-webhook data)
//   2. replays and a later client syncQuoteIncome never double-count
//   3. migration fixture: the realistic pre-change data.json survives load() + webhook + a sync round-trip, zero loss
const fs = require("fs"), path = require("path"), vm = require("vm");
const S = require("./sync-server.js"), P = require("./js/192-pay-plans.js");
let pass = 0, fail = 0;
const ok = (n, c, info) => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL " + n + (info !== undefined ? "\n       " + JSON.stringify(info).slice(0, 900) : "")); } };
const clone = o => JSON.parse(JSON.stringify(o));
const sortKeys = o => Array.isArray(o) ? o.map(sortKeys) : (o && typeof o === "object" ? Object.keys(o).sort().reduce((m, k) => (m[k] = sortKeys(o[k]), m), {}) : o);
const same = (a, b) => JSON.stringify(sortKeys(clone(a))) === JSON.stringify(sortKeys(clone(b)));
const NOW = Date.now() - 3600000;   // in the past, so the server's future-stamp clamp never rewrites it

/* the REAL js/40 syncQuoteIncome, pulled out by brace matching */
function grab(file, start) {
  const src = fs.readFileSync(path.join(__dirname, "js", file), "utf8"), i = src.indexOf(start);
  if (i < 0) throw new Error("missing " + start + " in " + file);
  let d = 0, j = src.indexOf("{", i);
  for (; j < src.length; j++) { if (src[j] === "{") d++; else if (src[j] === "}" && --d === 0) break; }
  return src.slice(i, j + 1) + ";\n";
}
const SQI = grab("40-finance.js", "window.syncQuoteIncome = function");
/* run js/40 over a slab (mutates it, like the app's D()); touch stamps updatedAt = at, no signed-in user (the webhook has none) */
function clientSync(slab, quoteId, at) {
  const sb = { D: () => slab, today: () => "2026-12-03", touch: r => { r.updatedAt = at; return r; } };
  sb.window = sb; vm.createContext(sb); vm.runInContext(SQI, sb);
  sb.syncQuoteIncome(slab.quotes.find(q => q.id === quoteId)); return slab;
}
const incOf = (st, qid) => ((st.obx && st.obx.income) || []).filter(e => e && e.id === "inc_q_" + qid);
const liveSum = (st, qid) => ((st.obx && st.obx.income) || []).filter(e => e && !e.deleted && e.quoteId === qid).reduce((s, e) => s + (+e.amount || 0), 0);

/* the realistic pre-change fixture, plus income the books already hold (a manual entry + an older quote's income) */
const fx = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "data-pre-scheduler.json"), "utf8")); delete fx._note;
fx.obx.income = [{ id: "inc_manual_1", amount: 200, date: "2026-06-01", crew: ["u1"], houseAccount: true, updatedAt: 5 }, { id: "inc_q_qOld", quoteId: "qOld", jobId: "", fromQuote: true, amount: 75, date: "2026-05-01", crew: [], originator: "", bookedAt: "", houseAccount: false, deleted: false, updatedAt: 5 }];
fx.obx.customers.find(c => c.id === "c1").soldBy = "u2";   // sales credit flows to the income's originator
const q = id => fx.obx.quotes.find(x => x.id === id);
Object.assign(q("q1"), { accepted: true, acceptedDate: "2026-06-01", stripeLinkId: "plink_q1" });
Object.assign(q("q2"), { invoiced: true, plan: { status: "active", installments: P.ppSchedule(125000, { n: 2, unit: "month", start: "2026-11-01" }) } });
Object.assign(q("q3"), { accepted: true, acceptedDate: "2026-06-14", invoiced: true, invoicedDate: "2026-06-16", finalPrice: 950, originator: "u3" });
const BASE = S.migrateStore(clone(fx));   // load()

function parity(label, st, qid) {
  const srv = incOf(st, qid);
  ok(label + ": exactly one inc_q_" + qid, srv.length === 1 && !srv[0].deleted, srv);
  const slab = clone(st.obx); slab.income = slab.income.filter(e => e.id !== "inc_q_" + qid);
  const cli = incOf({ obx: clientSync(slab, qid, srv[0] && srv[0].updatedAt) }, qid)[0];
  const keys = Array.from(new Set(Object.keys(cli || {}).concat(Object.keys(srv[0] || {})))).sort();
  ok(label + ": field-for-field = js/40 syncQuoteIncome (" + keys.join(",") + ")", srv[0] && same(srv[0], cli), [srv[0], cli]);
  return srv[0];
}

console.log("\n--- 1. plain card link (stripeLinkId / metadata.quoteId) ---");
const c1 = S.quoteCardPaidApply(clone(BASE), "obx", BASE.obx.quotes.find(x => x.id === "q1"), 480, "cs_card_1", NOW);
ok("quote paid with one card payment", (x => x.paid && x.payments.length === 1 && x.payments[0].ref === "cs_card_1")(c1.store.obx.quotes.find(x => x.id === "q1")));
const i1 = parity("card", c1.store, "q1");
ok("card: amount = quote total, crew + date from the job, originator = customer's soldBy", i1.amount === 480 && i1.crew.join() === "u1" && i1.originator === "u2" && i1.jobId === "j1" && i1.date === "2026-12-03");
const c1r = S.quoteCardPaidApply(c1.store, "obx", c1.store.obx.quotes.find(x => x.id === "q1"), 480, "cs_card_1", NOW + 9000);
ok("card replay: already, store untouched", c1r.already && c1r.store === c1.store);

console.log("\n--- 2. hosted invoice scoped link (quoteScopePaidApply) ---");
const s1 = S.quoteScopePaidApply(clone(BASE), "obx", "q_q3", 95000, "cs_scope_1", NOW);
ok("scoped payment paid q3 in full", !s1.unmatched && !s1.already && s1.store.obx.quotes.find(x => x.id === "q3").paid);
const i3 = parity("scope", s1.store, "q3");
ok("scope: amount = finalPrice (950), originator = the quote's own originator, not netted", i3.amount === 950 && i3.originator === "u3" && i3.crew.join() === "u2,u3");
const s1r = S.quoteScopePaidApply(s1.store, "obx", "q_q3", 95000, "cs_scope_1", NOW + 9000);
ok("scope replay: already, store untouched, still one income", s1r.already && s1r.store === s1.store && incOf(s1r.store, "q3").length === 1);
const sp = S.quoteScopePaidApply(clone(BASE), "obx", "q_q3", 20000, "cs_scope_part", NOW);
ok("scope partial payment: quote stays open, no income booked", !sp.store.obx.quotes.find(x => x.id === "q3").paid && incOf(sp.store, "q3").length === 0);

console.log("\n--- 3. pay over time (ppInstallmentPaidApply) ---");
const p1 = S.ppInstallmentPaidApply(clone(BASE), "obx", BASE.obx.quotes.find(x => x.id === "q2"), 1, 62500, "cs_pp_1");
ok("installment 1 of 2: not paid yet, no income", !p1.done && !p1.store.obx.quotes.find(x => x.id === "q2").paid && incOf(p1.store, "q2").length === 0);
const p2 = S.ppInstallmentPaidApply(p1.store, "obx", p1.store.obx.quotes.find(x => x.id === "q2"), 2, 62500, "cs_pp_2");
ok("installment 2 of 2: plan done, quote paid", p2.done && p2.store.obx.quotes.find(x => x.id === "q2").paid);
const i2 = parity("installment", p2.store, "q2");
ok("installment: amount = the quote total once (1250), no job → no crew", i2.amount === 1250 && i2.jobId === "" && i2.crew.length === 0);
const p2r = S.ppInstallmentPaidApply(p2.store, "obx", p2.store.obx.quotes.find(x => x.id === "q2"), 2, 62500, "cs_pp_2");
ok("installment replay: already, still one income", p2r.already && incOf(p2r.store, "q2").length === 1);

console.log("\n--- 4. never double-counts ---");
const twice = S.quoteIncomeApply(S.quoteIncomeApply(c1.store, "obx", ["q1"], NOW + 1), "obx", ["q1"], NOW + 2);
ok("income rebuilt twice for the same quote: one record, one amount", incOf(twice, "q1").length === 1 && liveSum(twice, "q1") === 480);
const later = clone(c1.store); clientSync(later.obx, "q1", NOW + 60000);
ok("a later client syncQuoteIncome updates the same record in place (no second record, same $)", incOf(later, "q1").length === 1 && liveSum(later, "q1") === 480 && same(Object.assign({}, incOf(later, "q1")[0], { updatedAt: 0 }), Object.assign({}, i1, { updatedAt: 0 })));
const synced = S.mergeState(later, c1.store);   // the phone's copy and the server's copy meet
ok("phone + server copies merge to one income record for the quote", incOf(synced, "q1").length === 1 && liveSum(synced, "q1") === 480);
const recon = clone(c1.store); recon.obx.quotes.find(x => x.id === "q1").reconciledInvoiceId = "inv_sq_1";
const rr = S.quoteIncomeApply(recon, "obx", ["q1"], NOW + 5);
ok("a quote reconciled to a Square invoice tombstones its inc_q_ (same rule as js/40)", incOf(rr, "q1")[0].deleted === true && liveSum(rr, "q1") === 0);
ok("webhook handler routes the plain card path through quoteCardPaidApply (no inline paid-only write left)", (src => /quoteCardPaidApply\(store, matchedOrg, matched, amount, obj\.id/.test(src) && !/saveStore\(mergeState\(store, \{ \[matchedOrg\]: \{ quotes: \[upd\] \} \}\)\)/.test(src))(fs.readFileSync(path.join(__dirname, "sync-server.js"), "utf8")));

console.log("\n--- 5. migration fixture: load() + all three webhooks + sync round-trip, zero loss ---");
let st = S.migrateStore(clone(fx));
st = S.quoteCardPaidApply(st, "obx", st.obx.quotes.find(x => x.id === "q1"), 480, "cs_card_1", NOW).store;
st = S.quoteScopePaidApply(st, "obx", "q_q3", 95000, "cs_scope_1", NOW).store;
st = S.ppInstallmentPaidApply(st, "obx", st.obx.quotes.find(x => x.id === "q2"), 1, 62500, "cs_pp_1").store;
st = S.ppInstallmentPaidApply(st, "obx", st.obx.quotes.find(x => x.id === "q2"), 2, 62500, "cs_pp_2").store;
const census = s => { const c = {}; ["obx", "jam"].forEach(b => ["customers", "properties", "quotes", "jobs", "income"].forEach(k => { c[b + "." + k] = ((s[b] || {})[k] || []).filter(r => r && !r.deleted).map(r => r.id).sort(); })); c.users = (s.users || []).map(u => u.id).sort(); return c; };
const b4 = census(fx), af = census(st), L0 = S.migrateStore(clone(fx));
ok("every customer, property, quote, job, account and income record in the fixture survives", Object.keys(b4).every(k => b4[k].every(id => (af[k] || []).indexOf(id) >= 0)), { b4, af });
ok("the three webhooks added exactly three income records", af["obx.income"].length === b4["obx.income"].length + 3 && ["q1", "q2", "q3"].every(id => af["obx.income"].indexOf("inc_q_" + id) >= 0));
ok("records the webhooks didn't touch are byte-identical to load()'s", ["customers", "properties", "jobs", "income"].every(k => L0.obx[k].every(r => same(r, st.obx[k].find(x => x.id === r.id)))) && Object.keys(L0.jam).every(k => same(L0.jam[k], st.jam[k])) && L0.users.every(u => same(u, st.users.find(x => x.id === u.id))),
  ["customers", "properties", "jobs", "income"].map(k => L0.obx[k].filter(r => !same(r, st.obx[k].find(x => x.id === r.id))).map(r => k + ":" + r.id)));
const stale = S.mergeState(st, clone(fx)), pulled = S.mergeState(stale, {}), reload = S.migrateStore(clone(pulled));
ok("a stale phone pushing its pre-change copy loses nothing (LWW keeps the newer records)", Object.keys(af).every(k => af[k].every(id => (census(pulled)[k] || []).indexOf(id) >= 0)) && ["q1", "q2", "q3"].every(id => pulled.obx.quotes.find(x => x.id === id).paid));
ok("a fresh pull + load() is zero-loss end to end", same(census(reload), af) && ["q1", "q2", "q3"].every(id => same(incOf(reload, id), incOf(st, id))));
ok("books total: each paid quote counted once (480 + 1250 + 950)", liveSum(reload, "q1") + liveSum(reload, "q2") + liveSum(reload, "q3") === 2680);

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
