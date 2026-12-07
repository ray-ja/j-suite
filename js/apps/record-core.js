/* js/apps/record-core.js — the pure record builders the spin-off apps share with the server (2026-12-03).
   Isomorphic plain script (browser global RC, or require() in Node). No I/O, never mutates its inputs:
   every function takes the org's data (a "slab") and returns NEW records to merge with per-record LWW.

   Each builder mirrors one main-app save path so a record made here is the record j-Suite would make:
     resolveCustomer → js/23 wizResolveCust · buildQuote → js/23 wizPersist · acceptToJob → js/09 acceptQuoteToJob
     addPayment → js/50 savePayment + recReconcilePaid · quoteIncome → js/40 syncQuoteIncome
     addNote → js/07 addNote · setNext → js/06 saveCustomer's c.next (the lead's next follow-up date)
   apps-api-tests.js runs the main-app functions side by side with these and fails on any drift.
   junkCalc prices a junk quote from js/21's numbers, which the server reads from js/21 and hands over. */
(function (root) {
  "use strict";
  var LOCK_TTL = 120000;   // js/35: a lock older than this (no heartbeat) is free

  function r2(n) { return Math.round((+n || 0) * 100) / 100; }
  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function live(arr) { return (arr || []).filter(function (x) { return x && !x.deleted; }); }
  function nyDay(ms) { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms)); }
  function stamp(r, ctx) { r.updatedAt = ctx.now; if (ctx.userId) { r.editedBy = ctx.userId; r.editedAt = ctx.now; } return r; }

  function nextQuoteNum(slab) { return ((slab && slab.quotes) || []).reduce(function (m, q) { return Math.max(m, +(q && q.num) || 0); }, 0) + 1; }
  function nextJobPONum(slab) { return Math.max(1000, ((slab && slab.jobs) || []).reduce(function (m, j) { return Math.max(m, (j && +j.poNum) || 0); }, 0)) + 1; }

  /* js/35: who (other than me) holds a live soft lock on this record, or null */
  function lockedBy(slab, entity, id, meId, nowMs) {
    var lk = ((slab && slab.locks) || []).find(function (l) { return l && l.id === "lk_" + entity + "_" + id; });
    if (!lk || lk.deleted || (nowMs - (+lk.ts || 0)) >= LOCK_TTL || lk.userId === meId) return null;
    return lk.name || "Someone";
  }

  /* js/23 wizResolveCust. c = {id, name, phone, address, propertyId, newId, newPropId, soldBy}. A customer locked
     in j-Suite is linked but not edited. Returns {cust, prop, out:{customers, properties}} */
  function resolveCustomer(slab, c, ctx) {
    var out = { customers: [], properties: [] }; c = c || {};
    var custs = (slab && slab.customers) || [], props = (slab && slab.properties) || [];
    var name = String(c.name || "").trim(), addr = String(c.address || "").trim();
    var cust = c.id ? custs.find(function (x) { return x && x.id === c.id; }) : null;
    if (!cust && name) cust = custs.find(function (x) { return x && !x.deleted && String(x.name || "").toLowerCase() === name.toLowerCase(); });
    if (!cust) {
      if (!name) return { cust: null, prop: null, out: out };
      cust = stamp({ id: c.newId, name: name, company: "", phone: c.phone || "", email: "", town: "", type: "Residential", status: "Quoted", source: "", soldBy: c.soldBy || "", manager: c.soldBy || "", notes: [], next: "" }, ctx);
      out.customers.push(cust);
    } else if (!lockedBy(slab, "customer", cust.id, ctx.userId, ctx.now)) {
      var cu = clone(cust), was = JSON.stringify(cu);
      cu.phone = cu.phone || c.phone || "";
      if (cu.status === "Lead") cu.status = "Quoted";
      if (JSON.stringify(cu) !== was) { out.customers.push(stamp(cu, ctx)); cust = cu; }
    }
    var prop = c.propertyId ? props.find(function (x) { return x && x.id === c.propertyId; }) : null;
    if (!prop && addr) prop = live(props).find(function (x) { return String(x.address || "").toLowerCase() === addr.toLowerCase() && (x.customerIds || []).indexOf(cust.id) >= 0; });
    if (!prop && addr) { prop = { id: c.newPropId, label: "Main", address: addr, accessNotes: "", lat: null, lng: null, customerIds: [cust.id], updatedAt: ctx.now }; out.properties.push(prop); }
    else if (prop && (prop.customerIds || []).indexOf(cust.id) < 0) { prop = clone(prop); prop.customerIds = (prop.customerIds || []).concat([cust.id]); out.properties.push(stamp(prop, ctx)); }
    return { cust: cust, prop: prop, out: out };
  }

  function itemsCost(items) { var c = 0; (items || []).forEach(function (it) { c += (+it.cost || 0) * (it.qty || 1); }); return c; }
  function mileageCost(miles, rate) { return Math.round((Math.max(0, +miles || 0) * rate) * 100) / 100; }
  function cleanItem(it) {
    return { serviceId: it.serviceId || "", name: String(it.name || "").slice(0, 200), unit: it.unit || "quote", price: +it.price || 0, qty: it.qty || 1, cost: +it.cost || 0,
      notes: (it.notes && it.notes.length ? it.notes : undefined), breakdown: it.breakdown, bandKey: it.bandKey || undefined };
  }

  /* js/23 wizPersist for a fresh (or still-uncommitted) quote. input = {id, items, miles, crewN, kind}; r = resolveCustomer() */
  function buildQuote(slab, base, input, r, ctx) {
    base = clone(base) || {};
    var items = (input.items || []).map(cleanItem), sub = 0;
    items.forEach(function (it) { sub += (it.price || 0) * (it.qty || 1); });
    var c = input.customer || {}, cust = r.cust, prop = r.prop, miles = +input.miles || 0;
    var q = Object.assign(base, {
      id: input.id || base.id, customerId: cust ? cust.id : (base.customerId || null), cust: c.name || (cust ? cust.name : (base.cust || "")),
      propertyId: prop ? prop.id : (base.propertyId || null), address: (prop && prop.address) || c.address || base.address || "", date: base.date || ctx.today,
      items: items, recurring: false, subtotal: sub, discount: 0, manualDisc: 0, miles: miles, estDays: 1, disposalTrip: false, total: Math.max(0, sub),
      cost: itemsCost(items) + mileageCost(miles, ctx.mileRate), paymentLink: base.paymentLink || "", invoiced: false, paid: false, finalPrice: 0,
      adjNote: base.adjNote || "", taxable: false, hours: 0, crewN: Math.max(1, +input.crewN || 1), haul: base.haul || "pickup"
    });
    if (input.kind === "junk") q.kind = "junk";   // js/21: branded OBX Junk Co. on the customer page
    stamp(q, ctx);
    if (!q.num) q.num = nextQuoteNum(slab);
    return q;
  }

  function quoteJobTitle(q) { var it = (q.items || []).filter(function (x) { return x && x.name; }); if (it.length) return it[0].name + (it.length > 1 ? " (+" + (it.length - 1) + " more)" : ""); return q.cust ? ("Job — " + q.cust) : "Scheduled job"; }

  /* js/09 acceptQuoteToJob. o = {jobId, date, time, crew}. Returns {job, quote, customer|null} */
  function acceptToJob(slab, q, o, ctx) {
    var jobs = (slab && slab.jobs) || [];
    var job = q.jobId ? jobs.find(function (j) { return j && j.id === q.jobId; }) : null;
    job = job ? clone(job) : { id: o.jobId, done: false };
    if (!job.title) job.title = quoteJobTitle(q);
    job.customerId = q.customerId || job.customerId || ""; job.propertyId = q.propertyId || job.propertyId || "";
    job.address = q.address || job.address || ""; job.crew = (o.crew || []).slice(); job.date = o.date; job.time = o.time || ""; job.quoteId = q.id;
    job.estHours = +q.hours || 0; job.estCrew = Math.max(1, +q.crewN || 1);
    if (!job.poNum) job.poNum = nextJobPONum(slab);
    stamp(job, ctx);
    var qq = clone(q); qq.accepted = true; qq.jobId = job.id; qq.acceptedDate = o.date; stamp(qq, ctx);
    var cu = q.customerId ? ((slab && slab.customers) || []).find(function (x) { return x && x.id === q.customerId; }) : null, cOut = null;
    if (cu && cu.status !== "Won" && cu.status !== "Lost" && !lockedBy(slab, "customer", cu.id, ctx.userId, ctx.now)) { cOut = clone(cu); cOut.status = "Won"; stamp(cOut, ctx); }
    return { job: job, quote: qq, customer: cOut };
  }

  function quoteTotalAmt(q) { return (q.finalPrice || q.total || 0); }
  function quotePaidAmt(q) { return (q.payments || []).filter(function (p) { return p && !p.deleted; }).reduce(function (s, p) { return s + (+p.amount || 0); }, 0); }
  function quoteBalAmt(q) { return Math.max(0, quoteTotalAmt(q) - quotePaidAmt(q)); }

  /* js/50 savePayment + recReconcilePaid. p = {id, amount, date, method, ref}. Appends; never rewrites a payment. */
  function addPayment(q, p, ctx) {
    if ((q.payments || []).some(function (x) { return x && x.id === p.id; })) return { quote: q, already: true };
    var qq = clone(q); if (!Array.isArray(qq.payments)) qq.payments = [];
    qq.payments.push({ id: p.id, amount: r2(p.amount), date: p.date || ctx.today, method: p.method || "", ref: p.ref || "", by: ctx.userName || "", ts: ctx.now });
    var total = quoteTotalAmt(qq), fully = total > 0 && quotePaidAmt(qq) >= total - 0.005;
    if (fully && !qq.paid) { qq.paid = true; qq.paidDate = p.date || ctx.today; }
    else if (!fully && qq.paid) { qq.paid = false; qq.paidDate = ""; }
    stamp(qq, ctx);
    return { quote: qq, already: false };
  }

  /* js/40 syncQuoteIncome: the inc_q_<id> record for a quote (new, updated or tombstoned), or null if none is needed */
  function quoteIncome(slab, q, ctx) {
    var incId = "inc_q_" + q.id, e = ((slab && slab.income) || []).find(function (x) { return x && x.id === incId; });
    e = e ? clone(e) : null;
    if (q.deleted || q.reconciledInvoiceId || !q.paid) { if (e && !e.deleted) { e.deleted = true; return stamp(e, ctx); } return null; }
    var job = q.jobId ? ((slab && slab.jobs) || []).find(function (j) { return j && j.id === q.jobId && !j.deleted; }) : null;
    var cust = q.customerId ? ((slab && slab.customers) || []).find(function (c) { return c && c.id === q.customerId; }) : null;
    var fields = { quoteId: q.id, jobId: q.jobId || "", fromQuote: true, amount: (q.finalPrice || q.total || 0),
      date: q.paidDate || (job && job.date) || q.acceptedDate || q.date || ctx.today, crew: (job && Array.isArray(job.crew)) ? job.crew.slice() : [],
      originator: (q.noSalesCredit ? "" : (q.originator || (cust && cust.soldBy))) || "", bookedAt: q.acceptedDate || q.date || "", houseAccount: false, deleted: false };
    e = e ? Object.assign(e, fields) : Object.assign({ id: incId }, fields);
    return stamp(e, ctx);
  }

  /* JUNK quote from js/21's numbers (P = the server's pricing: tiers, adders, min1, cuft, density, ton, dumpRt).
     sel = {tier, crew (1|2), xloads, adders:{key: qty}}. The ¼-trailer tier is the crew-size minimum. Cost = hard
     costs: disposal by weight at the close station + the special-item fee (Manns Harbor run + tipping). */
  var FRAC = { t25: 0.25, t50: 0.5, t75: 0.75, t100: 1 };
  function junkCalc(P, sel) {
    sel = sel || {}; var lines = [], loads = 0;
    if (!P) return { lines: lines, price: 0, cost: 0, loads: 0 };
    var tier = (P.tiers || []).find(function (t) { return t.k === sel.tier && t.k !== "xload"; });
    var tonCost = function (frac) { return r2(frac * P.cuft * P.density / 2000 * P.ton); };
    if (tier) {
      var amt = tier.k === "t25" && +sel.crew === 1 && P.min1 ? P.min1 : tier.amt;
      lines.push({ name: "Junk removal, " + tier.name.replace(/^Up to /, "up to ").toLowerCase(), price: amt, qty: 1, cost: tonCost(FRAC[tier.k] || 1) });
      loads += FRAC[tier.k] || 1;
    }
    var xl = Math.max(0, Math.floor(+sel.xloads || 0)), xt = (P.tiers || []).find(function (t) { return t.k === "xload"; });
    if (xl && xt) { lines.push({ name: "Extra trailer load", price: xt.amt, qty: xl, cost: tonCost(1) }); loads += xl; }
    (P.adders || []).forEach(function (a) { var n = Math.max(0, Math.floor(+((sel.adders || {})[a.k]) || 0)); if (n) lines.push({ name: a.name, price: a.amt, qty: n, cost: a.amt }); });
    var dv = sel.drive, D = P.drive, rt = null;   // js/21 junkDriveCharge: only the drive past the included radius bills
    if (D && dv && isFinite(+dv.rt) && isFinite(+dv.min)) {
      rt = Math.min(600, Math.max(0, +dv.rt)); var mn = Math.min(900, Math.max(0, +dv.min));
      var far = Math.round(Math.max(0, rt - D.inclRt) * D.mileage + (+sel.crew === 1 ? 1 : 2) * Math.max(0, mn - D.inclMin) / 60 * D.loaded);
      if (far > 0) lines.push({ name: "Drive (far)", price: far, qty: 1, cost: 0 });
    }
    lines = lines.map(function (l) { return { serviceId: "", name: l.name, unit: "job", price: l.price, qty: l.qty, cost: l.cost, bandKey: "junk" }; });
    var price = r2(lines.reduce(function (s, l) { return s + l.price * l.qty; }, 0));
    var miles = price > 0 ? r2(Math.max(0, rt != null ? rt : +(sel.miles != null ? sel.miles : 20) || 0) + Math.ceil(loads - 1e-9) * (P.dumpRt || 0)) : 0;
    return { lines: lines, price: price, cost: r2(itemsCost(lines)), miles: miles, loads: loads };
  }
  /* js/07 addNote: append {t, text} to the customer's notes (a legacy string note is kept as the first entry).
     n = {id, text}; the id makes a replay a no-op. Returns {customer, already} */
  function addNote(cust, n, ctx) {
    var notes = Array.isArray(cust.notes) ? cust.notes : (cust.notes ? [{ t: "", text: String(cust.notes) }] : []);
    if (notes.some(function (x) { return x && x.id === n.id; })) return { customer: cust, already: true };
    var cu = clone(cust); cu.notes = clone(notes);
    cu.notes.push({ id: n.id, t: new Date(ctx.now).toLocaleString("en-US", { timeZone: "America/New_York" }), text: String(n.text || ""), by: ctx.userName || "" });
    return { customer: stamp(cu, ctx), already: false };
  }
  /* js/06 saveCustomer: c.next = the next follow-up date ("" clears it) */
  function setNext(cust, next, ctx) {
    if ((cust.next || "") === (next || "")) return { customer: cust, already: true };
    var cu = clone(cust); cu.next = next || ""; return { customer: stamp(cu, ctx), already: false };
  }

  /* Cost / Price / Profit / Margin with the 35% floor (CLAUDE.md) */
  function money4(price, cost) { var p = r2(price - cost); return { price: r2(price), cost: r2(cost), profit: p, margin: price > 0 ? p / price : 0, underFloor: price > 0 && p / price < 0.35 }; }

  /* items kept for resale (Ray 12/7): [{id, name, est}]. Upside only: never in the price or the job split; Ray sells them and keeps it. */
  function cleanKeep(list) {
    return (Array.isArray(list) ? list : []).slice(0, 20).map(function (k, i) { k = k || {}; return { id: /^[\w-]{1,40}$/.test(String(k.id || "")) ? String(k.id) : "k" + (i + 1), name: String(k.name || "").trim().slice(0, 80), est: Math.min(1e5, Math.max(0, Math.round(+k.est || 0))) }; })
      .filter(function (k) { return k.name; });
  }
  var RC = { cleanKeep: cleanKeep, r2: r2, nyDay: nyDay, LOCK_TTL: LOCK_TTL, lockedBy: lockedBy, nextQuoteNum: nextQuoteNum, nextJobPONum: nextJobPONum, resolveCustomer: resolveCustomer, buildQuote: buildQuote,
    quoteJobTitle: quoteJobTitle, acceptToJob: acceptToJob, addPayment: addPayment, quoteIncome: quoteIncome, quoteTotalAmt: quoteTotalAmt, quotePaidAmt: quotePaidAmt, quoteBalAmt: quoteBalAmt,
    itemsCost: itemsCost, mileageCost: mileageCost, addNote: addNote, setNext: setNext, junkCalc: junkCalc, money4: money4 };
  if (typeof module !== "undefined" && module.exports) module.exports = RC; else root.RC = RC;
})(typeof window !== "undefined" ? window : this);
