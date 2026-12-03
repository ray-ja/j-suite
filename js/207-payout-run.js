/* js/207-payout-run.js — the weekly FRIDAY PAYOUT RUN (Ray, 2026-12-03: "depending on who's on each job, money goes
   to Pierce, Chase, Ray, the tax reserve and business checking, with as little manual work as possible").

   ⛔ NO NEW MONEY MATH. Every number comes from the existing engine: payPerPerson (js/86: pay accrues on completion,
   reimbursements make them whole, payouts already paid come off), finRollup / finFieldSplit (js/39: hard costs off
   the top, then 25 tax / 15 business / 60 labor → 80 field by who worked / 15 sales / 5 admin capped), plExpenses
   (js/52). This file only picks the period, groups the engine's numbers by person and job for one screen, flags
   what needs a look, and builds the records "Approve & record" writes. It never moves money.

   Run by the /obx Payout run screen (the server runs it headless through payrun-engine.js) and payrun-remind.js.
   Records it writes (stable ids, so a re-tap is a no-op):
     disb_payout_<yyyymmdd>_<name>  type payout  what the person is owed for work, gas and carry-over
     disb_reimb_<yyyymmdd>_<name>   type reimb   expenses they fronted (those rows get reimbursedAt, like rcptSettle)
     disb_payrun_tax_<yyyymmdd>     type reserve the 25% to move into the tax-reserve account; also marks the run */
var PR_TAX_RE = /^disb_payrun_tax_(\d{8})$/;
function prYmd(day) { return String(day || "").replace(/-/g, ""); }
function prDay(ymd) { return ymd.slice(0, 4) + "-" + ymd.slice(4, 6) + "-" + ymd.slice(6, 8); }
function prAdd(day, n) { var t = new Date(day + "T12:00:00"); t.setDate(t.getDate() + n); return t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(t.getDate()).padStart(2, "0"); }
/* the Friday before `day` (never `day` itself, so a Friday run covers the whole week back to last Friday) */
function prLastFriday(day) { var t = new Date(day + "T12:00:00"), back = ((t.getDay() - 5 + 7) % 7) || 7; return prAdd(day, -back); }
function prSlug(id) { var n = String((typeof finName === "function" ? finName(id) : "") || id).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)[0] || ""; return (n || String(id).toLowerCase().replace(/[^a-z0-9]/g, "")).slice(0, 20); }
function prDisb() { return ((D().disbursements) || []).filter(function (x) { return x && !x.deleted; }); }

/* the run markers (one per approved run) and the period this run covers: the day after the last run before
   today, else last Friday; a run already recorded today keeps the period it recorded. */
function prPeriod(day) {
  var runs = prDisb().filter(function (x) { return PR_TAX_RE.test(x.id); }).map(function (x) { return { day: prDay(PR_TAX_RE.exec(x.id)[1]), rec: x }; });
  var todayRun = runs.filter(function (r) { return r.day === day; })[0];
  if (todayRun) return { from: todayRun.rec.from || prLastFriday(day), to: todayRun.rec.to || day, recorded: true, marker: todayRun.rec };
  var before = runs.filter(function (r) { return r.day < day; }).map(function (r) { return r.day; }).sort().pop();
  return { from: before ? prAdd(before, 1) : prLastFriday(day), to: day, recorded: false, lastRun: before || "" };
}

function prJobDay(j) { return j.completedAt ? (typeof finDayOf === "function" ? finDayOf(+j.completedAt) : new Date(j.completedAt).toISOString().slice(0, 10)) : (j.date || ""); }
var PR_DUMP_RE = /dump|landfill|transfer station|tipping|scale ticket|soundside|manns harbor|c&d|disposal/i;
var PR_CARD_RE = /stripe|square fee|card fee|processing fee|merchant fee|cc fee/i;
function prExpText(e) { return [e.category, e.vendor, e.desc, e.note, e.name].join(" "); }
function prIsDump(e) { return !!e && (e.category === "disposal" || PR_DUMP_RE.test(prExpText(e))); }
function prIsCard(e) { return !!e && PR_CARD_RE.test(prExpText(e)); }
/* a job that hauls debris needs a dump ticket on it */
function prNeedsDump(q) {
  if (!q) return false; if (q.kind === "junk") return true;
  return (q.items || []).some(function (it) { return it && (it.bandKey === "junk" || /junk|haul|dump|disposal|debris|clean.?out|demo|tear.?out|brush/i.test(String(it.name || ""))); });
}
function prQuote(j, quoteId) {
  var qs = D().quotes || [];
  return (j && typeof plQuoteFor === "function" ? plQuoteFor(j) : null) || qs.filter(function (q) { return q && !q.deleted && q.id === quoteId; })[0] || null;
}
function prCustName(q, j) {
  var cid = (q && q.customerId) || (j && j.customerId), c = cid ? (D().customers || []).filter(function (x) { return x && x.id === cid; })[0] : null;
  return (q && q.cust) || (c && (c.name || c.company)) || "";
}

/* the whole screen in one object (cents throughout) */
function payrunBuild(opts) {
  opts = opts || {};
  var day = opts.today || today(), per = prPeriod(day);
  var all = payPerPerson(), pp = payPerPerson({ from: per.from, to: per.to });
  var d = D(), jobs = (d.jobs || []).filter(function (j) { return j && !j.deleted; });
  var name = function (id) { return (typeof finName === "function") ? finName(id) : id; };
  var users = S.users || [];

  /* the jobs behind the lines: every income (collected) or accrued (done, not paid yet) entry in the period */
  var incById = {}; (d.income || []).forEach(function (e) { if (e) incById[e.id] = e; });
  var rows = (pp.roll.perJob || []).map(function (pj) {
    var j = jobs.filter(function (x) { return x.id === pj.jobId; })[0] || null, inc = incById[pj.id] || {};
    var q = prQuote(j, inc.quoteId || (String(pj.id).indexOf("acc_q_") === 0 ? pj.id.slice(6) : ""));
    var exp = j && typeof plExpenses === "function" ? plExpenses(j).filter(function (e) { return e && !e.deleted; }) : [];
    var crew = Object.keys(pj.field || {});
    var es = crew.length ? finFieldSplit(pj.fieldPool, crew, pj.weights) : { perMember: {}, unallocated: 0 };
    return { id: pj.id, jobId: pj.jobId || "", title: String((j && j.title) || (q && ("#" + q.num)) || "Income").replace(/\s*\(\$[\d,.]+\)\s*$/, ""), customer: prCustName(q, j), date: pj.date,
      crew: crew.map(name), collected: String(pj.id).indexOf("acc_q_") !== 0, gross: pj.gross, hardCosts: pj.passThrough,
      dump: Math.round(exp.filter(prIsDump).reduce(function (s, e) { return s + (+e.amount || 0); }, 0) * 100),
      cardFees: Math.round(exp.filter(prIsCard).reduce(function (s, e) { return s + (+e.amount || 0); }, 0) * 100),
      amount: pj.amount, tax: pj.split.tax, business: pj.split.businessTotal, field: es.perMember, sales: pj.split.salesToOriginator ? { who: pj.split.originator, cents: pj.split.salesToOriginator } : null,
      admin: pj.adminToMember ? { who: pp.adminId, cents: pj.adminToMember } : null, unallocated: (pj.unallocated || 0) + (es.unallocated || 0) };
  });

  /* per person: the engine's all-time owed is what gets paid; the period lines say where this week's part came from */
  var ids = {}; Object.keys(all.member).forEach(function (id) { ids[id] = 1; }); Object.keys(pp.member).forEach(function (id) { ids[id] = 1; });
  var Z = { field: 0, sales: 0, admin: 0, mileage: 0, paid: 0, owed: 0, reimb: 0 };
  var people = Object.keys(ids).map(function (id) {
    var a = all.member[id] || Z, p = pp.member[id] || Z, u = users.filter(function (x) { return x && x.id === id; })[0] || {};
    var reimb = a.reimb || 0, work = a.owed - reimb;
    var carry = work - (p.field + p.sales + p.admin + p.mileage) + p.paid;
    var jobsOf = rows.filter(function (r) { return r.field[id] || (r.sales && r.sales.who === id) || (r.admin && r.admin.who === id); }).map(function (r) {
      return { jobId: r.jobId, title: r.title, customer: r.customer, date: r.date, crew: r.crew, collected: r.collected, dump: r.dump, cardFees: r.cardFees,
        field: r.field[id] || 0, sales: r.sales && r.sales.who === id ? r.sales.cents : 0, admin: r.admin && r.admin.who === id ? r.admin.cents : 0 };
    });
    return { id: id, name: name(id), slug: prSlug(id), archived: !!u.archived, field: p.field, sales: p.sales, admin: p.admin, mileage: p.mileage, paidInPeriod: p.paid,
      carry: carry, reimb: reimb, owed: a.owed, pay: work > 0 ? work : 0, reimbPay: work >= 0 ? reimb : 0, advance: work < 0 ? work : 0, jobs: jobsOf };
  }).filter(function (p) { return p.owed || p.field || p.sales || p.admin || p.mileage || p.reimb || p.paidInPeriod; })
    .sort(function (x, y) { return x.archived - y.archived || x.name.localeCompare(y.name); });

  var T = pp.roll.totals, sum = function (k, list) { return (list || rows).reduce(function (s, r) { return s + (r[k] || 0); }, 0); };
  var coll = rows.filter(function (r) { return r.collected; }), later = rows.filter(function (r) { return !r.collected; });
  var toPeople = people.reduce(function (s, p) { return s + p.field + p.sales + p.admin; }, 0);
  var totals = { gross: T.gross, hardCosts: T.passThrough, amount: T.amount, tax: T.tax, business: T.businessTotal, people: toPeople, unallocated: pp.unallocatedField,
    balanced: toPeople + pp.unallocatedField + T.tax + T.businessTotal === T.amount,
    collectedGross: sum("gross", coll), collectedNet: sum("amount", coll), taxNow: sum("tax", coll), businessNow: sum("business", coll), taxLater: sum("tax", later), businessLater: sum("business", later),
    pay: people.reduce(function (s, p) { return s + p.pay + p.reimbPay; }, 0) };

  /* flags: things to fix before paying */
  var flags = [], inP = function (dd) { return dd && dd >= per.from && dd <= per.to; };
  var doneIn = jobs.filter(function (j) { return j.done && inP(prJobDay(j)); });
  var noCrew = {}; doneIn.forEach(function (j) { if (!(j.crew || []).length) noCrew[j.id] = j.title || "Job"; });
  rows.forEach(function (r) { if (r.unallocated > 0 && r.jobId) noCrew[r.jobId] = r.title; });
  Object.keys(noCrew).forEach(function (id) { flags.push({ kind: "nocrew", jobId: id, text: "No crew on " + noCrew[id] + ": its field pay goes to nobody." }); });
  var seen = {}; doneIn.concat(rows.map(function (r) { return jobs.filter(function (j) { return j.id === r.jobId; })[0]; }).filter(Boolean)).forEach(function (j) {
    if (seen[j.id]) return; seen[j.id] = 1;
    var q = prQuote(j, j.quoteId), ex = typeof plExpenses === "function" ? plExpenses(j).filter(function (e) { return e && !e.deleted; }) : [], t = String(j.title || "a job").replace(/\s*\(\$[\d,.]+\)\s*$/, "");
    if (prNeedsDump(q) && !ex.some(prIsDump)) flags.push({ kind: "nodump", jobId: j.id, text: "No dump ticket on " + t + (j.done ? "" : " (not done yet)") + ": the dump fee isn't off the top." });
    if (q && (q.payments || []).some(function (p) { return p && !p.deleted && /card|stripe|square/i.test((p.method || "") + " " + (p.via || "")); }) && !ex.some(prIsCard))
      flags.push({ kind: "cardfee", jobId: j.id, text: "Card fee not on " + t + ": add the Stripe/Square fee as a job expense so it comes off the top." });
  });
  (d.quotes || []).forEach(function (q) {
    if (!q || q.deleted) return;
    (q.payments || []).forEach(function (p) {
      if (!p || p.deleted || p.deposited || p.depositedAt || !/^(cash|check)$/i.test(p.method || "") || !inP(p.date)) return;
      flags.push({ kind: "cash", quoteId: q.id, cents: Math.round((+p.amount || 0) * 100), text: p.method + " " + (prCustName(q) || ("#" + q.num)) + " (" + p.date + "): make sure it's in the bank." });
    });
  });
  people.forEach(function (p) { if (p.advance < 0) flags.push({ kind: "advance", memberId: p.id, cents: p.advance, text: p.name + " was paid ahead: " + (p.reimb ? "expenses held against it, " : "") + "nothing to pay this week." }); });
  if (all.unallocatedField - pp.unallocatedField > 0) flags.push({ kind: "unassigned", cents: all.unallocatedField - pp.unallocatedField, text: "Older jobs with no crew hold field pay nobody gets." });

  var b = { ok: true, day: day, from: per.from, to: per.to, lastRun: per.lastRun || "", recorded: per.recorded, people: people, jobs: rows, totals: totals, flags: flags,
    remind: !!(typeof finCfg === "function" && finCfg().payrunRemind) };
  b.copy = payrunCopy(b);
  if (per.recorded) { b.run = payrunRecorded(day); b.copy = payrunCopy(b, b.run); }
  return b;
}

/* the copy-ready list for Square Payroll + the tax-reserve transfer */
function payrunCopy(b, run) {
  var m = function (c) { return "$" + (Math.round(c) / 100).toFixed(2); };
  var lines = run ? run.people.filter(function (p) { return p.cents > 0; }).map(function (p) { return p.name + " " + m(p.cents); })
    : b.people.filter(function (p) { return p.pay + p.reimbPay > 0; }).map(function (p) { return p.name + " " + m(p.pay + p.reimbPay); });
  return { square: lines.join("\n"), oneLine: lines.join(", "), tax: m(run ? run.taxCents : b.totals.taxNow), business: m(b.totals.businessNow) };
}
/* what a recorded run wrote (read back from the records) */
function payrunRecorded(day) {
  var ymd = prYmd(day), mine = prDisb().filter(function (x) { return x.id.indexOf("_" + ymd) > 0 && /^disb_(payout|reimb|payrun_tax)_/.test(x.id); });
  var by = {}; mine.forEach(function (x) { if (x.memberId) by[x.memberId] = (by[x.memberId] || 0) + Math.round((+x.amount || 0) * 100); });
  var tax = mine.filter(function (x) { return PR_TAX_RE.test(x.id); })[0];
  return { people: Object.keys(by).map(function (id) { return { id: id, name: (typeof finName === "function" ? finName(id) : id), cents: by[id] }; }), taxCents: tax ? Math.round((+tax.amount || 0) * 100) : 0, ids: mine.map(function (x) { return x.id; }) };
}

/* the records "Approve & record" writes. Pure over D(); the server re-checks and stamps them. settle = the
   personal-card rows to mark reimbursed (same rows and filter as rcptReimbOwed / rcptSettle). */
function payrunRecords(b, actorId, nowMs, hold) {
  var ymd = prYmd(b.day), out = [], settle = [], d = D(), held = hold || [];
  var stamp = function (r) { return Object.assign(r, { date: b.day, deleted: false, updatedAt: nowMs, createdAt: nowMs, editedBy: actorId || "", editedAt: nowMs, payrun: ymd }); };
  var money = function (c) { return "$" + (c / 100).toFixed(2); }, per = b.from + " to " + b.to;
  b.people.forEach(function (p) {
    if (held.indexOf(p.id) >= 0) return;   // "Hold": not paid this week, stays owed
    if (p.pay > 0) out.push(stamp({ id: "disb_payout_" + ymd + "_" + p.slug, type: "payout", memberId: p.id, amount: p.pay / 100,
      note: "Payout run " + per + ": field " + money(p.field) + (p.sales ? " + sales " + money(p.sales) : "") + (p.admin ? " + admin " + money(p.admin) : "") + (p.mileage ? " + gas " + money(p.mileage) : "") + (p.carry ? " + carried " + money(p.carry) : "") + (p.paidInPeriod ? " − paid " + money(p.paidInPeriod) : "") }));
    if (p.reimbPay > 0) {
      var rows = [], add = function (coll) { return function (e) { if (e && !e.deleted && !e.reimbursedAt && e.source !== "installment" && ["fuel", "fuel/mileage"].indexOf(e.category || "") < 0 && (e.paidBy || e.memberId) === p.id) rows.push({ coll: coll, id: e.id, cents: Math.round((+e.amount || 0) * 100) }); }; };
      var inColl = function (coll, e) { return (d[coll] || []).some(function (x) { return x && x.id === e.id; }); };
      (d.jobs || []).forEach(function (j) { if (!j || j.deleted) return; plExpenses(j).filter(function (e) { return e && inColl("jobExpenses", e); }).forEach(add("jobExpenses")); plMaterials(j).filter(function (e) { return e && inColl("jobMaterials", e); }).forEach(add("jobMaterials")); });
      (d.expenses || []).forEach(add("expenses"));
      var cents = rows.reduce(function (s, r) { return s + r.cents; }, 0);
      if (cents > 0) {
        out.push(stamp({ id: "disb_reimb_" + ymd + "_" + p.slug, type: "reimb", memberId: p.id, amount: cents / 100, note: "Payout run " + per + ": expenses " + p.name + " fronted (" + rows.length + " receipts, flagged reimbursed). Reimbursement, not pay." }));
        rows.forEach(function (r) { settle.push({ coll: r.coll, id: r.id, memberId: p.id }); });
      }
    }
  });
  out.push(stamp({ id: "disb_payrun_tax_" + ymd, type: "reserve", amount: b.totals.taxNow / 100, from: b.from, to: b.to,
    note: "Payout run " + per + ": move " + money(b.totals.taxNow) + " (25% of " + money(b.totals.collectedNet) + " collected, after hard costs) to the tax reserve. Business fund keeps " + money(b.totals.businessNow) + " in checking." }));
  return { disbursements: out, settle: settle };
}

if (typeof window !== "undefined") { window.payrunBuild = payrunBuild; window.payrunRecords = payrunRecords; }
if (typeof module !== "undefined" && module.exports) module.exports = { prLastFriday: prLastFriday, prAdd: prAdd, prSlug: prSlug };
