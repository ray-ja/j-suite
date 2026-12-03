/* js/apps/obx/today.js — the Today and Customers screens (read-only). Today = this week's jobs, with what the
   junk truck logged (arrived / started / done / paid), plus open quotes waiting to be booked. */
var OT = { data: null, custs: null, q: "", timer: null };

function otLoad() {
  return apGet("today", "today").then(function (j) { OT.data = j; AP.me = j.me; return j; });
}
function otTruck(t) {
  if (!t) return "";
  var s = [];
  if (t.arrived) s.push("arrived"); if (t.started) s.push("started"); if (t.done) s.push("done");
  if (t.pay) s.push("paid " + t.pay.method + " " + apMoney(t.pay.amount));
  return s.length ? '<div class="chips">🚚 ' + s.map(function (x) { return '<span class="chip">' + apEsc(x) + '</span>'; }).join("") + '</div>' : "";
}
function otJob(j) {
  var money = j.total == null ? "" : (j.paid ? '<span class="paid">Paid ' + apMoney(j.total) + '</span>' : '<span>' + apMoney(j.balance) + ' due</span>');
  return '<div class="card' + (j.done ? " dim" : "") + '"' + (j.quoteId ? ' onclick="apGo(\'quote\',\'' + apEsc(j.quoteId) + '\')"' : '') + '>'
    + '<div class="row"><b class="grow">' + apEsc(apTime(j.time) ? apTime(j.time) + " · " : "") + apEsc(j.customer || j.title) + '</b>' + money + '</div>'
    + '<div class="sub">' + apEsc(j.title) + (j.crew.length ? " · " + apEsc(j.crew.join(", ")) : "") + (j.done ? " · ✓ done" : "") + '</div>'
    + otTruck(j.truck)
    + '<div class="acts">' + (j.phone ? '<a class="btn" href="' + apTel(j.phone) + '" onclick="event.stopPropagation()">📞 Call</a>' : '')
    + (j.address ? '<a class="btn" target="_blank" rel="noopener" href="' + apMap(j.address) + '" onclick="event.stopPropagation()">📍 ' + apEsc(j.address.split(",")[0]) + '</a>' : '') + '</div></div>';
}
function otQuoteRow(q) {
  return '<div class="card" onclick="apGo(\'quote\',\'' + apEsc(q.id) + '\')"><div class="row"><b class="grow">' + apEsc(q.cust || "Customer") + '</b><b>' + apMoney(q.total) + '</b></div>'
    + '<div class="sub">#' + q.num + ' · ' + apEsc(q.items.map(function (i) { return i.name; }).join(", ")) + '</div></div>';
}
function otTodayView() {
  var d = OT.data; if (!d) return '<p class="pad sub">Loading…</p>';
  var h = d._stale ? '<div class="note">No signal: showing what this phone saw last.</div>' : "";
  var days = {}; d.jobs.forEach(function (j) { (days[j.date] = days[j.date] || []).push(j); });
  var keys = Object.keys(days).sort();
  if (!keys.length) h += '<div class="card sub">No jobs this week.</div>';
  keys.forEach(function (k) { h += '<h2>' + apEsc(apDay(k)) + (k < d.day ? " (overdue)" : "") + '</h2>' + days[k].map(otJob).join(""); });
  if (d.openQuotes.length) h += '<h2>Open quotes</h2>' + d.openQuotes.map(otQuoteRow).join("");
  return h;
}

/* --- Customers: search, tap to call, address --- */
function otSearch(v) {
  OT.q = v; clearTimeout(OT.timer);
  OT.timer = setTimeout(function () {
    apGet("customers?q=" + encodeURIComponent(OT.q), OT.q ? null : "custs").then(function (j) { OT.custs = j.customers; otPaintCusts(); }, function (e) { OT.custs = null; var b = document.getElementById("custlist"); if (b) b.innerHTML = '<div class="note">' + apEsc(e.message) + '</div>'; });
  }, OT.q ? 250 : 0);
}
function otPaintCusts() {
  var b = document.getElementById("custlist"); if (!b) return;
  var l = OT.custs || [];
  b.innerHTML = l.length ? l.map(function (c) {
    return '<div class="card"><div class="row"><b class="grow">' + apEsc(c.name) + '</b></div>'
      + (c.address ? '<div class="sub">' + apEsc(c.address) + '</div>' : '')
      + '<div class="acts">' + (c.phone ? '<a class="btn" href="' + apTel(c.phone) + '">📞 ' + apEsc(c.phone) + '</a>' : '')
      + (c.address ? '<a class="btn" target="_blank" rel="noopener" href="' + apMap(c.address) + '">📍 Map</a>' : '')
      + '<button class="btn acc" onclick="oqStartFor(\'' + apEsc(c.id) + '\')">+ Quote</button></div></div>';
  }).join("") : '<div class="sub pad">No match.</div>';
}
function otCustsView() {
  setTimeout(function () { otSearch(OT.q); }, 0);
  return '<input id="csearch" class="big" type="search" placeholder="🔍 Name, phone or address" value="' + apEsc(OT.q) + '" oninput="otSearch(this.value)">'
    + '<div id="custlist"><p class="sub pad">Loading…</p></div>';
}
