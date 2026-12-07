/* OBX Junk Co. — paid status and pay per job (Ray 2026-12-07: show if they've paid, and show each person what they
   make from the job). Interface only: every number comes from j-Suite's pay engine on the server.
   - job.paid (crew list) / owner job.paidStatus: {paid, amount, method, at, balance}
   - job.myPay: the viewer's OWN share only {amount, basis: estimate|owed|final, note}; null when not on the job
   - owner job.payouts: the whole split, Ray's phone only (fetched from /api/app/junk/today) */
var JK_BASIS = { estimate: "Estimate", owed: "Owed (job done)", final: "Final (customer paid)" };

function jkPaidOf(j) { return j.paid || (JK_OWNER && JK_OWNER.jobs && JK_OWNER.jobs[j.id] && JK_OWNER.jobs[j.id].paidStatus) || null; }
function jkPaidChip(j) {
  var p = jkPaidOf(j);
  if (p && p.paid) return '<span class="chip ok">Paid ' + jkMoney(p.amount) + (p.method ? " · " + jkEsc(p.method) : "") + '</span>';
  if (p && p.balance > 0 && j.done) return '<span class="chip warn">Unpaid ' + jkMoney(p.balance) + '</span>';
  return "";
}
/* the customer's payment, whichever way it came in (on site, the invoice link, or j-Suite) */
function jkPaidHTML(j) {
  var p = jkPaidOf(j); if (!p) return "";
  if (p.paid) return '<div class="card" style="border-color:#b9dcbb"><div class="chip ok">✅ Paid ' + jkMoney(p.amount) + (p.method ? " by " + jkEsc(p.method) : "") + (p.at ? " · " + jkEsc(typeof p.at === "number" ? jkTime(p.at) : p.at) : "") + '</div></div>';
  return '<div class="card"><div class="muted">Not paid yet</div><div style="font-weight:700">Balance ' + jkMoney(p.balance) + '</div></div>';
}
/* what THIS person makes from the job (never anyone else's number) */
function jkMyPayHTML(j) {
  var m = j.myPay; if (!m || m.amount == null) return "";
  return '<h2>Your pay from this job</h2><div class="card"><div class="big">' + jkMoney(m.amount) + '</div><div class="chip ' + (m.basis === "final" ? "ok" : "warn") + '">' + jkEsc(JK_BASIS[m.basis] || m.basis || "") + '</div>' +
    (m.note ? '<div class="muted small" style="margin-top:6px">' + jkEsc(m.note) + '</div>' : "") + '</div>';
}
/* Ray's phone: the whole split for the job */
function jkPayoutsHTML(j) {
  var o = JK_OWNER && JK_OWNER.jobs && JK_OWNER.jobs[j.id], P = o && o.payouts; if (!P) return "";
  var h = '<h2>Split · ' + jkEsc(JK_BASIS[P.basis] || P.basis || "") + '</h2><div class="card">', row = function (a, b) { return '<div class="line"><span class="grow">' + a + '</span><span class="amt">' + jkMoney(b) + '</span></div>'; };
  h += row("Job total", P.total);
  if (P.hardCosts) h += row("Costs off the top", P.hardCosts);
  h += row("Tax reserve", P.tax) + row("Business fund", P.business);
  (P.people || []).forEach(function (x) { h += row(jkEsc(x.name) + ' <span class="muted small">' + jkEsc(x.role) + '</span>', x.amount); });
  return h + '</div>';
}
/* owner: keep the owner view of today's jobs (split + paid status) fresh on every refresh */
function jkOwnerJobs(j) {
  var m = {}; (j.jobs || []).forEach(function (x) { if (x && x.id) m[x.id] = x; }); return m;
}
