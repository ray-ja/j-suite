/* js/apps/obx/payrun.js — the Friday Payout run (owner only; the server refuses anyone else). Who gets what since the
   last run, the jobs behind each line, the tax reserve and business fund to move, and what needs fixing first.
   The numbers are the main app's own pay engine (js/207 over js/86 + js/39), run on the server. Approve & record
   writes the payout records (a re-tap changes nothing); it moves no money. Then: a list to paste into Square Payroll. */
var PR = { data: null, open: {}, busy: false, jobsOpen: false, hold: {} };

function prLoad() { return apGet("payrun", "payrun").then(function (j) { PR.data = j; return j; }); }
function prC(c) { c = +c || 0; return (c < 0 ? "−" : "") + apMoney(Math.abs(c) / 100); }
function prHold(id) { PR.hold[id] = !PR.hold[id]; apRender(); }
function prTotal(d) { return d.people.reduce(function (s, p) { return s + (PR.hold[p.id] ? 0 : p.pay + p.reimbPay); }, 0); }
function prToggle(k) { PR.open[k] = !PR.open[k]; apRender(); }
function prLine(label, c, neg) { return c ? '<div class="row"><span class="grow sub">' + label + '</span><span>' + (neg ? "−" : "") + prC(Math.abs(c)) + '</span></div>' : ""; }
function prJobRow(j, p) {
  var share = p ? j.field + j.sales + j.admin : j.amount;
  var bits = [apDay(j.date), j.crew.length ? j.crew.join(", ") : "no crew", j.collected ? "collected" : "not paid yet"];
  if (j.dump) bits.push("dump " + prC(j.dump)); if (j.cardFees) bits.push("card fee " + prC(j.cardFees));
  if (p && j.sales) bits.push("sales " + prC(j.sales)); if (p && j.admin) bits.push("admin " + prC(j.admin));
  return '<div class="step"><div class="grow"><b>' + apEsc(j.title) + '</b><div class="sub">' + apEsc((j.customer ? j.customer + " · " : "") + bits.join(" · ")) + '</div></div><span>' + prC(share) + '</span></div>';
}
function prPerson(p) {
  var tot = p.pay + p.reimbPay, k = "p_" + p.id;
  var h = '<div class="card' + (p.archived || PR.hold[p.id] ? " dim" : "") + '"><div class="row"><b class="grow">' + apEsc(p.name) + (p.archived ? " (archived)" : "") + '</b><b class="' + (p.advance < 0 ? "warn" : "") + '">' + (p.advance < 0 ? "−" + prC(-p.advance) : prC(tot)) + '</b></div>'
    + prLine("Field work", p.field) + prLine("Sales credit", p.sales) + prLine("Admin", p.admin) + prLine("Gas (mileage)", p.mileage)
    + prLine("Expenses fronted", p.reimbPay) + prLine("Carried from before", p.carry, p.carry < 0) + prLine("Already paid this week", p.paidInPeriod, true);
  if (p.advance < 0) h += '<div class="sub">Paid ahead by ' + prC(-p.advance) + (p.reimb ? " (expenses " + prC(p.reimb) + " held against it)" : "") + '. Nothing to pay.</div>';
  if (tot > 0) h += '<button class="btn" onclick="prHold(\'' + apEsc(p.id) + '\')">' + (PR.hold[p.id] ? "On hold · pay this week" : "Hold (not this week)") + '</button> ';
  if (p.jobs.length) h += '<button class="btn" onclick="prToggle(\'' + k + '\')">' + (PR.open[k] ? "Hide jobs" : "Jobs (" + p.jobs.length + ")") + '</button>' + (PR.open[k] ? p.jobs.map(function (j) { return prJobRow(j, p); }).join("") : "");
  return h + '</div>';
}
function prCopy(text) {
  try { navigator.clipboard.writeText(text).then(function () { AP.msg = "Copied."; apRender(); }, function () { prompt("Copy this:", text); }); } catch (e) { prompt("Copy this:", text); }
}
function prCopyCard(d) {
  var sq = d.copy.square || "(nobody to pay)", taxTxt = "Tax reserve transfer: " + d.copy.tax;
  return '<h2>Pay it</h2><div class="card"><div class="sub">Square Payroll, contractor payments:</div><pre style="white-space:pre-wrap;font:inherit;font-size:18px;margin:6px 0">' + apEsc(sq) + '</pre>'
    + '<button class="btn" onclick="prCopy(PR.data.copy.square)">Copy names + amounts</button>'
    + '<div class="row tot"><span class="grow">' + apEsc(taxTxt) + '</span><button class="btn" onclick="prCopy(\'' + apEsc(d.copy.tax) + '\')">Copy</button></div>'
    + '<div class="sub">Business fund ' + apEsc(d.copy.business) + ' stays in checking.</div></div>';
}
function prView() {
  var d = PR.data; if (!d) return '<p class="pad sub">Loading…</p>';
  var t = d.totals, h = (d._stale ? '<div class="note">No signal: showing what this phone saw last.</div>' : "")
    + '<h2>Payout run · ' + apEsc(apDay(d.from)) + ' to ' + apEsc(apDay(d.to)) + '</h2>';
  if (d.recorded) h += '<div class="note">✓ Recorded today. Pay it below; tapping again changes nothing.</div>';
  if (d.flags.length) h += '<h2>Fix first</h2><div class="card">' + d.flags.map(function (f) { return '<div class="step"><span class="grow">' + apEsc(f.text) + '</span>' + (f.cents ? '<span>' + prC(f.cents) + '</span>' : '') + '</div>'; }).join("") + '</div>';
  if (d.recorded) h += '<h2>Recorded</h2><div class="card">' + (d.run.people.length ? d.run.people.map(function (p) { return '<div class="row"><span class="grow">' + apEsc(p.name) + '</span><b>' + prC(p.cents) + '</b></div>'; }).join("") : '<div class="sub">Nobody paid.</div>') + '</div>';
  else h += '<h2>People</h2>' + (d.people.length ? d.people.map(prPerson).join("") : '<div class="card sub">Nobody is owed anything.</div>');
  h += '<h2>Tax and business</h2><div class="card">' + prLine("Move to the tax reserve (25%)", t.taxNow) + prLine("Business fund, stays in checking (15%)", t.businessNow)
    + (t.taxLater || t.businessLater ? '<div class="sub">When the unpaid jobs come in: tax ' + prC(t.taxLater) + ', business ' + prC(t.businessLater) + '.</div>' : "")
    + '<div class="sub">' + (t.balanced ? "✓ Adds up: " : "⚠ Doesn't add up: ") + 'people ' + prC(t.people) + ' + tax ' + prC(t.tax) + ' + business ' + prC(t.business) + (t.unallocated ? ' + no crew ' + prC(t.unallocated) : "")
    + ' = ' + prC(t.amount) + ' (' + prC(t.gross) + ' in, less ' + prC(t.hardCosts) + ' hard costs).</div></div>';
  if (d.jobs.length) h += '<button class="btn big" onclick="PR.jobsOpen=!PR.jobsOpen;apRender()">' + (PR.jobsOpen ? "Hide this week's jobs" : "This week's jobs (" + d.jobs.length + ")") + '</button>'
    + (PR.jobsOpen ? '<div class="card">' + d.jobs.map(function (j) { return prJobRow(j); }).join("") + '</div>' : "");
  if (d.recorded) h += prCopyCard(d);
  else h += '<button class="btn acc big" style="margin-top:12px"' + (PR.busy ? " disabled" : "") + ' onclick="prApprove()">' + (PR.busy ? "Recording…" : "Approve & record " + prC(prTotal(d))) + '</button><div class="sub pad">Writes the payout records. It doesn\'t move any money.</div>';
  h += '<div class="card"><div class="row"><span class="grow">Friday 8 AM reminder</span><button class="btn" onclick="prRemind(' + (d.remind ? "false" : "true") + ')">' + (d.remind ? "On · turn off" : "Off · turn on") + '</button></div></div>';
  return h;
}
function prPost(body) {
  PR.busy = true; apRender();
  return apFetch("POST", "/api/app/" + AP.app + "/payrun", body).then(function (j) { PR.busy = false; PR.data = j; apCacheSet("payrun", j); apRender(); }, function (e) { PR.busy = false; AP.err = e.message; apRender(); });
}
function prApprove() {
  var d = PR.data; if (!d || PR.busy) return;
  var hold = Object.keys(PR.hold).filter(function (k) { return PR.hold[k]; });
  var who = d.people.filter(function (p) { return p.pay + p.reimbPay > 0 && !PR.hold[p.id]; }).map(function (p) { return p.name + " " + prC(p.pay + p.reimbPay); }).join(", ");
  if (!confirm("Record this payout run?\n\n" + (who || "Nobody to pay") + "\nTax reserve " + d.copy.tax + "\n\nThis only writes the records. You still send the money.")) return;
  prPost({ approve: true, hold: hold }).then(function () { PR.hold = {}; });
}
function prRemind(on) { prPost({ remind: !!on }); }
