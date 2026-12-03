/* js/apps/obx/app.js — the OBX sales app: sign-in, the tab bar, and the quote page (Book & Pay).
   Spin-offs cover only the daily jobs; everything else is a link to j-Suite. */
var OA = { quote: null, crew: [], book: null };
var VIEW = document.getElementById("view");

function apGo(view, arg) { AP.view = view; AP.arg = arg || null; window.scrollTo(0, 0); apLoadView(); }
function apLoadView() {
  if (!AP.tok) return apRender();
  if (AP.view === "today") return otLoad().then(apRender, apFail);
  if (AP.view === "quote") { OA.quote = null; apRender(); return apGet("quote?id=" + encodeURIComponent(AP.arg), "q_" + AP.arg).then(function (j) { OA.quote = j.quote; OA.crew = j.crew; OA.book = null; apRender(); }, apFail); }
  if (AP.view === "new" && !(OT.data && OT.data.junk)) return otLoad().then(apRender, apRender);
  apRender();
}
function apFail(e) { AP.err = e.message; apRender(); }

function apRender() {
  if (!AP.tok) { VIEW.innerHTML = oaLoginView(); document.getElementById("tabs").hidden = true; return; }
  document.getElementById("tabs").hidden = false;
  ["today", "custs", "new"].forEach(function (k) { var b = document.getElementById("tab_" + k); if (b) b.className = AP.view === k ? "on" : ""; });
  var ob = apOutbox(), h = "";
  if (AP.err) h += '<div class="note bad" onclick="AP.err=\'\';apRender()">' + apEsc(AP.err) + ' ✕</div>';
  if (AP.msg) h += '<div class="note" onclick="AP.msg=\'\';apRender()">' + apEsc(AP.msg) + ' ✕</div>';
  if (ob.length) h += '<div class="note">⏳ ' + ob.length + ' waiting to send: ' + apEsc(ob.map(function (x) { return x.label; }).join(", ")) + ' <button class="btn" onclick="apFlush().then(apLoadView)">Send now</button></div>';
  if (AP.view === "today") h += otTodayView();
  else if (AP.view === "custs") h += otCustsView();
  else if (AP.view === "new") h += oqView();
  else if (AP.view === "quote") h += oaQuoteView();
  VIEW.innerHTML = h;
}

/* --- sign in (the normal j-Suite login) --- */
function oaLoginView() {
  return '<div class="card login"><h2>Sign in</h2><input id="lu" class="big" autocomplete="username" placeholder="Username"><input id="lp" class="big" type="password" autocomplete="current-password" placeholder="Password">'
    + '<button class="btn acc big" onclick="oaLogin()">Sign in</button><div class="sub">' + apEsc(AP.err) + '</div></div>';
}
function oaLogin() {
  AP.err = "";
  apLogin(document.getElementById("lu").value.trim(), document.getElementById("lp").value).then(function () { apGo("today"); apFlush(); }, function (e) { AP.err = e.status === 401 ? "Wrong username or password." : e.message; apRender(); });
}

/* --- one quote: call / text, book it, take payment --- */
function oaQuoteView() {
  var q = OA.quote; if (!q) return '<p class="pad sub">Loading…</p>';
  var h = '<h2>#' + q.num + ' · ' + apEsc(q.cust) + '</h2><div class="card">'
    + q.items.map(function (i) { return '<div class="row"><span class="grow">' + apEsc(i.name) + (i.qty > 1 ? " × " + i.qty : "") + '</span><span>' + apMoney(i.price * i.qty) + '</span></div>'; }).join("")
    + '<div class="row tot"><b class="grow">Total</b><b>' + apMoney(q.total) + '</b></div>' + (q.paidAmt ? '<div class="row"><span class="grow">Paid</span><span>' + apMoney(q.paidAmt) + '</span></div><div class="row"><b class="grow">Balance</b><b>' + apMoney(q.balance) + '</b></div>' : '')
    + (q.cost != null ? apMoneyStrip(q) : "")
    + '<div class="acts">' + (q.phone ? '<a class="btn" href="' + apTel(q.phone) + '">📞 Call</a><a class="btn" href="sms:' + apEsc(String(q.phone).replace(/[^\d+]/g, "")) + '">💬 Text</a>' : '')
    + (q.address ? '<a class="btn" target="_blank" rel="noopener" href="' + apMap(q.address) + '">📍 Map</a>' : '') + '</div></div>';
  h += '<h2>Book</h2><div class="card">' + (q.job ? '<div class="sub">Booked ' + apEsc(apDay(q.job.date)) + (q.job.time ? " " + apTime(q.job.time) : "") + (q.job.crew.length ? " · " + apEsc(q.job.crew.join(", ")) : "") + '</div>' : '') + oaBookForm(q) + '</div>';
  h += '<h2>Pay</h2><div class="card">' + (q.paid ? '<div class="paid big">✓ Paid in full</div>' : oaPayForm(q))
    + (q.payments.length ? '<div class="sub">' + q.payments.map(function (p) { return apMoney(p.amount) + " " + apEsc(p.method) + " " + apEsc(p.date); }).join(" · ") + '</div>' : '') + '</div>';
  return h + '<p class="pad sub">Anything else (edits, invoices, discounts): <a href="/">open j-Suite</a>.</p>';
}
function oaBookForm(q) {
  var b = OA.book || (OA.book = { date: (q.job && q.job.date) || apToday(), time: (q.job && q.job.time) || "", crew: ((q.job && q.job.crewIds) || []).slice() });
  return '<div class="row two"><input class="big" type="date" value="' + apEsc(b.date) + '" onchange="OA.book.date=this.value"><input class="big" type="time" value="' + apEsc(b.time) + '" onchange="OA.book.time=this.value"></div>'
    + '<div class="chips">' + OA.crew.map(function (c) { var on = b.crew.indexOf(c.id) >= 0; return '<button class="chip' + (on ? " on" : "") + '" onclick="oaCrew(\'' + apEsc(c.id) + '\')">' + (on ? "✓ " : "") + apEsc(c.name) + '</button>'; }).join("") + '</div>'
    + '<button class="btn acc big" onclick="oaBook()">' + (q.job ? "Reschedule" : "Book it") + '</button>';
}
function oaCrew(id) { var l = OA.book.crew, i = l.indexOf(id); if (i >= 0) l.splice(i, 1); else l.push(id); apRender(); }
function oaBook() {
  var q = OA.quote, b = OA.book; if (!b.date) return alert("Pick a date.");
  apSend("book", { quoteId: q.id, jobId: apId("j"), date: b.date, time: b.time, crew: b.crew }, "Booking for " + q.cust).then(oaAfter, oaErr);
}
function oaPayForm(q) {
  return '<input id="pamt" class="big" type="number" inputmode="decimal" value="' + q.balance + '"><input id="pref" class="big" placeholder="Check # (optional)">'
    + '<div class="row two"><button class="btn acc big" onclick="oaPay(\'cash\')">💵 Cash</button><button class="btn acc big" onclick="oaPay(\'check\')">🧾 Check</button></div>'
    + (q.paymentLink ? '<div class="acts"><a class="btn" target="_blank" rel="noopener" href="' + apEsc(q.paymentLink) + '">💳 Open card page</a><a class="btn" href="' + oaSms(q) + '">💬 Text the link</a></div>'
      : '<button class="btn big" onclick="oaCard()">💳 Card: make a pay link</button>');
}
function oaSms(q) {
  var biz = q.kind === "junk" ? "OBX Junk Co." : "OBX Lot Solutions";
  return "sms:" + String(q.phone || "").replace(/[^\d+]/g, "") + "?&body=" + encodeURIComponent(biz + ": your total is " + apMoney(q.balance) + ". Pay by card here: " + q.paymentLink);
}
function oaPay(method) {
  var q = OA.quote, amt = parseFloat(document.getElementById("pamt").value) || 0; if (!(amt > 0)) return alert("Enter the amount.");
  if (!confirm("Record " + apMoney(amt) + " " + method + " from " + q.cust + "?")) return;
  apSend("pay", { quoteId: q.id, payId: apId("pay"), method: method, amount: amt, ref: document.getElementById("pref").value.trim() }, apMoney(amt) + " " + method + " from " + q.cust).then(oaAfter, oaErr);
}
function oaCard() {
  var q = OA.quote; if (!(q.balance >= 0.5)) return alert("Nothing left to charge.");
  apFetch("POST", "/api/stripe/paylink", { amountCents: Math.round(q.balance * 100), label: (q.kind === "junk" ? "OBX Junk Co." : "OBX Lot Solutions") + " · " + q.cust + " · #" + q.num, quoteId: q.id, org: "obx" })
    .then(function (l) { return apSend("pay", { quoteId: q.id, method: "link", url: l.url, linkId: l.id }, "Card link for " + q.cust); })
    .then(oaAfter, oaErr);
}
function oaAfter(r) {
  if (r && r.quote) { OA.quote = r.quote; OA.book = null; AP.msg = "Saved."; }
  else if (r && r.queued) AP.msg = "Saved on this phone. It sends when there's signal.";
  apRender();
}
function oaErr(e) { alert(e.message); apRender(); }

AP.onSent = function (it, j) { if (AP.view === "quote" && j && j.quote && OA.quote && j.quote.id === OA.quote.id) { OA.quote = j.quote; } };
apGo("today");
apFlush();
