/* js/apps/jam/quote.js — the Quote screen: a customer, then Jamieson's fixed-price packages (js/apps/jam/packages.js,
   the same file the server re-prices from when it saves). One price per package for the customer. */
var JQ = apCacheGet("draft") || null;
function jqNew(cust) {
  JQ = { id: apId("q"), kind: "pkg", sel: { pk: {}, miles: JP.JAM_MILES_DEF }, cust: cust || { id: "", name: "", phone: "", address: "", propertyId: "" }, newId: apId("c"), newPropId: apId("p"), found: [] };
  jqKeep(); return JQ;
}
function jqKeep() { apCacheSet("draft", JQ); }
function jqStartFor(custId) {
  var c = jtFind(custId)[0] || {};
  jqNew({ id: c.id || "", name: c.name || c.company || "", phone: c.phone || "", address: c.address || "", propertyId: (c.props && c.props[0] && c.props[0].id) || "" });
  apGo("new");
}
function jqBump(k, d) { JQ.sel.pk[k] = Math.max(0, (+JQ.sel.pk[k] || 0) + d); jqKeep(); apRender(); }
function jqMiles(v) { JQ.sel.miles = Math.max(0, parseFloat(v) || 0); jqKeep(); apRender(); }
function jqField(k, v) { JQ.cust[k] = String(v || ""); jqKeep(); }

/* --- customer: pick an existing one or type a new one --- */
function jqFind(v) {
  clearTimeout(JQ._t); if (!v || v.length < 2) { JQ.found = []; jqPaintFound(); return; }
  JQ._t = setTimeout(function () { apGet("customers?q=" + encodeURIComponent(v)).then(function (j) { JQ.found = j.customers.slice(0, 6); jqPaintFound(); }, function () {}); }, 250);
}
function jqPaintFound() {
  var b = document.getElementById("found"); if (!b) return;
  b.innerHTML = (JQ.found || []).map(function (c, i) { return '<button class="pick" onclick="jqPick(' + i + ')"><b>' + apEsc(c.name) + '</b><span class="sub"> ' + apEsc(c.address || c.town || c.phone || "") + '</span></button>'; }).join("");
}
function jqPick(i) { var c = JQ.found[i]; JQ.cust = { id: c.id, name: c.name, phone: c.phone, address: c.address, propertyId: (c.props[0] && c.props[0].id) || "" }; JQ.found = []; jqKeep(); apRender(); }
function jqClearCust() { JQ.cust = { id: "", name: "", phone: "", address: "", propertyId: "" }; jqKeep(); apRender(); }
function jqCustView() {
  var c = JQ.cust;
  if (c.id) return '<div class="card"><div class="row"><div class="grow"><b>' + apEsc(c.name) + '</b><div class="sub">' + apEsc(c.address || "no address on file") + '</div></div><button class="btn" onclick="jqClearCust()">Change</button></div>'
    + (c.address ? "" : '<input class="big" placeholder="Address" oninput="jqField(\'address\',this.value)">') + '</div>';
  return '<div class="card"><input class="big" type="search" placeholder="🔍 Existing customer" oninput="jqFind(this.value)"><div id="found"></div>'
    + '<div class="sub">or new:</div><input class="big" placeholder="Name or business" value="' + apEsc(c.name) + '" oninput="jqField(\'name\',this.value)">'
    + '<input class="big" inputmode="tel" placeholder="Phone" value="' + apEsc(c.phone) + '" oninput="jqField(\'phone\',this.value)">'
    + '<input class="big" placeholder="Address" value="' + apEsc(c.address) + '" oninput="jqField(\'address\',this.value)"></div>';
}

function jqCalc() { var r = JP.calc(JQ.sel); return { price: r.price, cost: RC.r2(r.cost + RC.mileageCost(r.miles, (JT.data && JT.data.mileRate) || 0.725)), lines: r.lines }; }
function jqView() {
  if (!JQ) jqNew();
  var h = '<h2>New quote</h2>' + jqCustView(), grp = "";
  JP.list().forEach(function (p) {
    if (p.grp !== grp) { h += (grp ? '</div>' : '') + '<h2>' + apEsc(p.grp) + '</h2><div class="card">'; grp = p.grp; }
    h += apStep(p.name, apMoney(p.price) + (p.more ? ", " + apMoney(p.more) + " each more" : ""), +JQ.sel.pk[p.k] || 0, "jqBump('" + p.k + "',-1)", "jqBump('" + p.k + "',1)");
  });
  h += '</div>';
  var c = jqCalc();
  h += '<div class="card"><div class="step"><div class="grow sub">Round-trip miles</div><input class="num" type="number" inputmode="decimal" value="' + JQ.sel.miles + '" onchange="jqMiles(this.value)"></div>' + apMoneyStrip(RC.money4(c.price, c.cost))
    + '<div class="sub">Custom work, hourly jobs and the Menu Update Plan: quote in j-Suite.</div></div>';
  h += '<div class="foot"><div class="grow"><small>Quote</small><br><b class="amt">' + apMoney(c.price) + '</b></div><button class="btn acc big" onclick="jqSave()"' + (AP.busy ? " disabled" : "") + '>Save quote →</button>'
    + '<button class="btn" onclick="if(confirm(\'Start over?\')){jqNew();apRender();}">✕</button></div>';
  return h;
}
function jqSave() {
  var c = JQ.cust, miss = [];
  if (!c.id && !c.name.trim()) miss.push("name"); if (!c.id && !c.phone.trim()) miss.push("phone"); if (!c.address.trim() && !c.propertyId) miss.push("address");
  if (!jqCalc().lines.length) return alert("Tap at least one package.");
  if (miss.length) return alert("Customer needs: " + miss.join(", "));
  var body = { id: JQ.id, kind: "pkg", sel: JQ.sel, customer: { id: c.id, name: c.name.trim(), phone: c.phone.trim(), address: c.address.trim(), propertyId: c.propertyId, newId: JQ.newId, newPropId: JQ.newPropId } };
  AP.busy = true; apRender();
  apSend("quote", body, "Quote for " + (c.name || "customer")).then(function (r) {
    AP.busy = false; var id = JQ.id; jqNew();
    if (r.queued) { AP.msg = "Saved on this phone. It sends when there's signal."; return apGo("today"); }
    apGo("quote", id);
  }, function (e) { AP.busy = false; alert(e.message); apRender(); });
}
