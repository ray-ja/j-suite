// node payrun-tests.js — the Friday Payout run (js/207 + payrun-engine.js + apps-api /api/app/obx/payrun + payrun-remind.js)
//   1. the money reconciles: people + tax + business (+ no-crew) == collected after hard costs, to the cent
//   2. pay = the existing engine's owed (payPerPerson), split by who was on each job
//   3. flags: no crew, no dump ticket, card fee missing, cash to deposit, paid ahead
//   4. owner-only route · 5. Approve & record is idempotent · 6. fixture → approve → sync round-trip, zero loss
const fs = require("fs"), path = require("path");
const srv = require("./sync-server.js");
const junkCrew = require("./junk-crew.js");
const appsApi = require("./apps-api.js");
const E = require("./payrun-engine.js");
const { remindText } = require("./payrun-remind.js");
const core = require("./js/207-payout-run.js");
let pass = 0, fail = 0;
const ok = (n, c, info) => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL " + n + (info !== undefined ? "\n       " + JSON.stringify(info).slice(0, 900) : "")); } };
const clone = o => JSON.parse(JSON.stringify(o));
const TODAY = "2026-12-04", NOW = Date.parse("2026-12-04T15:00:00Z"), YMD = "20261204";

/* the realistic pre-change fixture + a week of OBX work (Ray u1 owner, Pierce u2, Chase u3, Ann u4 admin, Vlad u5 archived) */
function fixture() {
  const s = clone(JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "data-pre-scheduler.json"), "utf8"))); delete s._note;
  s.users.push({ id: "u4", username: "Ann", updatedAt: 1 }, { id: "u5", username: "Vlad", archived: true, updatedAt: 1 },
    { id: "m1", kind: "membership", orgId: "obx", accountId: "u1", role: "owner", active: true, updatedAt: 1 }, { id: "m2", kind: "membership", orgId: "obx", accountId: "u2", role: "crew", active: true, updatedAt: 1 },
    { id: "m3", kind: "membership", orgId: "obx", accountId: "u3", role: "crew", active: true, updatedAt: 1 }, { id: "m4", kind: "membership", orgId: "obx", accountId: "u4", role: "admin", active: true, updatedAt: 1 },
    { id: "m5", kind: "membership", orgId: "obx", accountId: "u5", role: "crew", active: true, updatedAt: 1 });
  const o = s.obx, at = 1796000000000;
  o.customers.push({ id: "cA", name: "Avalon Annie", updatedAt: at }, { id: "cB", name: "Bodie Bob", updatedAt: at }, { id: "cC", name: "Corolla Cate", updatedAt: at }, { id: "cD", name: "Duck Dan", updatedAt: at });
  o.quotes.push(
    { id: "qA", num: 11, kind: "junk", cust: "Avalon Annie", customerId: "cA", total: 600, accepted: true, paid: true, jobId: "jA", originator: "u1", acceptedDate: "2026-11-25", items: [{ name: "Junk removal, ½ trailer", price: 600, qty: 1, bandKey: "junk" }], payments: [{ id: "pA", amount: 600, method: "Cash", date: "2026-11-30" }], updatedAt: at },
    { id: "qB", num: 12, cust: "Bodie Bob", customerId: "cB", total: 400, accepted: true, jobId: "jB", acceptedDate: "2026-11-20", items: [{ name: "Leaf cleanup", price: 400, qty: 1 }], updatedAt: at },
    { id: "qC", num: 13, kind: "junk", cust: "Corolla Cate", customerId: "cC", total: 300, accepted: true, paid: true, jobId: "jC", items: [{ name: "Junk removal: couch", price: 300, qty: 1 }], payments: [{ id: "pC", amount: 300, method: "card", via: "stripe", date: "2026-12-02" }], updatedAt: at },
    { id: "qD", num: 14, cust: "Duck Dan", customerId: "cD", total: 250, accepted: true, paid: true, jobId: "jD", items: [{ name: "Hedge trim", price: 250, qty: 1 }], payments: [{ id: "pD", amount: 250, method: "card", via: "stripe", date: "2026-12-03" }], updatedAt: at });
  o.jobs.push(
    { id: "jA", title: "Avalon junk ($600)", customerId: "cA", quoteId: "qA", date: "2026-11-30", crew: ["u2", "u3"], done: true, updatedAt: at },
    { id: "jB", title: "Bodie leaves", customerId: "cB", quoteId: "qB", date: "2026-12-01", crew: ["u1", "u3"], done: true, completedAt: Date.parse("2026-12-01T18:00:00Z"), updatedAt: at },
    { id: "jC", title: "Corolla couch", customerId: "cC", quoteId: "qC", date: "2026-12-02", crew: [], done: true, updatedAt: at },
    { id: "jD", title: "Duck hedges", customerId: "cD", quoteId: "qD", date: "2026-12-03", crew: ["u2"], done: true, updatedAt: at });
  o.income = [
    { id: "inc_q_qA", quoteId: "qA", jobId: "jA", fromQuote: true, amount: 600, date: "2026-11-30", crew: ["u2", "u3"], originator: "u1", bookedAt: "2026-11-25", houseAccount: false, deleted: false, updatedAt: at },
    { id: "inc_q_qC", quoteId: "qC", jobId: "jC", fromQuote: true, amount: 300, date: "2026-12-02", crew: [], originator: "", bookedAt: "2026-12-01", houseAccount: false, deleted: false, updatedAt: at },
    { id: "inc_q_qD", quoteId: "qD", jobId: "jD", fromQuote: true, amount: 250, date: "2026-12-03", crew: ["u2"], originator: "u3", bookedAt: "2026-11-28", houseAccount: false, deleted: false, updatedAt: at },
    { id: "inc_old", amount: 1000, date: "2026-10-01", crew: ["u1", "u2", "u3"], originator: "", houseAccount: true, deleted: false, updatedAt: at }];
  o.jobExpenses = [{ id: "je1", jobId: "jA", category: "disposal", vendor: "Soundside", amount: 45, ts: "2026-11-30", deleted: false, updatedAt: at },
    { id: "je2", jobId: "jD", category: "other", vendor: "Stripe", desc: "card fee", amount: 7.55, ts: "2026-12-03", deleted: false, updatedAt: at }];
  o.jobMaterials = [{ id: "jm1", jobId: "jA", category: "materials", vendor: "Lowe's", desc: "contractor bags", amount: 30, paidBy: "u2", deleted: false, updatedAt: at }];
  o.expenses = [{ id: "ex1", category: "fuel", amount: 50, paidBy: "u2", date: "2026-12-01", deleted: false, updatedAt: at }];
  o.disbursements = [{ id: "d_old", type: "payout", memberId: "u5", amount: 100, date: "2026-10-05", deleted: false, updatedAt: at }];
  o.docs = [{ id: "financeConfig", text: "", adminMemberId: "u1", updatedAt: at }];
  return s;
}

(async function main() {
  console.log("\n--- 1. the money reconciles to the cent ---");
  const fx = fixture(), b = E.run(clone(fx), "obx", "build", { today: TODAY }), t = b.totals;
  ok("default period: last Friday to today (" + b.from + " → " + b.to + ")", b.from === "2026-11-27" && b.to === TODAY && !b.recorded);
  ok("last Friday is the Friday before (Fri → previous Fri, Thu → the day before last Fri)", core.prLastFriday("2026-12-04") === "2026-11-27" && core.prLastFriday("2026-12-03") === "2026-11-27" && core.prLastFriday("2026-11-28") === "2026-11-27");
  ok("4 jobs behind the week: 3 collected, 1 done-but-unpaid (pay on completion); the October income is out of the period", b.jobs.length === 4 && b.jobs.filter(j => j.collected).length === 3 && b.jobs.some(j => j.jobId === "jB" && !j.collected) && !b.jobs.some(j => j.id === "inc_old"));
  const people = b.people.reduce((s, p) => s + p.field + p.sales + p.admin, 0);
  ok("people + tax + business + no-crew == the period after hard costs (" + t.amount + "¢)", people + t.unallocated + t.tax + t.business === t.amount && t.balanced, t);
  ok("…and that is what came in less the hard costs (dump + card fee off the top)", t.amount === t.gross - t.hardCosts && t.gross === 155000 && t.hardCosts >= 4500 + 755, t);
  ok("per job: field + sales + admin + tax + business + no-crew == the job's base, every job", b.jobs.every(j => Object.keys(j.field).reduce((s, k) => s + j.field[k], 0) + (j.sales ? j.sales.cents : 0) + (j.admin ? j.admin.cents : 0) + j.unallocated + j.tax + j.business === j.amount));
  ok("tax to move now = 25% of the collected jobs only; the unpaid job's tax waits", t.taxNow === b.jobs.filter(j => j.collected).reduce((s, j) => s + j.tax, 0) && t.taxLater === b.jobs.find(j => j.jobId === "jB").tax && t.taxLater > 0);
  ok("the dump ticket and the card fee are shown on their jobs", b.jobs.find(j => j.jobId === "jA").dump === 4500 && b.jobs.find(j => j.jobId === "jD").cardFees === 755);

  console.log("\n--- 2. pay = the existing engine, split by who worked ---");
  const P = id => b.people.find(p => p.id === id) || {};
  ok("everyone with money moving is listed: Ray, Pierce, Chase, Vlad (archived, paid ahead)", ["u1", "u2", "u3", "u5"].every(id => P(id).id) && P("u5").archived);
  ok("what gets paid is payPerPerson's all-time owed (pay + expenses == owed) for everyone not paid ahead", b.people.filter(p => !p.advance).every(p => p.pay + p.reimbPay === p.owed));
  const jA = b.jobs.find(j => j.jobId === "jA");
  ok("Avalon's field pool splits evenly between its crew, Pierce and Chase", Math.abs(jA.field.u2 - jA.field.u3) <= 1 && jA.field.u2 > 0 && !jA.field.u1);
  ok("Ray booked Avalon: his 15% sales credit is on that job; Chase sold Duck", jA.sales && jA.sales.who === "u1" && b.jobs.find(j => j.jobId === "jD").sales.who === "u3");
  ok("Ray is the admin member: admin 5% to him", P("u1").admin > 0 && b.jobs.every(j => !j.admin || j.admin.who === "u1"));
  ok("the period lines + carry-over add back to what's owed", b.people.every(p => p.field + p.sales + p.admin + p.mileage + p.carry - p.paidInPeriod + p.reimb === p.owed));
  ok("Pierce's $30 of bags on his card are reimbursed in full; his gas receipt isn't (mileage covers fuel)", P("u2").reimbPay === 3000);
  ok("each person's jobs list carries job, date, crew, collected?, dump and card fees", P("u2").jobs.length === 2 && P("u2").jobs.every(j => j.title && j.date && Array.isArray(j.crew) && "collected" in j && "dump" in j && "cardFees" in j));

  console.log("\n--- 3. flags ---");
  const has = (k, pred) => b.flags.some(f => f.kind === k && (!pred || pred(f)));
  ok("done job with no crew (Corolla)", has("nocrew", f => f.jobId === "jC") && !has("nocrew", f => f.jobId === "jA"));
  ok("junk job with no dump ticket (Corolla), not Avalon (has one), not the hedge job", has("nodump", f => f.jobId === "jC") && !has("nodump", f => f.jobId === "jA" || f.jobId === "jD"));
  ok("card payment with no card fee on the job (Corolla), not Duck (fee recorded)", has("cardfee", f => f.jobId === "jC") && !has("cardfee", f => f.jobId === "jD"));
  ok("cash to deposit: Avalon's $600", has("cash", f => f.quoteId === "qA" && f.cents === 60000));
  ok("negative balance: Vlad was paid ahead $100", has("advance", f => f.memberId === "u5" && f.cents === -10000) && P("u5").pay === 0);
  ok("the Square list has names + amounts for people with pay, nobody paid ahead", b.copy.square.split("\n").length === 3 && !/Vlad/.test(b.copy.square) && /Pierce \$\d+\.\d\d/.test(b.copy.square));
  ok("the Friday text reads 'Payout run ready: Chase $X, Pierce $Y, Ray $Z'", /^Payout run ready: Chase \$[\d.]+, Pierce \$[\d.]+, Ray \$[\d.]+\. Tax reserve \$[\d.]+\./.test(remindText(b)), remindText(b));

  console.log("\n--- 4. owner only ---");
  const toks = { tOwner: { userId: "u1", issued: NOW }, tAdmin: { userId: "u4", issued: NOW }, tCrew: { userId: "u2", issued: NOW } };
  function harness(store) {
    const h = { store: store };
    h.api = appsApi.make({ root: __dirname, build: "t", junkCrew: junkCrew, clock: () => NOW, loadStore: () => clone(h.store), saveStore: s => { h.store = clone(s); }, mergeState: srv.mergeState, userTokenRec: tk => toks[tk] || null, readBodyUtf8: (req, l, cb) => cb(req.body) });
    h.call = (method, url, tok, body) => new Promise(resolve => {
      const res = { writeHead(c) { this.code = c; }, end(x) { resolve({ code: this.code, j: JSON.parse(x || "{}") }); } };
      h.api.handle({ method: method, url: url, headers: tok ? { authorization: "Bearer " + tok } : {}, body: body === undefined ? "" : JSON.stringify(body) }, res);
    });
    return h;
  }
  let H = harness(fixture()); const st0 = JSON.stringify(H.store);
  const codes = []; for (const tk of ["", "nope", "tCrew", "tAdmin"]) { codes.push((await H.call("GET", "/api/app/obx/payrun", tk)).code); codes.push((await H.call("POST", "/api/app/obx/payrun", tk, { approve: true })).code); }
  ok("no token / unknown → 401, crew → 403, admin → 403 (owners only); nothing written", codes.join() === "401,401,401,401,403,403,403,403" && JSON.stringify(H.store) === st0, codes);
  ok("not on the Jamieson app", (await H.call("GET", "/api/app/jam/payrun", "tOwner")).code !== 200);
  const g = await H.call("GET", "/api/app/obx/payrun", "tOwner");
  ok("the owner gets the run: same numbers as the engine", g.code === 200 && g.j.totals.amount === t.amount && g.j.people.length === b.people.length && JSON.stringify(H.store) === st0, g.j.error);

  console.log("\n--- 5. Approve & record ---");
  const r1 = await H.call("POST", "/api/app/obx/payrun", "tOwner", { approve: true }), o1 = H.store.obx, D1 = o1.disbursements;
  const byId = id => D1.find(x => x.id === id);
  ok("recorded: one payout per person with pay, stable ids disb_payout_" + YMD + "_<name>", r1.code === 200 && r1.j.recorded && ["ray", "pierce", "chase"].every(n => byId("disb_payout_" + YMD + "_" + n)) && !byId("disb_payout_" + YMD + "_vlad"), r1.j.error || D1.map(x => x.id));
  ok("amounts = the screen's pay, type payout, member set, dated today", ["u1", "u2", "u3"].every(id => { const p = P(id), d = D1.find(x => x.memberId === id && x.type === "payout" && x.payrun === YMD); return d && Math.round(d.amount * 100) === p.pay && d.date === TODAY; }));
  ok("Pierce's expenses: a separate reimb record ($30), the bag receipt flagged reimbursed, his gas receipt untouched", (byId("disb_reimb_" + YMD + "_pierce") || {}).amount === 30 && byId("disb_reimb_" + YMD + "_pierce").type === "reimb" && o1.jobMaterials.find(x => x.id === "jm1").reimbursedAt === NOW && !o1.expenses.find(x => x.id === "ex1").reimbursedAt);
  const mk = byId("disb_payrun_tax_" + YMD);
  ok("the tax-reserve transfer record: type reserve, 25% of collected, carries the period", mk && mk.type === "reserve" && Math.round(mk.amount * 100) === t.taxNow && mk.from === "2026-11-27" && mk.to === TODAY);
  ok("reconciles after recording: payouts + reimb recorded == the approved total", D1.filter(x => x.payrun === YMD && x.memberId).reduce((s, x) => s + Math.round(x.amount * 100), 0) === t.pay);
  ok("after recording, nobody paid this run is still owed anything", ["u1", "u2", "u3"].every(id => { const b2 = E.run(clone(H.store), "obx", "build", { today: "2026-12-05" }); const p = b2.people.find(x => x.id === id); return !p || (p.pay === 0 && p.reimbPay === 0); }));
  ok("the screen shows the recorded run + the copy list", r1.j.run && r1.j.run.taxCents === t.taxNow && r1.j.run.people.length === 3 && r1.j.copy && r1.j.copy.tax);
  const st1 = JSON.stringify(H.store), r2 = await H.call("POST", "/api/app/obx/payrun", "tOwner", { approve: true });
  ok("re-tap: nothing changes (store byte-identical), still shows recorded", r2.code === 200 && r2.j.recorded && JSON.stringify(H.store) === st1);
  const nxt = E.run(clone(H.store), "obx", "build", { today: "2026-12-11" });
  ok("next week's run starts the day after this one (" + nxt.from + ")", nxt.from === "2026-12-05" && nxt.to === "2026-12-11" && nxt.lastRun === TODAY);
  ok("a different day gets different ids (a second run never overwrites the first)", (() => { const rr = E.run(clone(H.store), "obx", "records", { today: "2026-12-11", actorId: "u1", now: NOW + 7 * 864e5 }); return rr.records.disbursements.every(x => x.id.indexOf("20261211") > 0); })());
  const H2 = harness(fixture()); H2.store.obx.jobMaterials[0].reimbursedAt = 5;   // changed under the engine → refused, nothing written
  ok("server re-checks: a receipt reimbursed since the engine read is refused, nothing written", (() => { const recs = E.run(fixture(), "obx", "records", { today: TODAY, actorId: "u1", now: NOW }).records; const st = clone(H2.store); const out = H2.api.payrunRecords(st, { org: "obx", acct: { id: "u1" } }, recs, NOW); return out.code === 409; })());
  const H3 = harness(fixture()), rh = await H3.call("POST", "/api/app/obx/payrun", "tOwner", { approve: true, hold: ["u1"] });
  const bh = E.run(clone(H3.store), "obx", "build", { today: "2026-12-05" });
  ok("Hold: Ray on hold gets no record and is still owed next time; the others are paid; the copy list is what was recorded", rh.code === 200 && !H3.store.obx.disbursements.some(x => x.memberId === "u1" && x.payrun === YMD) && H3.store.obx.disbursements.some(x => x.id === "disb_payout_" + YMD + "_pierce") && bh.people.find(p => p.id === "u1").pay === P("u1").pay && !/Ray/.test(rh.j.copy.square) && /Pierce/.test(rh.j.copy.square));
  const rm = await H.call("POST", "/api/app/obx/payrun", "tOwner", { remind: true });
  ok("the Friday reminder switch saves on financeConfig and keeps the admin member", rm.code === 200 && rm.j.remind === true && H.store.obx.docs.find(x => x.id === "financeConfig").payrunRemind === true && H.store.obx.docs.find(x => x.id === "financeConfig").adminMemberId === "u1");

  console.log("\n--- 6. fixture → approve → sync round-trip, zero loss ---");
  const base = fixture(), after = H.store;
  const census = s => { const c = {}; ["obx", "jam"].forEach(o => Object.keys(s[o] || {}).forEach(k => { if (Array.isArray(s[o][k])) c[o + "." + k] = s[o][k].map(r => r.id).sort(); })); c.users = (s.users || []).map(u => u.id).sort(); return c; };
  const b4 = census(base), af = census(after);
  ok("every customer, property, quote, job and account survives Approve", ["obx.customers", "obx.properties", "obx.quotes", "obx.jobs", "users"].every(k => b4[k].every(id => af[k].indexOf(id) >= 0) && af[k].length === b4[k].length));
  const bx = srv.mergeState(clone(base), {});   // the fixture as the server holds it (migrated), before the run
  ok("customers, properties, quotes, jobs, income and accounts are byte-identical", ["customers", "properties", "quotes", "jobs", "income"].every(k => JSON.stringify(bx.obx[k]) === JSON.stringify(after.obx[k])) && JSON.stringify(bx.users) === JSON.stringify(after.users) && JSON.stringify(bx.jam) === JSON.stringify(after.jam));
  const rt = srv.mergeState(after, clone(base)), pulled = srv.mergeState(rt, {});
  ok("a stale phone pushing its old copy loses nothing (the run's records and the reimbursed flag stay)", Object.keys(af).every(k => af[k].every(id => (census(pulled)[k] || []).indexOf(id) >= 0)) && pulled.obx.disbursements.some(x => x.id === "disb_payrun_tax_" + YMD) && pulled.obx.jobMaterials.find(x => x.id === "jm1").reimbursedAt === NOW);
  ok("migrateStore (load) keeps every record", (m => Object.keys(af).every(k => af[k].every(id => (census(m)[k] || []).indexOf(id) >= 0)))(srv.migrateStore(clone(pulled))));

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("CRASH", e && e.stack); process.exit(1); });
