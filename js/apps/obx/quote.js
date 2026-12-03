/* js/apps/obx/quote.js — the Quote screen: a customer, then a Yard tile (js/206 yqCalc, the main app's yard
   pricer) or a Junk tile (js/21's load tiers + item fees, sent by the server; record-core junkCalc). The server
   re-prices from the same selections when it saves, so the phone can't drift from j-Suite's numbers. */
var OQ = apCacheGet("draft") || null;
function oqNew(cust) {
  OQ = { id: apId("q"), kind: "", sel: {}, cust: cust || { id: "", name: "", phone: "", address: "", propertyId: "" }, newId: apId("c"), newPropId: apId("p"), found: [] };
  oqKeep(); return OQ;
}
function oqKeep() { apCacheSet("draft", OQ); }
function oqStartFor(custId) {
  var c = (OT.custs || []).find(function (x) { return x.id === custId; }) || {};
  oqNew({ id: c.id || "", name: c.name || "", phone: c.phone || "", address: c.address || "", propertyId: (c.props && c.props[0] && c.props[0].id) || "" });
  apGo("new");
}
function oqKind(k) {
  OQ.kind = k;
  OQ.sel = k === "yard" ? { leaf: "", extraLoads: 0, trees: 0, rental: 0, sweep: 0, hedgeFt: 0, gutterFt: 0, miles: YQ_MILES_DEF, custom: [] }
    : { tier: "", crew: 2, xloads: 0, adders: {}, miles: (OT.data && OT.data.junk && OT.data.junk.milesDef) || 20 };
  oqKeep(); apRender();
}
function oqSet(k, v) { OQ.sel[k] = v; oqKeep(); apRender(); }
function oqBump(k, d) { OQ.sel[k] = Math.max(0, (+OQ.sel[k] || 0) + d); oqKeep(); apRender(); }
function oqAdd(k, d) { OQ.sel.adders[k] = Math.max(0, (+OQ.sel.adders[k] || 0) + d); oqKeep(); apRender(); }
function oqNum(k, v) { OQ.sel[k] = Math.max(0, parseFloat(v) || 0); oqKeep(); apRender(); }
function oqCustom(k, v) { var c = OQ.sel.custom[0] || (OQ.sel.custom[0] = { desc: "", price: 0 }); c[k] = k === "price" ? Math.max(0, parseFloat(v) || 0) : String(v || ""); oqKeep(); apRender(); }
function oqField(k, v) { OQ.cust[k] = String(v || ""); oqKeep(); }

/* --- customer: pick an existing one or type a new one --- */
function oqFind(v) {
  clearTimeout(OQ._t); if (!v || v.length < 2) { OQ.found = []; oqPaintFound(); return; }
  OQ._t = setTimeout(function () { apGet("customers?q=" + encodeURIComponent(v)).then(function (j) { OQ.found = j.customers.slice(0, 6); oqPaintFound(); }, function () {}); }, 250);
}
function oqPaintFound() {
  var b = document.getElementById("found"); if (!b) return;
  b.innerHTML = (OQ.found || []).map(function (c, i) { return '<button class="pick" onclick="oqPick(' + i + ')"><b>' + apEsc(c.name) + '</b><span class="sub"> ' + apEsc(c.address || c.phone || "") + '</span></button>'; }).join("");
}
function oqPick(i) { var c = OQ.found[i]; OQ.cust = { id: c.id, name: c.name, phone: c.phone, address: c.address, propertyId: (c.props[0] && c.props[0].id) || "" }; OQ.found = []; oqKeep(); apRender(); }
function oqClearCust() { OQ.cust = { id: "", name: "", phone: "", address: "", propertyId: "" }; oqKeep(); apRender(); }
function oqCustView() {
  var c = OQ.cust;
  if (c.id) return '<div class="card"><div class="row"><div class="grow"><b>' + apEsc(c.name) + '</b><div class="sub">' + apEsc(c.address || "no address on file") + '</div></div><button class="btn" onclick="oqClearCust()">Change</button></div>'
    + (c.address ? "" : '<input class="big" placeholder="Property address" oninput="oqField(\'address\',this.value)">') + '</div>';
  return '<div class="card"><input class="big" type="search" placeholder="🔍 Existing customer" oninput="oqFind(this.value)"><div id="found"></div>'
    + '<div class="sub">or new:</div><input class="big" placeholder="Name" value="' + apEsc(c.name) + '" oninput="oqField(\'name\',this.value)">'
    + '<input class="big" inputmode="tel" placeholder="Phone" value="' + apEsc(c.phone) + '" oninput="oqField(\'phone\',this.value)">'
    + '<input class="big" placeholder="Address" value="' + apEsc(c.address) + '" oninput="oqField(\'address\',this.value)"></div>';
}

/* --- the two tiles --- */
function oqCalc() {
  if (OQ.kind === "yard") { var y = yqCalc(OQ.sel); return { price: y.price, cost: y.cost, lines: y.lines }; }
  var P = OT.data && OT.data.junk; if (!P) return { price: 0, cost: 0, lines: [] };
  var j = RC.junkCalc(P, OQ.sel); return { price: j.price, cost: RC.r2(j.cost + RC.mileageCost(j.miles, OT.data.mileRate || 0.725)), lines: j.lines };
}
function oqYardView() {
  var s = OQ.sel, P = YQ_PRICES, cu = s.custom[0] || { desc: "", price: "" };
  return '<div class="card"><b>Leaf cleanup</b><div class="row two">'
    + YQ_LEAF.map(function (t) { return [t.k, t.label, t.sub, P[t.key]]; }).map(function (o) {
      return '<button class="tile' + (s.leaf === o[0] ? " on" : "") + '" onclick="oqSet(\'leaf\',OQ.sel.leaf===\'' + o[0] + '\'?\'\':\'' + o[0] + '\')">' + o[1] + '<br><b>' + apMoney(o[3]) + '</b> <small>' + o[2] + '</small></button>';
    }).join("") + '</div>'
    + apStep("Extra trailer load", apMoney(P.extraLoad) + " each", s.extraLoads, "oqBump('extraLoads',-1)", "oqBump('extraLoads',1)")
    + apStep("Small trees", apMoney(P.treeFirst) + " first, " + apMoney(P.treeExtra) + " each extra", s.trees, "oqBump('trees',-1)", "oqBump('trees',1)")
    + apStep("Holiday rental refresh", apMoney(P.rental), s.rental, "oqBump('rental',-1)", "oqBump('rental',1)")
    + apStep("Commercial lot sweep", apMoney(P.sweep) + " a visit", s.sweep, "oqBump('sweep',-1)", "oqBump('sweep',1)")
    + '<div class="step"><div class="grow"><b>Hedge trimming</b><div class="sub">$' + P.hedgePerFt + '/ft, ' + apMoney(P.hedgeMin) + ' min</div></div><input class="num" type="number" inputmode="numeric" value="' + (s.hedgeFt || "") + '" placeholder="ft" onchange="oqNum(\'hedgeFt\',this.value)"></div>'
    + '<div class="step"><div class="grow"><b>Gutter cleaning</b><div class="sub">' + apMoney(P.gutterBase) + ' up to ' + P.gutterBaseFt + ' ft, $' + P.gutterPerFt + '/ft over, one-story</div></div><input class="num" type="number" inputmode="numeric" value="' + (s.gutterFt || "") + '" placeholder="ft" onchange="oqNum(\'gutterFt\',this.value)"></div>'
    + '<div class="step"><input class="grow" placeholder="Custom line" value="' + apEsc(cu.desc) + '" onchange="oqCustom(\'desc\',this.value)"><input class="num" type="number" inputmode="decimal" placeholder="$" value="' + (cu.price || "") + '" onchange="oqCustom(\'price\',this.value)"></div></div>';
}
function oqJunkView() {
  var s = OQ.sel, P = OT.data && OT.data.junk;
  if (!P) return '<div class="note">Junk prices load with signal. Open Today once, then come back.</div>';
  var h = '<div class="card"><b>Crew</b><div class="row two">' + [1, 2].map(function (n) { return '<button class="tile' + (+s.crew === n ? " on" : "") + '" onclick="oqSet(\'crew\',' + n + ')">' + (n === 1 ? "One person" : "Two people") + '<br><b>' + apMoney(n === 1 ? P.min1 : P.min) + '</b> <small>min</small></button>'; }).join("") + '</div>'
    + '<b>How much</b><div class="row two">' + P.tiers.filter(function (t) { return t.k !== "xload"; }).map(function (t) {
      var amt = t.k === "t25" && +s.crew === 1 ? P.min1 : t.amt;
      return '<button class="tile' + (s.tier === t.k ? " on" : "") + '" onclick="oqSet(\'tier\',OQ.sel.tier===\'' + t.k + '\'?\'\':\'' + t.k + '\')">' + apEsc(t.name) + '<br><b>' + apMoney(amt) + '</b></button>';
    }).join("") + '</div>';
  var xl = P.tiers.find(function (t) { return t.k === "xload"; });
  if (xl) h += apStep("Extra trailer load", apMoney(xl.amt) + " each", s.xloads, "oqBump('xloads',-1)", "oqBump('xloads',1)");
  P.adders.forEach(function (a) { h += apStep(a.name, apMoney(a.amt) + " each", +s.adders[a.k] || 0, "oqAdd('" + a.k + "',-1)", "oqAdd('" + a.k + "',1)"); });
  return h + '</div>';
}
function oqView() {
  if (!OQ) oqNew();
  var h = '<h2>New quote</h2>' + oqCustView()
    + '<div class="row two"><button class="tile big' + (OQ.kind === "yard" ? " on" : "") + '" onclick="oqKind(\'yard\')">🍂 Yard</button><button class="tile big' + (OQ.kind === "junk" ? " on" : "") + '" onclick="oqKind(\'junk\')">🚚 Junk</button></div>';
  if (!OQ.kind) return h;
  h += OQ.kind === "yard" ? oqYardView() : oqJunkView();
  var c = oqCalc();
  h += '<div class="card"><div class="step"><div class="grow sub">Round-trip miles</div><input class="num" type="number" inputmode="decimal" value="' + OQ.sel.miles + '" onchange="oqNum(\'miles\',this.value)"></div>' + apMoneyStrip(RC.money4(c.price, c.cost)) + '</div>';
  h += '<div class="foot"><div class="grow"><small>Quote</small><br><b class="amt">' + apMoney(c.price) + '</b></div><button class="btn acc big" onclick="oqSave()"' + (AP.busy ? " disabled" : "") + '>Save quote →</button>'
    + '<button class="btn" onclick="if(confirm(\'Start over?\')){oqNew();apRender();}">✕</button></div>';
  return h;
}
function oqSave() {
  var c = OQ.cust, miss = [];
  if (!c.id && !c.name.trim()) miss.push("name"); if (!c.id && !c.phone.trim()) miss.push("phone"); if (!c.address.trim() && !c.propertyId) miss.push("address");
  if (!oqCalc().lines.length) return alert("Tap at least one package.");
  if (miss.length) return alert("Customer needs: " + miss.join(", "));
  var body = { id: OQ.id, kind: OQ.kind, sel: OQ.sel, customer: { id: c.id, name: c.name.trim(), phone: c.phone.trim(), address: c.address.trim(), propertyId: c.propertyId, newId: OQ.newId, newPropId: OQ.newPropId } };
  AP.busy = true; apRender();
  apSend("quote", body, "Quote for " + (c.name || "customer")).then(function (r) {
    AP.busy = false; var id = OQ.id; oqNew();
    if (r.queued) { AP.msg = "Saved on this phone. It sends when there's signal."; return apGo("today"); }
    apGo("quote", id);
  }, function (e) { AP.busy = false; alert(e.message); apRender(); });
}
