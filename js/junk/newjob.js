/* OBX Junk Co. — "+ New job" for Ray (owners/admins only, Ray 2026-12-07). Signed in on a phone browser with his own
   login, never on the truck tablet. Reuses the /obx app's API (apps-api.js), which already refuses crew and tablet logins:
   GET /api/app/obx/today (junk prices + crew roster), GET /api/app/obx/customers?q=, POST /api/app/obx/quote, POST /api/app/obx/book.
   Price comes only from the js/21 tiers (no free-form price), so it can't drift from the quote tool. */
var JK_NJ = null;          // the form being filled in
var JK_OWNER = null;       // null = not checked yet · {P, crew} = owner · false = not an owner (no button)

function jkNjId(pre) { var s = ""; for (var i = 0; i < 16; i++) s += "abcdefghijklmnopqrstuvwxyz0123456789".charAt(Math.floor(Math.random() * 36)); return pre + s; }
function jkNjOp() { try { if (crypto.randomUUID) return crypto.randomUUID(); } catch (e) {} return jkNjId("op_"); }
function jkNjDay() { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }

/* once per sign-in: may this login add jobs? Only in a browser with a user login (the tablet uses a device token). */
function jkOwnerCheck() {
  if (JK_OWNER !== null || !JK.tok || (typeof JKN !== "undefined" && JKN.on)) return;
  JK_OWNER = false;
  jkFetch("GET", "/api/app/obx/today").then(function (j) {
    if (j && j.junk && j.junk.tiers) { JK_OWNER = { P: j.junk, crew: j.crew || [], home: j.homeBase || null }; if (JK.view === "list") jkRender(); }
  }, function () { JK_OWNER = false; });
}
function jkNewBtnHTML() { return JK_OWNER ? '<button class="btn acc wide" style="margin-top:12px" onclick="jkNewOpen()">＋ New job</button>' : ""; }

function jkNewOpen() {
  JK_NJ = { cust: null, name: "", phone: "", address: "", tier: "", crewN: 2, xloads: 0, adders: {}, date: jkNjDay(), time: "", crewIds: [], notes: "",
    qid: jkNjId("q_"), jid: jkNjId("job_"), cid: jkNjId("cust_"), pid: jkNjId("prop_"), opQ: jkNjOp(), opB: jkNjOp(), saving: false, err: "", found: [], drive: null, driveFor: "", driveSt: "" };
  jkGo("new");
}

/* mirrors RC.junkCalc (js/apps/record-core.js): tier (¼ + 1 person = the solo minimum) + extra loads + special items */
function jkNjTotal() {
  var P = JK_OWNER && JK_OWNER.P, f = JK_NJ, sum = 0; if (!P) return 0;
  var t = (P.tiers || []).find(function (x) { return x.k === f.tier && x.k !== "xload"; });
  if (t) sum += t.k === "t25" && f.crewN === 1 && P.min1 ? P.min1 : t.amt;
  var xt = (P.tiers || []).find(function (x) { return x.k === "xload"; }); if (xt && f.xloads) sum += xt.amt * f.xloads;
  (P.adders || []).forEach(function (a) { sum += a.amt * (f.adders[a.k] || 0); });
  if (sum > 0 && f.drive && typeof jkDriveCharge === "function") sum += jkDriveCharge(P.drive, f.drive, f.crewN);
  return Math.round(sum * 100) / 100;
}
function jkNjTierAmt(t) { var P = JK_OWNER.P; return t.k === "t25" && JK_NJ.crewN === 1 && P.min1 ? P.min1 : t.amt; }

function jkNewHTML() {
  if (!JK_NJ || !JK_OWNER) return '<button class="btn ghost sm" onclick="jkGo(\'list\')">← All jobs</button><p class="muted pad">Only Ray can add jobs.</p>';
  var f = JK_NJ, P = JK_OWNER.P, h = '<button class="btn ghost sm" onclick="jkGo(\'list\')">← All jobs</button><h1>New job</h1>';
  // customer
  h += '<h2>Customer</h2><div class="card">';
  if (f.cust) h += '<div class="row"><div class="grow"><div style="font-weight:700">' + jkEsc(f.cust.name) + '</div><div class="muted">' + jkEsc(f.cust.phone) + (f.address ? " · " + jkEsc(f.address) : "") + '</div></div><button class="btn ghost sm" onclick="jkNjUnpick()">Change</button></div>';
  else {
    h += '<label for="nj_n">Name</label><input id="nj_n" value="' + jkEsc(f.name) + '" oninput="jkNjSet(\'name\',this.value);jkNjFind(this.value)" autocomplete="off">' +
      '<label for="nj_p">Phone</label><input id="nj_p" type="tel" value="' + jkEsc(f.phone) + '" oninput="jkNjSet(\'phone\',this.value);jkNjFind(this.value)" autocomplete="off">' +
      '<div id="nj_found">' + jkNjFoundHTML() + '</div>' +
      '<label for="nj_a">Address</label><input id="nj_a" value="' + jkEsc(f.address) + '" oninput="jkNjSet(\'address\',this.value);jkNjDriveSoon()" autocomplete="off">';
  }
  h += '</div>';
  // how much
  h += '<h2>How full</h2><div class="grid2">';
  (P.tiers || []).filter(function (t) { return t.k !== "xload"; }).forEach(function (t) {
    h += '<button class="btn ' + (f.tier === t.k ? "acc" : "ghost") + '" onclick="jkNjPick(\'tier\',\'' + t.k + '\')">' + jkEsc(t.name) + ' · ' + jkMoney(jkNjTierAmt(t)) + '</button>';
  });
  h += '</div><h2>Crew size</h2><div class="grid2">' +
    '<button class="btn ' + (f.crewN === 1 ? "acc" : "ghost") + '" onclick="jkNjPick(\'crewN\',1)">1 person</button>' +
    '<button class="btn ' + (f.crewN === 2 ? "acc" : "ghost") + '" onclick="jkNjPick(\'crewN\',2)">2 people</button></div>';
  var xt = (P.tiers || []).find(function (t) { return t.k === "xload"; });
  h += '<h2>Extras</h2><div class="card">';
  if (xt) h += jkNjStepHTML("xload", "Extra trailer load", xt.amt, f.xloads);
  (P.adders || []).forEach(function (a) { h += jkNjStepHTML(a.k, a.name, a.amt, f.adders[a.k] || 0); });
  h += '<div class="check" id="nj_drive">' + jkNjDriveHTML() + '</div></div>';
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
  var tot = jkNjTotal();
  h += '<div class="card" style="margin-top:16px"><div class="muted">Price</div><div class="big" id="nj_tot">' + jkMoney(tot) + '</div><div class="muted small">Includes pickup, hauling, disposal and dump fees.</div></div>';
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
function jkNjPick(k, v) { JK_NJ[k] = v; JK_NJ.err = ""; jkRender(); }
function jkNjStep(k, d) {
  if (k === "xload") JK_NJ.xloads = Math.max(0, JK_NJ.xloads + d);
  else JK_NJ.adders[k] = Math.max(0, (JK_NJ.adders[k] || 0) + d);
  jkRender();
}
function jkNjCrew(id) { var a = JK_NJ.crewIds, i = a.indexOf(id); if (i >= 0) a.splice(i, 1); else a.push(id); jkRender(); }

/* search before creating: matches on name, address or 3+ phone digits */
var JK_NJ_T = null;
function jkNjFind(q) {
  clearTimeout(JK_NJ_T); q = String(q || "").trim();
  if (q.length < 3) { JK_NJ.found = []; var el0 = document.getElementById("nj_found"); if (el0) el0.innerHTML = ""; return; }
  JK_NJ_T = setTimeout(function () {
    jkFetch("GET", "/api/app/obx/customers?q=" + encodeURIComponent(q)).then(function (j) {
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
  JK_NJ.address = (p && p.address) || c.address || ""; JK_NJ.found = []; jkRender(); jkNjDriveNow();
}
function jkNjUnpick() { JK_NJ.cust = null; JK_NJ.address = ""; JK_NJ.drive = null; JK_NJ.driveSt = ""; jkRender(); }

/* the far drive: looked up from the address, shown as its own line, sent as sel.drive (server bills past 30 mi / 45 min RT) */
var JK_NJ_DT = null;
function jkNjDriveSoon() { clearTimeout(JK_NJ_DT); if (JK_NJ) { JK_NJ.drive = null; JK_NJ.driveSt = ""; jkNjPaint(); } JK_NJ_DT = setTimeout(jkNjDriveNow, 1200); }
function jkNjDriveNow() {
  var f = JK_NJ; if (!f || typeof jkDriveFor !== "function") return;
  var addr = f.address.trim(); if (addr.length < 6) return;
  if (!JK_OWNER.home) { f.driveSt = "nohome"; return jkNjPaint(); }
  f.driveSt = "busy"; f.driveFor = addr; jkNjPaint();
  jkDriveFor(addr, JK_OWNER.home).then(function (d) {
    if (JK_NJ !== f || f.driveFor !== f.address.trim()) return;   // the address changed meanwhile
    f.drive = d ? { rt: d.rt, min: d.min } : null; f.driveMap = d ? Math.round(d.min / 2) : 0; f.driveSt = d ? "ok" : "none"; jkNjPaint();
  });
}
function jkNjDriveHTML() {
  var f = JK_NJ, P = JK_OWNER.P, st = f.driveSt;
  if (st === "busy") return '<span class="lbl muted">Checking the drive…</span>';
  if (st === "none") return '<span class="lbl muted">Drive not counted (address not found)</span>';
  if (st === "nohome") return '<span class="lbl muted">Drive not counted (no home base set in j-Suite)</span>';
  if (st !== "ok" || !f.drive) return '<span class="lbl muted">Drive: add the address</span>';
  var each = Math.round(f.drive.min / 2), amt = jkDriveCharge(P.drive, f.drive, f.crewN);
  // the map guesses free-flow time; Ray knows the real drive (deep Colington Harbour is ~40 min, the map says 26), so he can nudge it
  return '<span class="lbl">' + (amt > 0 ? "Drive (far)" : "Drive included") + ' <span class="muted small">' + each + ' min each way' + (f.driveMap && each !== f.driveMap ? " (map said " + f.driveMap + ")" : "") + '</span></span>' +
    '<button class="btn ghost sm" onclick="jkNjDriveStep(-5)" aria-label="5 minutes less">−5</button><button class="btn ghost sm" onclick="jkNjDriveStep(5)" aria-label="5 minutes more">+5</button>' +
    '<span class="amt" style="min-width:56px;text-align:right">' + (amt > 0 ? jkMoney(amt) : "$0") + '</span>';
}
function jkNjDriveStep(d) { var f = JK_NJ; if (!f || !f.drive) return; f.drive = { rt: f.drive.rt, min: Math.max(2, f.drive.min + d * 2) }; jkNjPaint(); }
function jkNjPaint() {
  var a = document.getElementById("nj_drive"), b = document.getElementById("nj_tot");
  if (a) a.innerHTML = jkNjDriveHTML(); if (b) b.textContent = jkMoney(jkNjTotal());
}

function jkNjSave() {
  var f = JK_NJ; if (!f || f.saving) return;
  if (!f.cust && !f.name.trim()) f.err = "Add the customer's name.";
  else if (!f.cust && !f.phone.trim()) f.err = "Add a phone number.";
  else if (!f.address.trim() && !(f.cust && f.cust.propertyId)) f.err = "Add the address.";
  else if (!f.tier) f.err = "Pick how full the trailer is.";
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) f.err = "Pick a day.";
  else if (f.driveSt === "busy") f.err = "Still checking the drive. Try again in a second.";
  else f.err = "";
  if (f.err) return jkRender();
  if (!confirm("Save " + (f.cust ? f.cust.name : f.name.trim()) + " at " + jkMoney(jkNjTotal()) + " on " + f.date + (f.time ? " " + f.time : "") + "?")) return;
  f.saving = true; jkRender();
  var cu = f.cust ? { id: f.cust.id, propertyId: f.cust.propertyId || undefined, address: f.address.trim(), newId: f.cid, newPropId: f.pid }
    : { name: f.name.trim(), phone: f.phone.trim(), address: f.address.trim(), newId: f.cid, newPropId: f.pid };
  var sel = { tier: f.tier, crew: f.crewN, xloads: f.xloads, adders: f.adders };
  if (f.drive && f.driveFor === f.address.trim()) sel.drive = { rt: f.drive.rt, min: f.drive.min };
  // the ids and op tokens are made once per form, so "Try again" after a dropped signal replays instead of doubling
  jkFetch("POST", "/api/app/obx/quote", { id: f.qid, op: f.opQ, kind: "junk", sel: sel, customer: cu })
    .then(function (j) { return jkFetch("POST", "/api/app/obx/book", { quoteId: j.quote.id, jobId: f.jid, date: f.date, time: f.time || undefined, crew: f.crewIds, notes: f.notes.trim() || undefined, op: f.opB }); })
    .then(function (j) {
      var who = (f.cust ? f.cust.name : f.name.trim()), q = j.quote || {};
      JK_NJ = null; jkGo("list"); JK.msg = "Saved: " + who + ", " + jkMoney(q.total != null ? q.total : 0) + " on " + f.date + ".";
      return jkRefresh().then(function () { JK.msg = "Saved: " + who + ", " + jkMoney(q.total != null ? q.total : 0) + " on " + f.date + "."; jkRender(); });
    }, function (e) { f.saving = false; f.err = e.message + " Nothing was doubled: tap Save again."; jkRender(); });
}
