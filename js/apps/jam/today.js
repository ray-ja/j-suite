/* js/apps/jam/today.js — Today (this week's jobs, leads due a follow-up, open quotes) and Customers & Leads
   (search; a lead shows its next follow-up date; tap to call / text / email; one-tap "log a note" and "next date"). */
var JT = { data: null, custs: null, q: "", leads: true, timer: null, open: "" };

function jtLoad() { return apGet("today", "today").then(function (j) { JT.data = j; AP.me = j.me; return j; }); }
function jtJob(j) {
  var money = j.total == null ? "" : (j.paid ? '<span class="paid">Paid ' + apMoney(j.total) + '</span>' : '<span>' + apMoney(j.balance) + ' due</span>');
  return '<div class="card' + (j.done ? " dim" : "") + '"' + (j.quoteId ? ' onclick="apGo(\'quote\',\'' + apEsc(j.quoteId) + '\')"' : '') + '>'
    + '<div class="row"><b class="grow">' + apEsc(apTime(j.time) ? apTime(j.time) + " · " : "") + apEsc(j.customer || j.title) + '</b>' + money + '</div>'
    + '<div class="sub">' + apEsc(j.title) + (j.crew.length ? " · " + apEsc(j.crew.join(", ")) : "") + (j.done ? " · ✓ done" : "") + '</div>'
    + '<div class="acts">' + (j.phone ? '<a class="btn" href="' + apTel(j.phone) + '" onclick="event.stopPropagation()">📞 Call</a>' : '')
    + (j.address ? '<a class="btn" target="_blank" rel="noopener" href="' + apMap(j.address) + '" onclick="event.stopPropagation()">📍 ' + apEsc(j.address.split(",")[0]) + '</a>' : '') + '</div></div>';
}
function jtQuoteRow(q) {
  return '<div class="card" onclick="apGo(\'quote\',\'' + apEsc(q.id) + '\')"><div class="row"><b class="grow">' + apEsc(q.cust || "Customer") + '</b><b>' + apMoney(q.total) + '</b></div>'
    + '<div class="sub">#' + q.num + ' · ' + apEsc(q.items.map(function (i) { return i.name; }).join(", ")) + '</div></div>';
}
function jtTodayView() {
  var d = JT.data; if (!d) return '<p class="pad sub">Loading…</p>';
  var h = d._stale ? '<div class="note">No signal: showing what this phone saw last.</div>' : "";
  if ((d.leadsDue || []).length) h += '<h2>Follow up</h2>' + d.leadsDue.map(function (c) { return jtCust(c, "due"); }).join("");
  var days = {}; d.jobs.forEach(function (j) { (days[j.date] = days[j.date] || []).push(j); });
  var keys = Object.keys(days).sort();
  h += keys.length ? "" : '<h2>Jobs</h2><div class="card sub">No jobs this week.</div>';
  keys.forEach(function (k) { h += '<h2>' + apEsc(apDay(k)) + (k < d.day ? " (overdue)" : "") + '</h2>' + days[k].map(jtJob).join(""); });
  if (d.openQuotes.length) h += '<h2>Open quotes</h2>' + d.openQuotes.map(jtQuoteRow).join("");
  return h;
}

/* --- one customer / lead card (used on Today and in the list) --- */
function jtFind(id) { return ((JT.data && JT.data.leadsDue) || []).concat(JT.custs || []).filter(function (c) { return c.id === id; }); }
function jtCust(c, where) {
  var today = apToday(), late = c.next && c.next <= today, key = where + ":" + c.id, nm = c.name || c.company || "Customer";
  var h = '<div class="card" id="jc_' + apEsc(where + "_" + c.id) + '"><div class="row"><b class="grow">' + apEsc(nm) + '</b>'
    + (c.status ? '<span class="chip' + (c.status === "Lead" ? " lead" : "") + '">' + apEsc(c.status) + '</span>' : '') + '</div>'
    + (c.company ? '<div class="sub">' + apEsc(c.company) + '</div>' : '')
    + (c.status === "Lead" ? '<div class="' + (late ? "warn" : "sub") + '">' + (c.next ? "Next: " + apEsc(apDay(c.next)) + (c.next < today ? " (overdue)" : "") : "No follow-up date") + '</div>' : '')
    + (c.address || c.town ? '<div class="sub">' + apEsc(c.address || c.town) + '</div>' : '')
    + (c.notes && c.notes.length ? '<div class="sub nt">' + apEsc(c.notes[c.notes.length - 1].text) + '</div>' : '')
    + '<div class="acts">' + (c.phone ? '<a class="btn" href="' + apTel(c.phone) + '">📞 Call</a><a class="btn" href="sms:' + apEsc(String(c.phone).replace(/[^\d+]/g, "")) + '">💬 Text</a>' : '')
    + (c.email ? '<a class="btn" href="mailto:' + apEsc(c.email) + '">✉️ Email</a>' : '')
    + (c.address ? '<a class="btn" target="_blank" rel="noopener" href="' + apMap(c.address) + '">📍 Map</a>' : '')
    + '<button class="btn" onclick="jtOpen(\'' + apEsc(key) + '\')">📝 Note' + (c.status === "Lead" ? " / next" : "") + '</button>'
    + '<button class="btn acc" onclick="jqStartFor(\'' + apEsc(c.id) + '\')">+ Quote</button></div>';
  if (JT.open === key) {
    h += '<textarea id="jn_' + apEsc(key) + '" class="big" rows="3" placeholder="What happened? (called, left a message…)"></textarea>'
      + '<button class="btn acc big" onclick="jtNote(\'' + apEsc(c.id) + '\',\'' + apEsc(key) + '\')">Log note</button>';
    if (c.status === "Lead") h += '<div class="row two"><input id="jd_' + apEsc(key) + '" class="big" type="date" value="' + apEsc(c.next || "") + '"><button class="btn big" onclick="jtNext(\'' + apEsc(c.id) + '\',document.getElementById(\'jd_' + apEsc(key) + '\').value)">Set next date</button></div>'
      + '<div class="chips">' + [[2, "+2 days"], [7, "+1 week"], [14, "+2 weeks"]].map(function (o) { return '<button class="chip" onclick="jtNext(\'' + apEsc(c.id) + '\',jtPlus(' + o[0] + '))">' + o[1] + '</button>'; }).join("")
        + '<button class="chip" onclick="jtNext(\'' + apEsc(c.id) + '\',\'\')">Clear</button></div>';
  }
  return h + '</div>';
}
function jtPlus(n) { var t = new Date(apToday() + "T12:00:00"); t.setDate(t.getDate() + n); return t.getFullYear() + "-" + ("0" + (t.getMonth() + 1)).slice(-2) + "-" + ("0" + t.getDate()).slice(-2); }
function jtOpen(key) { JT.open = JT.open === key ? "" : key; jtRepaint(); }
function jtRepaint() { if (AP.view === "custs") jtPaintCusts(); else apRender(); }
function jtApply(r, id, patch) {
  var c = r && r.customer;
  jtFind(id).forEach(function (x) { if (c) Object.assign(x, c); else Object.assign(x, patch); });
  if (c && JT.data && c.status === "Lead") JT.data.leadsDue = (JT.data.leadsDue || []).filter(function (x) { return x.id !== id || (x.next && x.next <= jtPlus(6)); });
  AP.msg = r && r.queued ? "Saved on this phone. It sends when there's signal." : "Saved.";
  JT.open = ""; apRender();
}
function jtNote(id, key) {
  var el = document.getElementById("jn_" + key), text = el ? el.value.trim() : ""; if (!text) return alert("Type the note.");
  var c = jtFind(id)[0] || {};
  apSend("note", { customerId: id, noteId: apId("n"), text: text }, "Note on " + (c.name || c.company || "customer"))
    .then(function (r) { jtApply(r, id, { notes: (c.notes || []).concat([{ text: text }]) }); }, function (e) { alert(e.message); apRender(); });
}
function jtNext(id, d) {
  var c = jtFind(id)[0] || {};
  apSend("next", { customerId: id, next: d || "" }, "Next date for " + (c.name || c.company || "customer"))
    .then(function (r) { jtApply(r, id, { next: d || "" }); }, function (e) { alert(e.message); apRender(); });
}

/* --- Customers & Leads --- */
function jtSearch(v) {
  JT.q = v; clearTimeout(JT.timer);
  JT.timer = setTimeout(function () {
    var key = JT.q ? null : (JT.leads ? "leads" : "custs");
    apGet("customers?q=" + encodeURIComponent(JT.q) + (JT.leads ? "&leads=1" : ""), key).then(function (j) { JT.custs = j.customers; jtPaintCusts(); }, function (e) { JT.custs = null; var b = document.getElementById("custlist"); if (b) b.innerHTML = '<div class="note">' + apEsc(e.message) + '</div>'; });
  }, JT.q ? 250 : 0);
}
function jtMode(leads) { JT.leads = leads; JT.custs = null; apRender(); }
function jtPaintCusts() {
  var b = document.getElementById("custlist"); if (!b) return;
  var l = JT.custs || [];
  b.innerHTML = l.length ? l.map(function (c) { return jtCust(c, "list"); }).join("") : '<div class="sub pad">No match.</div>';
}
function jtCustsView() {
  setTimeout(function () { jtSearch(JT.q); }, 0);
  return '<div class="row two"><button class="tile' + (JT.leads ? " on" : "") + '" onclick="jtMode(true)">Leads</button><button class="tile' + (JT.leads ? "" : " on") + '" onclick="jtMode(false)">Everyone</button></div>'
    + '<input id="csearch" class="big" type="search" placeholder="🔍 Name, business, phone, town" value="' + apEsc(JT.q) + '" oninput="jtSearch(this.value)">'
    + '<div id="custlist"><p class="sub pad">Loading…</p></div>';
}
