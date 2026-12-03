/* js/apps/quote-page.js — the one-quote page every spin-off shares (2026-12-03): the lines and total, call / text,
   Book (date, time, crew) and Pay (cash or check recorded on the server, which books the income; card = a Stripe
   link from /api/stripe/paylink that the existing webhook matches by metadata.quoteId). The app sets AP.brandOf(q). */
var QP = { quote: null, crew: [], book: null };
AP.brandOf = AP.brandOf || function () { return document.body.getAttribute("data-brand") || ""; };

function qpLoad(id) {
  QP.quote = null; apRender();
  return apGet("quote?id=" + encodeURIComponent(id), "q_" + id).then(function (j) { QP.quote = j.quote; QP.crew = j.crew; QP.book = null; apRender(); }, apFail);
}
function qpView() {
  var q = QP.quote; if (!q) return '<p class="pad sub">Loading…</p>';
  var h = '<h2>#' + q.num + ' · ' + apEsc(q.cust) + '</h2><div class="card">'
    + q.items.map(function (i) { return '<div class="row"><span class="grow">' + apEsc(i.name) + (i.qty > 1 ? " × " + i.qty : "") + '</span><span>' + apMoney(i.price * i.qty) + '</span></div>'; }).join("")
    + '<div class="row tot"><b class="grow">Total</b><b>' + apMoney(q.total) + '</b></div>' + (q.paidAmt ? '<div class="row"><span class="grow">Paid</span><span>' + apMoney(q.paidAmt) + '</span></div><div class="row"><b class="grow">Balance</b><b>' + apMoney(q.balance) + '</b></div>' : '')
    + (q.cost != null ? apMoneyStrip(q) : "")
    + '<div class="acts">' + (q.phone ? '<a class="btn" href="' + apTel(q.phone) + '">📞 Call</a><a class="btn" href="sms:' + apEsc(String(q.phone).replace(/[^\d+]/g, "")) + '">💬 Text</a>' : '')
    + (q.address ? '<a class="btn" target="_blank" rel="noopener" href="' + apMap(q.address) + '">📍 Map</a>' : '') + '</div></div>';
  h += '<h2>Book</h2><div class="card">' + (q.job ? '<div class="sub">Booked ' + apEsc(apDay(q.job.date)) + (q.job.time ? " " + apTime(q.job.time) : "") + (q.job.crew.length ? " · " + apEsc(q.job.crew.join(", ")) : "") + '</div>' : '') + qpBookForm(q) + '</div>';
  h += '<h2>Pay</h2><div class="card">' + (q.paid ? '<div class="paid big">✓ Paid in full</div>' : qpPayForm(q))
    + (q.payments.length ? '<div class="sub">' + q.payments.map(function (p) { return apMoney(p.amount) + " " + apEsc(p.method) + " " + apEsc(p.date); }).join(" · ") + '</div>' : '') + '</div>';
  return h + '<p class="pad sub">Anything else (edits, invoices, discounts): <a href="/">open j-Suite</a>.</p>';
}
function qpBookForm(q) {
  var b = QP.book || (QP.book = { date: (q.job && q.job.date) || apToday(), time: (q.job && q.job.time) || "", crew: ((q.job && q.job.crewIds) || []).slice() });
  return '<div class="row two"><input class="big" type="date" value="' + apEsc(b.date) + '" onchange="QP.book.date=this.value"><input class="big" type="time" value="' + apEsc(b.time) + '" onchange="QP.book.time=this.value"></div>'
    + '<div class="chips">' + QP.crew.map(function (c) { var on = b.crew.indexOf(c.id) >= 0; return '<button class="chip' + (on ? " on" : "") + '" onclick="qpCrew(\'' + apEsc(c.id) + '\')">' + (on ? "✓ " : "") + apEsc(c.name) + '</button>'; }).join("") + '</div>'
    + '<button class="btn acc big" onclick="qpBook()">' + (q.job ? "Reschedule" : "Book it") + '</button>';
}
function qpCrew(id) { var l = QP.book.crew, i = l.indexOf(id); if (i >= 0) l.splice(i, 1); else l.push(id); apRender(); }
function qpBook() {
  var q = QP.quote, b = QP.book; if (!b.date) return alert("Pick a date.");
  apSend("book", { quoteId: q.id, jobId: apId("j"), date: b.date, time: b.time, crew: b.crew }, "Booking for " + q.cust).then(qpAfter, qpErr);
}
function qpPayForm(q) {
  return '<input id="pamt" class="big" type="number" inputmode="decimal" value="' + q.balance + '"><input id="pref" class="big" placeholder="Check # (optional)">'
    + '<div class="row two"><button class="btn acc big" onclick="qpPay(\'cash\')">💵 Cash</button><button class="btn acc big" onclick="qpPay(\'check\')">🧾 Check</button></div>'
    + (q.paymentLink ? '<div class="acts"><a class="btn" target="_blank" rel="noopener" href="' + apEsc(q.paymentLink) + '">💳 Open card page</a><a class="btn" href="' + qpSms(q) + '">💬 Text the link</a></div>'
      : '<button class="btn big" onclick="qpCard()">💳 Card: make a pay link</button>');
}
function qpSms(q) { return "sms:" + String(q.phone || "").replace(/[^\d+]/g, "") + "?&body=" + encodeURIComponent(AP.brandOf(q) + ": your total is " + apMoney(q.balance) + ". Pay by card here: " + q.paymentLink); }
function qpPay(method) {
  var q = QP.quote, amt = parseFloat(document.getElementById("pamt").value) || 0; if (!(amt > 0)) return alert("Enter the amount.");
  if (!confirm("Record " + apMoney(amt) + " " + method + " from " + q.cust + "?")) return;
  apSend("pay", { quoteId: q.id, payId: apId("pay"), method: method, amount: amt, ref: document.getElementById("pref").value.trim() }, apMoney(amt) + " " + method + " from " + q.cust).then(qpAfter, qpErr);
}
function qpCard() {
  var q = QP.quote; if (!(q.balance >= 0.5)) return alert("Nothing left to charge.");
  apFetch("POST", "/api/stripe/paylink", { amountCents: Math.round(q.balance * 100), label: AP.brandOf(q) + " · " + q.cust + " · #" + q.num, quoteId: q.id, org: AP.app })
    .then(function (l) { return apSend("pay", { quoteId: q.id, method: "link", url: l.url, linkId: l.id }, "Card link for " + q.cust); })
    .then(qpAfter, qpErr);
}
function qpAfter(r) {
  if (r && r.quote) { QP.quote = r.quote; QP.book = null; AP.msg = "Saved."; }
  else if (r && r.queued) AP.msg = "Saved on this phone. It sends when there's signal.";
  apRender();
}
function qpErr(e) { alert(e.message); apRender(); }
AP.onSent = function (it, j) { if (AP.view === "quote" && j && j.quote && QP.quote && j.quote.id === QP.quote.id) { QP.quote = j.quote; } };
