/* OBX Junk Co. crew app — one job: get there, photos, price, payment, done. Every tap is logged server-side. */
function jkJob() { return (JK.data && JK.data.jobs || []).find(function (j) { return j.id === JK.jobId; }) || null; }
function jkLines(j) { return JK.draft || (j.state.lines ? j.state.lines : j.quoteLines).map(function (x) { return Object.assign({}, x); }); }
function jkSum(lines) { return Math.round(lines.reduce(function (s, x) { return s + (+x.amt || 0) * Math.max(1, +x.qty || 1); }, 0) * 100) / 100; }
function jkTotal(j) { return j.state.total != null ? j.state.total : (j.quoteTotal != null ? j.quoteTotal : jkSum(j.quoteLines)); }

function jkJobHTML(j) {
  var st = j.state, s = st.status || {}, h = "";
  h += '<button class="btn ghost sm" onclick="jkGo(\'list\')">← All jobs</button>';
  h += '<h1>' + jkEsc(j.customer || j.title) + '</h1><div class="muted">' + jkEsc(j.title) + (j.time ? " · " + jkEsc(j.time) : "") + '</div>';
  h += '<div class="logged" style="margin-top:10px">Everything you tap here is saved with your name and the time. It covers you if a customer says otherwise.<br>' + jkLocNote() + '</div>';
  // get there
  h += '<h2>Get there</h2><div class="card"><div style="font-weight:700">' + jkEsc(j.address || "No address on the job") + '</div><div class="row" style="margin-top:10px">';
  if (j.address) h += '<a class="btn acc grow" href="https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(j.address) + '" target="_blank" rel="noopener">🧭 Navigate</a>';
  if (j.phone) h += '<a class="btn grow" href="tel:' + jkEsc(j.phone.replace(/[^\d+]/g, "")) + '">📞 Call ' + jkEsc(j.phone) + '</a>';
  h += '</div></div>';
  // status
  h += '<h2>Status</h2><div class="grid2">';
  [["arrived", "🚚 Arrived"], ["started", "🔨 Started"]].forEach(function (b) {
    h += s[b[0]] ? '<button class="btn done" disabled>' + b[1] + ' ' + jkTime(s[b[0]].ts) + '</button>' : '<button class="btn" onclick="jkDo({act:\'' + b[0] + '\'})">' + b[1] + '</button>';
  });
  h += '</div>';
  if (j.notes) h += '<h2>Notes from Ray</h2><div class="card notes">' + jkEsc(j.notes) + '</div>';
  if (j.keep && j.keep.length) h += '<h2>Keep: resale, don\'t dump</h2><div class="card">' + j.keep.map(function (k) { return '<span class="chip warn" style="margin:0 6px 6px 0">♻️ Keep: ' + jkEsc(k.name) + '</span>'; }).join("") + '<div class="muted small">Bring these back to the warehouse. Don\'t dump them.</div></div>';
  // photos
  h += '<h2>Photos</h2><div class="card">';
  (JK.data.checklist || []).forEach(function (c) {
    var got = (st.photos || {})[c.k] || [];
    h += '<div class="check"><span class="lbl">' + (got.length ? "✅ " : "⬜ ") + jkEsc(c.label) + '</span>' + (got.length ? '<img class="thumb" src="/uploads/' + jkEsc(got[got.length - 1]) + '" alt="">' : "") + '<button class="btn sm ' + (got.length ? "ghost" : "") + '" onclick="jkPhoto(\'' + c.k + '\')">📷' + (got.length ? " Another" : "") + '</button></div>';
  });
  h += '</div>';
  h += jkPriceHTML(j) + jkPayHTML(j);
  if (typeof jkMyPayHTML === "function") h += jkMyPayHTML(j) + jkPayoutsHTML(j);
  // done
  h += '<h2>Finish</h2>' + (s.done ? '<button class="btn done wide" disabled>✅ Done ' + jkTime(s.done.ts) + '</button>' : '<button class="btn acc wide" onclick="jkDone()">✅ Job done</button>');
  h += typeof jkSendHTML === "function" ? jkSendHTML(j) : "";
  return h;
}

function jkPriceHTML(j) {
  var lines = jkLines(j), total = jkSum(lines), P = JK.data.pricing, h = '<h2>Price</h2><div class="card">';
  if (!lines.length) h += '<div class="muted">No items yet. Pick how full the trailer is, then add any special items.</div>';
  lines.forEach(function (x, i) {
    h += '<div class="line"><span class="grow">' + jkEsc(x.name) + (x.qty > 1 ? " × " + x.qty : "") + '</span><span class="amt">' + jkMoney(x.amt * Math.max(1, x.qty || 1)) + '</span>' +
      '<button class="btn sm ghost" onclick="jkQty(' + i + ',1)" aria-label="one more">+</button><button class="btn sm ghost" onclick="jkQty(' + i + ',-1)" aria-label="one less or remove">−</button></div>';
  });
  h += '<div class="line"><span class="grow" style="font-weight:700">Total</span><span class="big">' + jkMoney(total) + '</span></div>';
  if (P && total > 0 && total < P.min) h += '<div class="chip warn">Two-person minimum is ' + jkMoney(P.min) + '</div>';
  if (P) {
    h += '<label>How full is the trailer?</label><div class="grid2">' + P.tiers.map(function (t) { return '<button class="btn ghost" onclick="jkAdd(\'' + t.k + '\')">' + jkEsc(t.name) + ' · ' + jkMoney(t.amt) + '</button>'; }).join("") + '</div>';
    h += '<label>Special items (each)</label><div class="grid2">' + P.adders.map(function (t) { return '<button class="btn ghost sm" onclick="jkAdd(\'' + t.k + '\')">' + jkEsc(t.name) + ' +' + jkMoney(t.amt) + '</button>'; }).join("") + '</div>';
  }
  h += '<div class="row" style="margin-top:10px"><button class="btn ghost grow" onclick="jkOther()">+ Other item</button>' + (JK.draft ? '<button class="btn acc grow" onclick="jkSavePrice()">Save price</button><button class="btn ghost" onclick="JK.draft=null;jkRender()">Undo</button>' : "") + '</div>';
  h += '<div class="muted small" style="margin-top:8px">Tell the customer the price before you load. ' + jkFullNote(P) + '</div></div>';
  return h;
}

function jkFullNote(P) { var t = P && P.tiers.filter(function (x) { return x.k === "t100"; })[0]; return t ? "A full trailer is " + jkMoney(t.amt) + "." : ""; }
/* paid less than the saved price: ask first (Ray sees it in the log either way) */
function jkUnderOK(amt) { var j = jkJob(), due = j ? jkTotal(j) : 0; return !(amt < due) || confirm("That's " + jkMoney(due - amt) + " less than the price (" + jkMoney(due) + "). Ray will see it. Go ahead?"); }

/* Ray: no tips on card. A tip is cash only, and only when the customer offers it. */
function jkCardTipBlocked(tip) { if (!(tip > 0)) return false; JK.msg = "No tips on card. Tips are cash only: clear the tip box."; jkRender(); return true; }

function jkPayHTML(j) {
  var pay = j.state.pay, total = jkTotal(j), h = '<h2>Payment · card or cash</h2><div class="card">';
  var pd = typeof jkPaidOf === "function" ? jkPaidOf(j) : null;
  if (!pay && pd && pd.paid) return '<h2>Payment</h2>' + jkPaidHTML(j);   // paid off site (the invoice link or j-Suite)
  if (pay) return h + '<div class="big">' + jkMoney(pay.amount) + '</div><div class="chip ok">Paid by ' + jkEsc(pay.method) + ' · ' + jkTime(pay.ts) + (pay.tip ? " · tip " + jkMoney(pay.tip) + " (yours)" : "") + '</div></div>';
  h += '<div class="muted">Amount due</div><div class="big">' + jkMoney(total) + '</div>';
  if (JK.draft) h += '<div class="chip warn">Save the price first</div>';
  if (typeof JKN !== "undefined" && JKN.on) h += '<button class="btn acc wide" style="margin-top:10px" onclick="jknChargeCard(jkJob())">💳 Charge card in Square</button>';   // the app fills in the amount and records it when Square says paid
  else h += '<a class="btn acc wide" style="margin-top:10px" href="intent://#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=com.squareup;end">💳 Open Square</a>';
  h += '<div class="muted small" style="margin-top:6px">Charge ' + jkMoney(total) + ' in Square, then record it here. No checks.</div>';
  h += '<label for="jk_amt">Amount paid</label><input id="jk_amt" type="number" inputmode="decimal" step="0.01" value="' + total + '">';
  h += '<label for="jk_tip">Cash tip, only if the customer offers (you keep all of it)</label><input id="jk_tip" type="number" inputmode="decimal" step="0.01" placeholder="0">';
  h += '<div class="grid2" style="margin-top:10px"><button class="btn" onclick="jkPay(\'card\')">Record card</button><button class="btn" onclick="jkPay(\'cash\')">Record cash 📷</button></div>';
  h += '<div class="muted small" style="margin-top:6px">Cash: you\'ll take a photo of the cash next to this screen before it saves.</div></div>';
  return h;
}

/* ---- actions ---- */
function jkDo(body) {
  if (JK.busy) return; JK.busy = true; JK.msg = "";
  body.jobId = body.jobId || JK.jobId;
  return jkAct(body).then(function () { JK.busy = false; jkRender(); }, function (e) { JK.busy = false; JK.msg = e.message; jkRender(); throw e; });
}
function jkPhoto(key) { jkPickPhoto().then(function (id) { return jkDo({ act: "photo", key: key, photoId: id }); }).catch(function (e) { if (e.message !== "No photo") { JK.msg = e.message; jkRender(); } }); }
function jkAdd(k) {
  var j = jkJob(), P = JK.data.pricing, all = P.tiers.concat(P.adders), t = all.filter(function (x) { return x.k === k; })[0]; if (!t) return;
  var lines = jkLines(j), isTier = P.tiers.some(function (x) { return x.k === k; }) && k !== "xload";
  if (isTier) lines = lines.filter(function (x) { return !/^t\d+$/.test(x.k); });   // one trailer-fill line at a time
  var same = lines.filter(function (x) { return x.k === k; })[0];
  if (same && !isTier) same.qty = (same.qty || 1) + 1; else lines.push({ k: k, name: t.name, amt: t.amt, qty: 1 });
  JK.draft = lines; jkRender();
}
function jkQty(i, d) { var lines = jkLines(jkJob()); var x = lines[i]; if (!x) return; x.qty = (x.qty || 1) + d; if (x.qty < 1) lines.splice(i, 1); JK.draft = lines; jkRender(); }
function jkOther() {
  var name = prompt("What is it?"); if (!name) return; var amt = parseFloat(prompt("Price for it ($)") || ""); if (!(amt >= 0)) return;
  var lines = jkLines(jkJob()); lines.push({ k: "other", name: name.slice(0, 80), amt: Math.round(amt * 100) / 100, qty: 1 }); JK.draft = lines; jkRender();
}
function jkSavePrice() { var lines = JK.draft; jkDo({ act: "items", lines: lines }).then(function () { JK.draft = null; jkRender(); }).catch(function () {}); }
function jkPay(method) {
  if (JK.draft) { JK.msg = "Save the price first."; return jkRender(); }
  var amt = parseFloat((document.getElementById("jk_amt") || {}).value), tip = parseFloat((document.getElementById("jk_tip") || {}).value) || 0;
  if (!(amt > 0)) { JK.msg = "Enter the amount paid."; return jkRender(); }
  if (method === "card" && jkCardTipBlocked(tip)) return;
  if (!jkUnderOK(amt)) return;
  if (!confirm("Record " + jkMoney(amt) + " paid by " + method + (tip ? " plus a " + jkMoney(tip) + " tip" : "") + "?")) return;
  if (method === "card") return jkDo({ act: "pay", method: "card", amount: amt, tip: 0 }).catch(function () {});
  jkPickPhoto().then(function (id) { return jkDo({ act: "photo", key: "cash", photoId: id }).then(function () { return jkDo({ act: "pay", method: "cash", amount: amt, tip: tip, cashPhotoId: id }); }); }).catch(function (e) { if (e.message !== "No photo") { JK.msg = e.message; jkRender(); } });
}
function jkDone() {
  var j = jkJob(); if (!j) return;
  if (!j.state.pay && !confirm("No payment recorded yet. Mark done anyway?")) return;
  jkDo({ act: "done" }).catch(function () {});
}
