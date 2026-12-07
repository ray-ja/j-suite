/* OBX Junk Co. — "+ New job" for Ray (owners/admins only, Ray 2026-12-07). Signed in on a phone browser with his own
   login, never on the truck tablet. Reuses the /obx app's API (apps-api.js), which already refuses crew and tablet logins:
   GET /api/app/junk/today (junk prices + crew roster), GET /api/app/junk/customers?q=, POST /api/app/junk/quote, POST /api/app/junk/book.
   This screen is only an interface (Ray, 2026-12-07: "j-Suite is the single source of truth"): the lines, the drive and the
   total all come from POST /api/app/junk/preview, and the saved quote is priced by the same server code. No math here. */
var JK_NJ = null;          // the form being filled in
var JK_OWNER = null;
var JK_SAVED = null;       // the last job saved: {who, total, url} → the invoice link to hand the customer       // null = not checked yet · {P, crew} = owner · false = not an owner (no button)

function jkNjId(pre) { var s = ""; for (var i = 0; i < 16; i++) s += "abcdefghijklmnopqrstuvwxyz0123456789".charAt(Math.floor(Math.random() * 36)); return pre + s; }
function jkNjOp() { try { if (crypto.randomUUID) return crypto.randomUUID(); } catch (e) {} return jkNjId("op_"); }
function jkNjDay() { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }

/* once per sign-in: may this login add jobs? Only in a browser with a user login (the tablet uses a device token). */
function jkOwnerCheck() {
  if (JK_OWNER === false || !JK.tok) return;   // a browser or Ray's phone in owner mode; never the tablet (no login there)
  var first = JK_OWNER === null; if (first) JK_OWNER = false;
  jkFetch("GET", "/api/app/junk/today").then(function (j) {   // first: may this login add jobs? after that: fresh split + paid status
    if (j && j.junk && j.junk.tiers) { JK_OWNER = { P: j.junk, crew: j.crew || [], jobs: typeof jkOwnerJobs === "function" ? jkOwnerJobs(j) : {} }; if (JK.view !== "new") jkRender(); }
  }, function () { if (first) JK_OWNER = false; });
}
function jkNewBtnHTML() { return JK_OWNER ? '<button class="btn acc wide" style="margin-top:12px" onclick="jkNewOpen()">＋ New job</button>' : ""; }

function jkNewOpen() {
  JK_NJ = { cust: null, name: "", phone: "", address: "", tier: "", crewN: 2, xloads: 0, adders: {}, date: jkNjDay(), time: "", crewIds: [], notes: "",
    qid: jkNjId("q_"), jid: jkNjId("job_"), cid: jkNjId("cust_"), pid: jkNjId("prop_"), opQ: jkNjOp(), opB: jkNjOp(), saving: false, err: "", found: [], prev: null, prevSt: "", keep: [] };
  jkGo("new");
}

function jkNewHTML() {
  if (!JK_NJ || !JK_OWNER) return '<button class="btn ghost sm" onclick="jkGo(\'list\')">← All jobs</button><p class="muted pad">Only Ray can add jobs.</p>';
  var f = JK_NJ, P = JK_OWNER.P, h = '<button class="btn ghost sm" onclick="jkGo(\'list\')">← All jobs</button><h1>New job</h1>';
  // customer
  h += '<h2>Customer</h2><div class="card">';
  if (f.cust) h += '<div class="row"><div class="grow"><div style="font-weight:700">' + jkEsc(f.cust.name) + '</div><div class="muted">' + jkEsc(f.cust.phone) + (f.address ? " · " + jkEsc(f.address) : "") + '</div></div><button class="btn ghost sm" onclick="jkNjUnpick()">Change</button></div>';
  else {
    h += '<label for="nj_n">Name</label><input id="nj_n" value="' + jkEsc(f.name) + '" oninput="jkNjSet(\'name\',this.value);jkNjFind(this.value)" autocomplete="off">' +
      '<label for="nj_p">Phone (optional: the card form asks for it)</label><input id="nj_p" type="tel" value="' + jkEsc(f.phone) + '" oninput="jkNjSet(\'phone\',this.value);jkNjFind(this.value)" autocomplete="off">' +
      '<div id="nj_found">' + jkNjFoundHTML() + '</div>' +
      '<label for="nj_a">Address or area (e.g. Colington Harbour)</label><input id="nj_a" value="' + jkEsc(f.address) + '" oninput="jkNjSet(\'address\',this.value);jkNjPrevSoon()" autocomplete="off">';
  }
  h += '</div>';
  // how much
  h += '<h2>How full</h2><div class="grid2">';
  (P.tiers || []).filter(function (t) { return t.k !== "xload"; }).forEach(function (t) {
    h += '<button class="btn ' + (f.tier === t.k ? "acc" : "ghost") + '" onclick="jkNjPick(\'tier\',\'' + t.k + '\')">' + jkEsc(t.name) + '</button>';
  });
  h += '</div><h2>Crew size</h2><div class="grid2">' +
    '<button class="btn ' + (f.crewN === 1 ? "acc" : "ghost") + '" onclick="jkNjPick(\'crewN\',1)">1 person</button>' +
    '<button class="btn ' + (f.crewN === 2 ? "acc" : "ghost") + '" onclick="jkNjPick(\'crewN\',2)">2 people</button></div>';
  var xt = (P.tiers || []).find(function (t) { return t.k === "xload"; });
  h += '<h2>Extras</h2><div class="card">';
  if (xt) h += jkNjStepHTML("xload", "Extra trailer load", xt.amt, f.xloads);
  (P.adders || []).forEach(function (a) { h += jkNjStepHTML(a.k, a.name, a.amt, f.adders[a.k] || 0); });
  h += '</div>';
  // keep for resale (Ray sells these and keeps 100%; never changes the customer's price or the split)
  h += '<h2>Keep for resale</h2><div class="card">';
  f.keep.forEach(function (k, i) {
    h += '<div class="row" style="margin-bottom:8px"><input class="grow" style="flex:3 1 0" placeholder="Item (e.g. piano)" value="' + jkEsc(k.name) + '" oninput="jkNjKeep(' + i + ',\'name\',this.value)" aria-label="Item to keep">' +
      '<input style="flex:1 1 0" type="number" inputmode="numeric" min="0" placeholder="$ est" value="' + jkEsc(k.est) + '" oninput="jkNjKeep(' + i + ',\'est\',this.value)" aria-label="Resale estimate">' +
      '<button class="btn ghost sm" onclick="jkNjKeepDel(' + i + ')" aria-label="Remove">✕</button></div>';
  });
  h += '<button class="btn ghost sm" onclick="jkNjKeepAdd()">＋ Add an item to keep</button><div class="muted small" style="margin-top:6px">The crew sees the item names with "don\'t dump", never the $.</div></div>';
  // when + who
  h += '<h2>When</h2><div class="grid2"><div><label for="nj_d">Day</label><input id="nj_d" type="date" value="' + jkEsc(f.date) + '" oninput="jkNjSet(\'date\',this.value)"></div>' +
    '<div><label for="nj_t">Time (optional)</label><input id="nj_t" type="time" value="' + jkEsc(f.time) + '" oninput="jkNjSet(\'time\',this.value)"></div></div>';
  h += '<label for="nj_x">Notes for the crew (optional)</label><textarea id="nj_x" maxlength="1000" placeholder="Where the pile is, gate code, heavy items" oninput="jkNjSet(\'notes\',this.value)">' + jkEsc(f.notes) + '</textarea>';
  if ((JK_OWNER.crew || []).length) {
    h += '<h2>Who\'s going</h2><div class="card">';
    JK_OWNER.crew.forEach(function (c) {
      var on = f.crewIds.indexOf(c.id) >= 0;
      h += '<div class="check"><span class="lbl">' + (on ? "✅ " : "⬜ ") + jkEsc(c.name) + '</span><button class="btn sm ' + (on ? "ghost" : "") + '" onclick="jkNjCrew(\'' + jkEsc(c.id) + '\')">' + (on ? "Remove" : "Add") + '</button></div>';
    });
    h += '</div>';
  }
  // total + save
  h += '<div class="card" style="margin-top:16px" id="nj_prev">' + jkNjPrevHTML() + '</div>';
  if (f.err) h += '<p class="err">' + jkEsc(f.err) + '</p>';
  h += '<button class="btn acc wide" ' + (f.saving ? "disabled" : "") + ' onclick="jkNjSave()">' + (f.saving ? "Saving…" : "Save job") + '</button>';
  return h;
}
function jkNjStepHTML(k, name, amt, n) {
  return '<div class="check"><span class="lbl">' + jkEsc(name) + ' <span class="muted small">' + jkMoney(amt) + ' each</span></span>' +
    '<button class="btn ghost sm" onclick="jkNjStep(\'' + k + '\',-1)" aria-label="One less">−</button><span class="amt" style="min-width:24px;text-align:center">' + n + '</span>' +
    '<button class="btn ghost sm" onclick="jkNjStep(\'' + k + '\',1)" aria-label="One more">+</button></div>';
}

function jkNjSet(k, v) { if (JK_NJ) { JK_NJ[k] = v; JK_NJ.err = ""; } }
function jkNjPick(k, v) { JK_NJ[k] = v; JK_NJ.err = ""; jkRender(); jkNjPrevNow(); }
function jkNjStep(k, d) {
  if (k === "xload") JK_NJ.xloads = Math.max(0, JK_NJ.xloads + d);
  else JK_NJ.adders[k] = Math.max(0, (JK_NJ.adders[k] || 0) + d);
  jkRender(); jkNjPrevNow();
}
function jkNjCrew(id) { var a = JK_NJ.crewIds, i = a.indexOf(id); if (i >= 0) a.splice(i, 1); else a.push(id); jkRender(); }

/* search before creating: matches on name, address or 3+ phone digits */
var JK_NJ_T = null;
function jkNjFind(q) {
  clearTimeout(JK_NJ_T); q = String(q || "").trim();
  if (q.length < 3) { JK_NJ.found = []; var el0 = document.getElementById("nj_found"); if (el0) el0.innerHTML = ""; return; }
  JK_NJ_T = setTimeout(function () {
    jkFetch("GET", "/api/app/junk/customers?q=" + encodeURIComponent(q)).then(function (j) {
      if (!JK_NJ || JK_NJ.cust) return;
      JK_NJ.found = (j.customers || []).slice(0, 4);
      var el = document.getElementById("nj_found"); if (el) el.innerHTML = jkNjFoundHTML();
    }, function () {});
  }, 350);
}
function jkNjFoundHTML() {
  if (!JK_NJ.found.length) return "";
  return '<div class="muted small" style="margin-top:8px">Already a customer?</div>' + JK_NJ.found.map(function (c, i) {
    return '<button class="btn ghost wide sm" style="margin-top:6px;justify-content:flex-start;text-align:left" onclick="jkNjUse(' + i + ')">' + jkEsc(c.name) + (c.phone ? " · " + jkEsc(c.phone) : "") + (c.address ? " · " + jkEsc(c.address) : "") + '</button>';
  }).join("");
}
function jkNjUse(i) {
  var c = JK_NJ.found[i]; if (!c) return;
  var p = (c.props || [])[0];
  JK_NJ.cust = { id: c.id, name: c.name, phone: c.phone || "", propertyId: p ? p.id : "" };
  JK_NJ.address = (p && p.address) || c.address || ""; JK_NJ.found = []; jkRender(); jkNjPrevNow();
}
function jkNjUnpick() { JK_NJ.cust = null; JK_NJ.address = ""; JK_NJ.prev = null; JK_NJ.prevSt = ""; jkRender(); }

/* the price, as j-Suite works it out (tiers, extras, far drive); nothing is saved by a preview */
var JK_NJ_PT = null, JK_NJ_PN = 0;
function jkNjCust() { var f = JK_NJ; return f.cust ? { id: f.cust.id, propertyId: f.cust.propertyId || undefined, address: f.address.trim() } : { address: f.address.trim() }; }
function jkNjKeepList() { return JK_NJ.keep.filter(function (k) { return String(k.name || "").trim(); }).map(function (k) { return { name: String(k.name).trim().slice(0, 80), est: Math.max(0, Math.round(+k.est || 0)) }; }); }
function jkNjKeep(i, k, v) { var it = JK_NJ.keep[i]; if (it) { it[k] = v; jkNjPrevSoon(); } }
function jkNjKeepAdd() { JK_NJ.keep.push({ name: "", est: "" }); jkRender(); }
function jkNjKeepDel(i) { JK_NJ.keep.splice(i, 1); jkRender(); jkNjPrevNow(); }
function jkNjSel() { var f = JK_NJ; return { tier: f.tier, crew: f.crewN, xloads: f.xloads, adders: f.adders }; }
function jkNjPrevSoon() { clearTimeout(JK_NJ_PT); JK_NJ_PT = setTimeout(jkNjPrevNow, 600); }
function jkNjPrevNow() {
  var f = JK_NJ; clearTimeout(JK_NJ_PT); if (!f || !f.tier) return;
  var n = ++JK_NJ_PN; f.prevSt = "busy"; jkNjPaint();
  jkFetch("POST", "/api/app/junk/preview", { kind: "junk", sel: jkNjSel(), customer: jkNjCust(), keep: jkNjKeepList() }).then(function (j) {
    if (JK_NJ !== f || n !== JK_NJ_PN) return;   // a newer preview is on its way
    f.prev = j; f.prevSt = "ok"; jkNjPaint();
  }, function (e) { if (JK_NJ !== f || n !== JK_NJ_PN) return; f.prev = null; f.prevSt = "err:" + e.message; jkNjPaint(); });
}
function jkNjPrevHTML() {
  var f = JK_NJ, v = f.prev, h = '<div class="muted">Price</div>';
  if (!f.tier) return h + '<div class="muted">Pick how full the trailer is.</div>';
  if (/^err:/.test(f.prevSt)) return h + '<p class="err">' + jkEsc(f.prevSt.slice(4)) + '</p>';
  if (!v) return h + '<div class="muted">Working it out…</div>';
  (v.lines || []).forEach(function (l) { h += '<div class="line"><span class="grow">' + jkEsc(l.name) + (l.qty > 1 ? " × " + l.qty : "") + '</span><span class="amt">' + jkMoney(l.price * (l.qty || 1)) + '</span></div>'; });
  var d = v.drive;
  if (!f.cust && !f.address.trim()) h += '<div class="muted small">Add the address to count the drive.</div>';
  else if (d && d.counted === false) h += '<div class="muted small">' + jkEsc(d.note || "Drive not counted.") + '</div>';
  else if (d && d.counted) h += '<div class="muted small">Drive: ' + jkEsc(d.miles) + ' mi each way, ' + jkEsc(d.min) + ' min round trip</div>';
  return h + '<div class="big"' + (f.prevSt === "busy" ? ' style="opacity:.5"' : "") + '>' + jkMoney(v.total) + '</div><div class="muted small">Includes pickup, hauling, disposal and dump fees.</div>' +
    (v.keepTotal > 0 ? '<div class="chip ok" style="margin-top:8px">+' + jkMoney(v.keepTotal) + ' if it sells (yours, not in the price)</div>' : "");
}
function jkNjPaint() { var el = document.getElementById("nj_prev"); if (el) el.innerHTML = jkNjPrevHTML(); }

function jkNjSave() {
  var f = JK_NJ; if (!f || f.saving) return;
  if (!f.cust && !f.name.trim()) f.err = "Add the customer's name.";
  else if (!f.address.trim() && !(f.cust && f.cust.propertyId)) f.err = "Add the address.";
  else if (!f.tier) f.err = "Pick how full the trailer is.";
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) f.err = "Pick a day.";
  else if (f.prevSt === "busy") f.err = "Still working out the price. Try again in a second.";
  else f.err = "";
  if (f.err) return jkRender();
  if (!confirm("Save " + (f.cust ? f.cust.name : f.name.trim()) + (f.prev ? " at " + jkMoney(f.prev.total) : "") + " on " + f.date + (f.time ? " " + f.time : "") + "?")) return;
  f.saving = true; jkRender();
  var cu = f.cust ? { id: f.cust.id, propertyId: f.cust.propertyId || undefined, address: f.address.trim(), newId: f.cid, newPropId: f.pid }
    : { name: f.name.trim(), phone: f.phone.trim(), address: f.address.trim(), newId: f.cid, newPropId: f.pid };
  var sel = { tier: f.tier, crew: f.crewN, xloads: f.xloads, adders: f.adders };
  // the ids and op tokens are made once per form, so "Try again" after a dropped signal replays instead of doubling
  jkFetch("POST", "/api/app/junk/quote", { id: f.qid, op: f.opQ, kind: "junk", sel: sel, customer: cu, keep: jkNjKeepList() })
    .then(function (j) { f.qv = j.quote; return jkFetch("POST", "/api/app/junk/book", { quoteId: j.quote.id, jobId: f.jid, date: f.date, time: f.time || undefined, crew: f.crewIds, notes: f.notes.trim() || undefined, op: f.opB }); })
    .then(function (j) {
      var who = (f.cust ? f.cust.name : f.name.trim()), q = j.quote || {};
      JK_SAVED = { who: who, total: q.total, url: q.invoiceUrl || (f.qv && f.qv.invoiceUrl) || "" };
      JK_NJ = null; jkGo("list"); JK.msg = "Saved: " + who + ", " + jkMoney(q.total != null ? q.total : 0) + " on " + f.date + ".";
      return jkRefresh().then(function () { JK.msg = "Saved: " + who + ", " + jkMoney(q.total != null ? q.total : 0) + " on " + f.date + "."; jkRender(); });
    }, function (e) { f.saving = false; f.err = e.message + " Nothing was doubled: tap Save again."; jkRender(); });
}

/* after a save: the OBX Junk Co. invoice page (never a raw Stripe link) — the one link Ray texts the customer */
function jkSavedHTML() {
  var s = JK_SAVED; if (!s) return "";
  var h = '<div class="card" style="margin-top:12px"><div style="font-weight:700">Invoice for ' + jkEsc(s.who) + (s.total != null ? " · " + jkMoney(s.total) : "") + '</div>';
  if (!s.url) return h + '<div class="muted small">No invoice link came back. Open the quote in j-Suite.</div></div>';
  return h + '<div class="muted small" style="word-break:break-all;margin:6px 0">' + jkEsc(s.url) + '</div><div class="row">' +
    '<button class="btn acc grow" onclick="jkSavedShare()">Send link</button><button class="btn ghost grow" onclick="jkSavedCopy()">Copy</button><button class="btn ghost sm" onclick="JK_SAVED=null;jkRender()" aria-label="Close">✕</button></div></div>';
}
function jkSavedCopy() {
  var u = JK_SAVED && JK_SAVED.url; if (!u) return;
  (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(function () { JK.msg = "Sent: link copied."; jkRender(); }, function () { prompt("Copy the invoice link:", u); });
}
function jkSavedShare() {
  var s = JK_SAVED; if (!s || !s.url) return;
  if (navigator.share) navigator.share({ title: "OBX Junk Co. invoice", url: s.url }).catch(function () {});
  else jkSavedCopy();
}
