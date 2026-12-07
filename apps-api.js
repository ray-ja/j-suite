/* apps-api.js — server side of the spin-off apps (2026-12-03). Ray: "J Suite has become so bloated that I'm scared
   to even open it... keep J Suite as the back end... spin-off apps... single source of truth."

   Each app is a tiny shell (obx.html, jam.html) + a few files under js/apps/, talking ONLY to /api/app/<app>/*. The phone never
   downloads the store: these routes read data.json, hand back just what the screen needs, and write by building
   records with js/apps/record-core.js (the same builders as the main app's save paths) and merging them with
   per-record LWW (mergeState). Prices are imported, not copied: yard from js/206, junk from js/21, Jamieson packages
   from js/apps/jam/packages.js. One server for every app: APPS says which org it is and which quote kinds it sells.

   Safety: owner/admin of the app's org (or the super-admin) only; "log out everywhere" honoured; truck-only logins
   refused; the org comes from the server's app table, never from the client; updatedAt is stamped here; a record
   soft-locked in j-Suite (js/35) is refused; client-chosen ids make an offline replay update instead of duplicate;
   payments are appended, and a paid quote books its inc_q_<id> income here (the main app does the same on save). */
const fs = require("fs"), path = require("path");
const RC = require("./js/apps/record-core.js");
const PAYRUN = require("./payrun-engine.js");
const DRIVE = require("./drive-lookup.js");

const APPS = {
  obx: { org: "obx", shell: "obx.html", kinds: ["yard", "junk"], kindErr: "pick Yard or Junk", payrun: true },
  jam: { org: "jam", shell: "jam.html", kinds: ["pkg"], kindErr: "pick a package" },
  /* OBX Junk Co. (Ray 12/7: "concrete barriers… you shouldn't even be able to make an OBX Lot Solutions invoice"): the junk screens'
     owner API. Same org (obx) and records, but SCOPED: only junk quotes, the jobs booked from them, and customers who have a junk
     quote or no quote yet. No shell here (/junk is junk-crew.js); no payrun. */
  junk: { org: "obx", shell: null, kinds: ["junk"], kindErr: "junk only", scope: "junk" }
};
/* scope guards for a scoped app (APPS.junk): what it may see and touch. Unscoped apps see everything in their org. */
function mineQ(app, q) { const sc = APPS[app].scope; return !sc || !!(q && q.kind === sc); }
function mineC(app, slab, c) {
  const sc = APPS[app].scope; if (!sc) return true; if (!c) return false;
  const qs = ((slab && slab.quotes) || []).filter(q => q && !q.deleted && q.customerId === c.id);
  return !qs.length || qs.some(q => q.kind === sc);
}
function mineJ(app, slab, j) { if (!APPS[app].scope) return true; const q = j && j.quoteId ? ((slab && slab.quotes) || []).find(x => x && x.id === j.quoteId) : null; return mineQ(app, q); }
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[A-Za-z0-9_-]{6,48}$/;
const MANAGER_ROLES = ["owner", "admin"];

function make(ctx) {
  const yard = require(path.join(ctx.root, "js", "206-yard-quote.js"));
  const jamPk = require(path.join(ctx.root, "js", "apps", "jam", "packages.js"));
  let pricingCache = null, mileRate = 0.725;
  try { const m = /var MILEAGE_RATE\s*=\s*([\d.]+)/.exec(fs.readFileSync(path.join(ctx.root, "js", "20-quote-wizard-configurable-sl.js"), "utf8")); if (m) mileRate = +m[1]; } catch (e) {}
  function junkPricing() {
    if (pricingCache) return pricingCache;
    try {
      const f = fs.readdirSync(path.join(ctx.root, "js")).find(n => /^21-junk/.test(n)), src = fs.readFileSync(path.join(ctx.root, "js", f), "utf8");
      const p = ctx.junkCrew.junkPricing(src), vm = require("vm"), sb = {};
      ["JUNK_MIN_BY_CREW", "JUNK_TRAILER_CUFT", "JUNK_DENSITY", "JUNK_TON"].forEach(n => { const s = ctx.junkCrew.constFrom(src, n); if (s) vm.runInNewContext("var " + s, sb); });
      const num = (re, t) => +((re.exec(t) || [])[1]), qe = fs.readFileSync(path.join(ctx.root, "js", "70-quote-engine.js"), "utf8");
      const drive = { inclRt: num(/JUNK_DRIVE_INCL_RT=(\d+)/, src), inclMin: num(/JUNK_DRIVE_INCL_MIN=(\d+)/, src), mileage: mileRate, loaded: num(/TAKE_HOME:\s*([\d.]+)/, qe) / num(/FIELD_SPLIT:\s*([\d.]+)/, qe) };
      if (p && Object.keys(drive).every(k => isFinite(drive[k]) && drive[k] > 0)) p.drive = drive;   // js/21 junkDriveCharge's knobs; RC.junkCalc adds "Drive (far)" from them
      if (p && sb.JUNK_TRAILER_CUFT && sb.JUNK_DENSITY && sb.JUNK_TON) pricingCache = Object.assign(p, { min1: (sb.JUNK_MIN_BY_CREW || {})[1] || p.min, cuft: sb.JUNK_TRAILER_CUFT, density: sb.JUNK_DENSITY, ton: sb.JUNK_TON, dumpRt: yard.YQ_DUMP_RT, milesDef: yard.YQ_MILES_DEF });
    } catch (e) { pricingCache = null; }
    return pricingCache;
  }
  const J = (res, code, o) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(o)); };

  /* who is calling, and may they use this app? → {store, acct, role, org} or {code, error} */
  function auth(req, app) {
    const tok = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const rec = ctx.userTokenRec(tok);
    if (!rec || !rec.userId) return { code: 401, error: "Sign in again.", relogin: true };
    const store = ctx.loadStore(), users = store.users || [];
    const acct = users.find(u => u && !u.kind && !u.deleted && u.id === rec.userId);
    if (!acct) return { code: 401, error: "Sign in again.", relogin: true };
    if (acct.logoutAt && (+rec.issued || 0) < acct.logoutAt) return { code: 401, error: "Session ended. Sign in again.", relogin: true };
    if (acct.junkOnly === true) return { code: 403, error: "This login is for the truck tablet." };
    const org = APPS[app].org;
    const mem = users.find(m => m && m.kind === "membership" && !m.deleted && m.accountId === acct.id && m.orgId === org && m.active !== false);
    const role = acct.superAdmin ? "owner" : (mem ? mem.role : null);
    if (MANAGER_ROLES.indexOf(role) < 0) return { code: 403, error: "Owners and admins only. Use j-Suite." };
    return { store: store, acct: acct, role: role, org: org, app: app };
  }
  const seesCost = role => MANAGER_ROLES.indexOf(role) >= 0;
  const ctxFor = (a, now) => ({ now: now, userId: a.acct.id, userName: a.acct.username || "", today: RC.nyDay(now), mileRate: mileRate });
  const nameOf = (store, id) => { const u = (store.users || []).find(x => x && !x.kind && x.id === id); return u ? String(u.name || u.username || "") : ""; };
  const phoneOf = c => (c && (c.phone || ((c.phones || [])[0] || {}).number)) || "";
  function roster(store, org) {
    const ids = new Set((store.users || []).filter(m => m && m.kind === "membership" && !m.deleted && m.orgId === org && m.active !== false).map(m => m.accountId));
    return (store.users || []).filter(u => u && !u.kind && !u.deleted && ids.has(u.id) && u.archived !== true && u.junkOnly !== true).map(u => ({ id: u.id, name: String(u.name || u.username || "") })).sort((x, y) => x.name.localeCompare(y.name));
  }

  /* the screen's view of a quote (cost/margin only for owner/admin) */
  function quoteView(store, slab, q, role) {
    const c = (slab.customers || []).find(x => x && x.id === q.customerId) || {};
    const job = q.jobId ? (slab.jobs || []).find(j => j && j.id === q.jobId && !j.deleted) : null;
    const v = { id: q.id, num: q.num || 0, kind: q.kind || "", cust: q.cust || c.name || "", customerId: q.customerId || "", phone: phoneOf(c), address: q.address || "", date: q.date || "",
      items: (q.items || []).map(it => ({ name: it.name, price: +it.price || 0, qty: it.qty || 1 })), total: RC.quoteTotalAmt(q), paidAmt: RC.r2(RC.quotePaidAmt(q)), balance: RC.r2(RC.quoteBalAmt(q)),
      paid: !!q.paid, accepted: !!q.accepted, paymentLink: q.paymentLink || "", invoiceUrl: q.invoiceToken ? "https://app.jsuite.dev/i/" + q.invoiceToken : "",
      payments: (q.payments || []).filter(p => p && !p.deleted).map(p => ({ amount: p.amount, method: p.method || "", date: p.date || "" })),
      job: job ? { id: job.id, date: job.date || "", time: job.time || "", crew: (job.crew || []).map(id => nameOf(store, id) || id), crewIds: (job.crew || []).slice(), done: !!job.done } : null };
    if (q.kind === "junk") v.send = ctx.junkCrew.custTexts(store, q, c);   // invoice + review texts, ready to copy
    if (seesCost(role)) { Object.assign(v, RC.money4(RC.quoteTotalAmt(q), +q.cost || 0)); v.keep = RC.cleanKeep(q.keep); v.keepTotal = v.keep.reduce((s, k) => s + k.est, 0); }
    return v;
  }
  function today(a, now) {
    const slab = a.store[a.org] || {}, day = RC.nyDay(now), end = RC.nyDay(now + 6 * 864e5), weekAgo = RC.nyDay(now - 7 * 864e5);
    const logs = slab.crewLog || [];
    const jobs = (slab.jobs || []).filter(j => j && !j.deleted && mineJ(a.app, slab, j)).filter(j => {
      const days = [j.date].concat(Array.isArray(j.workDays) ? j.workDays : []).filter(Boolean);
      return days.some(d => d >= day && d <= end) || (!j.done && days.some(d => d < day && d >= weekAgo));
    }).sort((x, y) => String(x.date + (x.time || "")).localeCompare(String(y.date + (y.time || "")))).map(j => {
      const c = (slab.customers || []).find(x => x && x.id === j.customerId) || {};
      const q = j.quoteId ? (slab.quotes || []).find(x => x && x.id === j.quoteId && !x.deleted) : null;
      const st = ctx.junkCrew.jobState(logs, j.id);
      return { id: j.id, title: String(j.title || "Job").replace(/\s*\(\$[\d,.]+\)\s*$/, ""), date: j.date || "", time: j.time || "", address: j.address || "", customer: c.name || "", phone: phoneOf(c),
        crew: (j.crew || []).map(id => nameOf(a.store, id) || id), done: !!j.done, quoteId: q ? q.id : "", total: q ? RC.quoteTotalAmt(q) : null, balance: q ? RC.r2(RC.quoteBalAmt(q)) : null, paid: !!(q && q.paid),
        truck: { arrived: !!st.status.arrived, started: !!st.status.started, done: !!st.status.done, pay: st.pay ? { method: st.pay.method, amount: st.pay.amount, by: st.pay.by } : null },
        paidStatus: ctx.junkCrew.paidOf(q, st) };
    });
    const since = RC.nyDay(now - 45 * 864e5);
    const open = (slab.quotes || []).filter(q => q && !q.deleted && mineQ(a.app, q) && !q.accepted && !q.paid && String(q.date || "") >= since)
      .sort((x, y) => (y.updatedAt || 0) - (x.updatedAt || 0)).slice(0, 20).map(q => quoteView(a.store, slab, q, a.role));
    const due = (slab.customers || []).filter(c => c && !c.deleted && mineC(a.app, slab, c) && c.status === "Lead" && DAY_RE.test(String(c.next || "")) && c.next <= end)
      .sort((x, y) => String(x.next).localeCompare(String(y.next))).slice(0, 30).map(custView);
    const out = { ok: true, me: { id: a.acct.id, name: a.acct.name || a.acct.username || "", role: a.role }, day: day, jobs: jobs, openQuotes: open, leadsDue: due, crew: roster(a.store, a.org), mileRate: mileRate };
    if (APPS[a.app].kinds.indexOf("junk") >= 0) out.junk = junkPricing();
    const hb = ((slab.docs || []).find(d => d && d.id === "homeBase" && !d.deleted)) || null;   // where drives start (j-Suite → home base)
    if (hb && hb.lat != null && hb.lng != null) out.homeBase = { lat: +hb.lat, lng: +hb.lng };
    return out;
  }
  /* a customer as the list shows it: contact, status, the lead's next follow-up, the last few notes */
  const noteList = c => (Array.isArray(c.notes) ? c.notes : (c.notes ? [{ t: "", text: String(c.notes) }] : [])).filter(n => n && n.text);
  function custView(c, props) {
    const ps = props ? props.filter(p => (p.customerIds || []).indexOf(c.id) >= 0).map(p => ({ id: p.id, address: p.address || "" })) : [];
    return { id: c.id, name: c.name || c.company || "", company: c.name && c.company ? c.company : "", phone: phoneOf(c), email: c.email || ((c.emails || [])[0] || {}).email || "",
      address: (ps[0] && ps[0].address) || c.address || "", town: c.town || "", props: ps, status: c.status || "", next: c.next || "",
      notes: noteList(c).slice(-3).map(n => ({ t: String(n.t || ""), text: String(n.text).slice(0, 400) })) };
  }
  function customers(a, qstr, leads) {
    const slab = a.store[a.org] || {}, q = String(qstr || "").trim().toLowerCase(), digits = q.replace(/\D/g, "");
    const props = (slab.properties || []).filter(p => p && !p.deleted);
    let list = (slab.customers || []).filter(c => c && !c.deleted && mineC(a.app, slab, c));
    if (leads) list = list.filter(c => c.status === "Lead");
    if (q) list = list.filter(c => {
      const hay = [c.name, c.company, c.address, c.town, c.email].concat(props.filter(p => (p.customerIds || []).indexOf(c.id) >= 0).map(p => p.address)).join(" ").toLowerCase();
      return hay.indexOf(q) >= 0 || (digits.length >= 3 && String(phoneOf(c)).replace(/\D/g, "").indexOf(digits) >= 0);
    });
    if (leads) list = list.sort((x, y) => String(x.next || "9999").localeCompare(String(y.next || "9999"))).slice(0, 60);
    else list = list.sort((x, y) => (y.updatedAt || 0) - (x.updatedAt || 0)).slice(0, q ? 25 : 15);
    return { ok: true, customers: list.map(c => custView(c, props)) };
  }

  /* the price lines for a pick, from the imported price tables. Junk's "Drive (far)" uses p.sel.drive, which only
     the server sets (withDrive), never the phone. */
  function priceSel(a, p) {
    const kind = APPS[a.app].kinds.indexOf(p.kind) >= 0 ? p.kind : "";
    if (!kind) return { code: 400, error: APPS[a.app].kindErr };
    let items, miles;
    if (kind === "yard") { const yc = yard.yqCalc(p.sel || {}); items = yard.yqItems(yc); miles = yc.miles; }
    else if (kind === "pkg") { const pc = jamPk.calc(p.sel || {}); items = pc.lines; miles = pc.miles; }
    else { const P = junkPricing(); if (!P) return { code: 500, error: "junk prices unavailable" }; const jc = RC.junkCalc(P, p.sel || {}); items = jc.lines; miles = jc.miles; }
    if (!items.length) return { code: 400, error: "Tap at least one package." };
    return { kind: kind, items: items, miles: miles };
  }
  /* junk: replace whatever the phone sent with the server's own drive from home base to the job (the property's
     saved point, else its address, else the typed address). → {counted, rt, min, miles} or {counted:false, note} */
  function withDrive(a, p) {
    if (!p || p.kind !== "junk") return null;
    p.sel = Object.assign({}, p.sel || {}); delete p.sel.drive;
    const slab = a.store[a.org] || {}, cu = p.customer || {};
    const hb = (slab.docs || []).find(d => d && d.id === "homeBase" && !d.deleted);
    if (!hb || hb.lat == null) return { counted: false, note: "Drive not counted (no home base set in j-Suite)." };
    const prop = cu.propertyId ? (slab.properties || []).find(x => x && x.id === cu.propertyId) : null;
    const to = prop && prop.lat != null ? { lat: prop.lat, lng: prop.lng } : { address: (prop && prop.address) || cu.address || "" };
    return (ctx.driveFor || DRIVE.driveFor)(ctx.root, { lat: +hb.lat, lng: +hb.lng }, to).then(d => {   // a Promise only when the map is asked
      if (!d) return { counted: false, note: "Drive not counted (address not found)." };
      p.sel.drive = { rt: d.rt, min: d.min }; p._geo = { lat: d.lat, lng: d.lng };
      return { counted: true, rt: d.rt, min: d.min, miles: d.miles };
    }, () => ({ counted: false, note: "Drive not counted (map lookup failed)." }));
  }
  function preview(a, p) {
    const pr = priceSel(a, p); if (pr.error) return pr;
    const lines = pr.items.map(it => ({ name: it.name, price: +it.price || 0, qty: it.qty || 1 }));
    const keep = RC.cleanKeep(p.keep);
    return { ok: true, kind: pr.kind, lines: lines, total: RC.r2(lines.reduce((s, l) => s + l.price * l.qty, 0)), keep: keep, keepTotal: keep.reduce((s, k) => s + k.est, 0) };
  }

  /* --- writes: each returns {records} to merge, or {code, error}; pure over the store --- */
  function buildQuoteWrite(store, a, p, now) {
    const slab = store[a.org] || {}, c = ctxFor(a, now);
    if (!ID_RE.test(String(p.id || ""))) return { code: 400, error: "bad quote id" };
    const pr = priceSel(a, p); if (pr.error) return pr;
    const kind = pr.kind, items = pr.items, miles = pr.miles;
    const cu = p.customer || {};
    const ex = (slab.quotes || []).find(x => x && x.id === p.id);
    if (ex && !mineQ(a.app, ex)) return { code: 404, error: "quote not found" };
    if (cu.id && !mineC(a.app, slab, (slab.customers || []).find(x => x && x.id === cu.id))) return { code: 400, error: "customer not found" };
    if (ex) {
      if (p.op && ex.appOp === p.op) return { quote: ex, records: {} };   // an outbox replay of the same save
      if (ex.appSrc !== a.org + "-app" || ex.accepted || ex.invoiced || ex.paid || ex.deleted) return { code: 409, error: "This quote has moved on in j-Suite. Edit it there." };
      const who = RC.lockedBy(slab, "quote", ex.id, a.acct.id, now); if (who) return { code: 409, error: who + " is editing this quote in j-Suite." };
    }
    if (!cu.id && !String(cu.name || "").trim()) return { code: 400, error: "Customer needs a name." };
    if (!String(cu.address || "").trim() && !cu.propertyId) return { code: 400, error: "Customer needs an address." };
    if (cu.id && !(slab.customers || []).some(x => x && x.id === cu.id)) return { code: 400, error: "customer not found" };
    if (cu.propertyId && !(slab.properties || []).some(x => x && x.id === cu.propertyId && (!APPS[a.app].scope || (x.customerIds || []).indexOf(cu.id) >= 0))) return { code: 400, error: "address not found" };
    if (!ID_RE.test(String(cu.newId || "")) || !ID_RE.test(String(cu.newPropId || ""))) return { code: 400, error: "bad customer id" };
    const r = RC.resolveCustomer(slab, { id: cu.id, name: String(cu.name || "").slice(0, 120), phone: String(cu.phone || "").slice(0, 40), address: String(cu.address || "").slice(0, 200), propertyId: cu.propertyId, newId: cu.newId, newPropId: cu.newPropId, soldBy: a.acct.id }, c);
    if (!r.cust) return { code: 400, error: "Customer needs a name." };
    (r.out.customers || []).forEach(x => { if (x && x.id === cu.newId && (!/\s/.test(String(x.name || "").trim()) || !String(cu.phone || "").trim())) x.nameFromPayment = true; });   // first name only / no phone (Ray 12/7): the card form fills them in
    if (p._geo) (r.out.properties || []).forEach(x => { if (x && x.lat == null && x.id === (r.prop || {}).id) { x.lat = p._geo.lat; x.lng = p._geo.lng; } });   // the point the drive was measured to
    const q = RC.buildQuote(slab, ex, { id: p.id, items: items, miles: miles, crewN: kind === "junk" ? (+(p.sel || {}).crew === 1 ? 1 : 2) : 1, kind: kind, customer: { name: r.cust.name, address: cu.address } }, r, c);
    if (kind === "junk" && !q.invoiceToken) q.invoiceToken = require("crypto").randomBytes(16).toString("hex");   // the OBX Junk Co. invoice page (/i/<token>) is what customers get, never a raw pay link
    if (p.keep !== undefined) q.keep = RC.cleanKeep(p.keep);   // resale upside, Ray's alone; the total doesn't move
    q.appSrc = a.org + "-app"; q.appOp = String(p.op || "").slice(0, 48); if (!q.createdBy) q.createdBy = a.acct.id;
    return { quote: q, records: { customers: r.out.customers, properties: r.out.properties, quotes: [q] } };
  }
  function buildBook(store, a, p, now) {
    const slab = store[a.org] || {}, c = ctxFor(a, now);
    const q = (slab.quotes || []).find(x => x && !x.deleted && x.id === p.quoteId && mineQ(a.app, x)); if (!q) return { code: 404, error: "quote not found" };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.date || ""))) return { code: 400, error: "pick a date" };
    if (p.time && !/^\d{2}:\d{2}$/.test(String(p.time))) return { code: 400, error: "bad time" };
    const ok = new Set(roster(store, a.org).map(x => x.id)), crew = (Array.isArray(p.crew) ? p.crew : []).filter(id => ok.has(id));
    let who = RC.lockedBy(slab, "quote", q.id, a.acct.id, now) || (q.jobId && RC.lockedBy(slab, "job", q.jobId, a.acct.id, now));
    if (who) return { code: 409, error: who + " is editing this in j-Suite." };
    if (!q.jobId && !ID_RE.test(String(p.jobId || ""))) return { code: 400, error: "bad job id" };
    const exJob = q.jobId ? (slab.jobs || []).find(j => j && j.id === q.jobId) : null;
    if (p.op && exJob && exJob.appOp === p.op) return { quote: q, records: {} };   // an outbox replay of the same booking
    const r = RC.acceptToJob(slab, q, { jobId: p.jobId, date: p.date, time: p.time || "", crew: crew }, c);
    r.job.appOp = String(p.op || "").slice(0, 48);
    const note = typeof p.notes === "string" ? p.notes.trim().slice(0, 1000) : "";   // owner's notes for the crew ("pile under the house"); added, never overwrites
    if (note && String(r.job.notes || "").indexOf(note) < 0) r.job.notes = r.job.notes ? r.job.notes + "\n\n" + note : note;
    const recs = { jobs: [r.job], quotes: [r.quote], customers: r.customer ? [r.customer] : [] };
    if (r.quote.paid) { const inc = RC.quoteIncome(Object.assign({}, slab, { jobs: [r.job] }), r.quote, c); if (inc) recs.income = [inc]; }   // a paid quote's income picks up the job's crew + date
    return { quote: r.quote, records: recs };
  }
  function buildPay(store, a, p, now) {
    const slab = store[a.org] || {}, c = ctxFor(a, now);
    const q = (slab.quotes || []).find(x => x && !x.deleted && x.id === p.quoteId && mineQ(a.app, x)); if (!q) return { code: 404, error: "quote not found" };
    const who = RC.lockedBy(slab, "quote", q.id, a.acct.id, now); if (who) return { code: 409, error: who + " is editing this quote in j-Suite." };
    if (p.method === "link") {   // a Stripe link from /api/stripe/paylink (metadata.quoteId → the webhook finds this quote)
      if (!/^https:\/\/(buy\.stripe\.com|checkout\.stripe\.com)\//.test(String(p.url || "")) || !/^plink_[A-Za-z0-9]+$/.test(String(p.linkId || ""))) return { code: 400, error: "bad link" };
      const qq = Object.assign({}, q, { paymentLink: p.url, stripeLinkId: p.linkId, updatedAt: now, editedBy: a.acct.id, editedAt: now });
      return { quote: qq, records: { quotes: [qq] } };
    }
    const method = p.method === "cash" ? "Cash" : (p.method === "check" ? "Check" : "");
    if (!method) return { code: 400, error: "cash or check" };
    if (!ID_RE.test(String(p.payId || ""))) return { code: 400, error: "bad payment id" };
    const amt = RC.r2(p.amount); if (!(amt > 0) || amt > 100000) return { code: 400, error: "Enter the amount." };
    const r = RC.addPayment(q, { id: p.payId, amount: amt, method: method, ref: String(p.ref || "").slice(0, 60), date: c.today }, c);
    if (r.already) return { quote: q, records: {} };
    const recs = { quotes: [r.quote] }, inc = RC.quoteIncome(slab, r.quote, c);
    if (inc) recs.income = [inc];
    return { quote: r.quote, records: recs };
  }
  /* a lead's one-tap actions: log a note, set the next follow-up date. Customer locked in j-Suite → 409. */
  function custFor(slab, a, p, now) {
    const c = (slab.customers || []).find(x => x && !x.deleted && x.id === p.customerId && mineC(a.app, slab, x)); if (!c) return { code: 404, error: "customer not found" };
    const who = RC.lockedBy(slab, "customer", c.id, a.acct.id, now); if (who) return { code: 409, error: who + " is editing this customer in j-Suite." };
    return { c: c };
  }
  function buildNote(store, a, p, now) {
    const slab = store[a.org] || {}, f = custFor(slab, a, p, now); if (f.error) return f;
    if (!ID_RE.test(String(p.noteId || ""))) return { code: 400, error: "bad note id" };
    const text = String(p.text || "").trim().slice(0, 2000); if (!text) return { code: 400, error: "Type the note." };
    const r = RC.addNote(f.c, { id: p.noteId, text: text }, ctxFor(a, now));
    return { customer: r.customer, records: r.already ? {} : { customers: [r.customer] } };
  }
  function buildNext(store, a, p, now) {
    const slab = store[a.org] || {}, f = custFor(slab, a, p, now); if (f.error) return f;
    const next = String(p.next || ""); if (next && !DAY_RE.test(next)) return { code: 400, error: "pick a date" };
    const r = RC.setNext(f.c, next, ctxFor(a, now));
    return { customer: r.customer, records: r.already ? {} : { customers: [r.customer] } };
  }
  const WRITES = { quote: buildQuoteWrite, book: buildBook, pay: buildPay, note: buildNote, next: buildNext };

  function commit(store, org, records) {
    const patch = { [org]: {} };
    Object.keys(records).forEach(k => { if (records[k] && records[k].length) patch[org][k] = records[k]; });
    if (!Object.keys(patch[org]).length) return store;
    const merged = ctx.mergeState(store, patch); ctx.saveStore(merged); return merged;
  }
  function serveShell(req, res, app) {
    fs.readFile(path.join(ctx.root, APPS[app].shell), (err, buf) => {
      if (err) { res.writeHead(404); return res.end("missing"); }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
      res.end(buf.toString("utf8").replace(/((?:src|href)=")((?:js|assets)\/[^"?]+\.(?:js|css))(")/g, "$1/$2?b=" + (ctx.build || "") + "$3"));
    });
  }
  /* --- the Friday PAYOUT RUN (owner only): the main app's own pay engine, run headless in a child node
     (payrun-engine.js → js/207). Approve & record writes disbursements + marks fronted expenses reimbursed;
     ids are stable per day, so a re-tap changes nothing. It never moves money. --- */
  const PR_DISB = /^disb_(?:(payout|reimb)_(\d{8})_[a-z0-9]{1,20}|payrun_tax_(\d{8}))$/;
  const PR_COLLS = ["jobExpenses", "jobMaterials", "expenses"];
  function payrunRecords(store, a, built, now) {
    const slab = store[a.org] || {}, ymd = RC.nyDay(now).replace(/-/g, ""), have = new Set((slab.disbursements || []).filter(x => x && !x.deleted).map(x => x.id));
    if (have.has("disb_payrun_tax_" + ymd)) return { already: true, records: {} };
    const out = { disbursements: [] }, reimb = {}, memberOk = id => (store.users || []).some(u => u && !u.kind && u.id === id);
    for (const s of (built.settle || [])) {
      if (PR_COLLS.indexOf(s.coll) < 0) return { code: 409, error: "Numbers changed. Reload." };
      const r = (slab[s.coll] || []).find(x => x && x.id === s.id);
      if (!r || r.deleted || r.reimbursedAt || (r.paidBy || r.memberId) !== s.memberId) return { code: 409, error: "Numbers changed. Reload." };
      (out[s.coll] = out[s.coll] || []).push(Object.assign({}, r, { reimbursedAt: now, updatedAt: now, editedBy: a.acct.id, editedAt: now }));
      reimb[s.memberId] = (reimb[s.memberId] || 0) + Math.round((+r.amount || 0) * 100);
    }
    for (const d of (built.disbursements || [])) {
      const m = PR_DISB.exec(String(d.id || "")); if (!m || (m[2] || m[3]) !== ymd) return { code: 409, error: "Reload and try again." };
      const type = m[1] || "reserve", amt = +d.amount;
      if (d.type !== type || !(amt >= 0 && amt < 100000) || (type !== "reserve" && !memberOk(d.memberId))) return { code: 409, error: "Reload and try again." };
      if (type === "reimb" && Math.round(amt * 100) !== reimb[d.memberId]) return { code: 409, error: "Numbers changed. Reload." };
      if (have.has(d.id)) continue;
      out.disbursements.push(Object.assign({}, d, { amount: RC.r2(amt), updatedAt: now, createdAt: now, editedBy: a.acct.id, editedAt: now }));
    }
    return { records: out };
  }
  function payrunRoute(req, res, a, now) {
    if (ctx.clock) now = ctx.clock();   // tests pin the day
    if (!APPS[a.app].payrun) return J(res, 404, { error: "not found" });
    if (a.role !== "owner") return J(res, 403, { error: "Owners only." });
    const day = RC.nyDay(now), send = (store) => PAYRUN.runChild(store, a.org, "build", { today: day }, (e, b) => e ? J(res, 500, { error: "Payout run failed: " + e.message }) : J(res, 200, b));
    if (req.method === "GET") return send(a.store);
    if (req.method !== "POST") return J(res, 404, { error: "not found" });
    return ctx.readBodyUtf8(req, 1e4, (body) => {
      let p; try { p = JSON.parse(body || "{}"); } catch (e) { return J(res, 400, { error: "bad json" }); }
      const store = ctx.loadStore(), t = ctx.clock ? ctx.clock() : Date.now();
      if (p.remind != null) {   // the Friday 8 AM reminder flag, on the org's financeConfig doc (js/40 finCfg)
        const ex = ((store[a.org] || {}).docs || []).find(x => x && x.id === "financeConfig");
        const doc = Object.assign({ id: "financeConfig", text: "", adminMemberId: "" }, ex || {}, { payrunRemind: !!p.remind, updatedAt: t, editedBy: a.acct.id, editedAt: t });
        try { return send(commit(store, a.org, { docs: [doc] })); } catch (e) { return J(res, 500, { error: "save failed" }); }
      }
      const hold = (Array.isArray(p.hold) ? p.hold : []).filter(x => typeof x === "string" && /^[A-Za-z0-9_-]{1,48}$/.test(x)).slice(0, 50);   // people not paid this week
      PAYRUN.runChild(store, a.org, "records", { today: RC.nyDay(t), actorId: a.acct.id, now: t, hold: hold }, (e, r) => {
        if (e) return J(res, 500, { error: "Payout run failed: " + e.message });
        const fresh = ctx.loadStore(), built = payrunRecords(fresh, a, r.records || {}, t);   // re-read: nothing slipped in while the engine ran
        if (built.error) return J(res, built.code, { error: built.error });
        let merged; try { merged = commit(fresh, a.org, built.records); } catch (e2) { return J(res, 500, { error: "save failed" }); }
        send(merged);
      });
    });
  }
  function shellApp(url) { const m = /^\/([a-z]+)\/?$/.exec(url.split("?")[0]); return m && APPS[m[1]] ? m[1] : null; }
  function handle(req, res) {
    const m = /^\/api\/app\/([a-z]+)\/([a-z]+)$/.exec(req.url.split("?")[0]);
    if (!m || !APPS[m[1]]) return J(res, 404, { error: "not found" });
    const app = m[1], route = m[2], now = Date.now();
    const a = auth(req, app); if (a.error) return J(res, a.code, { error: a.error, relogin: !!a.relogin });
    if (route === "payrun") return payrunRoute(req, res, a, now);
    if (req.method === "GET" && route === "today") {
      const t = today(a, now); if (!ctx.jobSplits) return J(res, 200, t);
      return ctx.jobSplits(a.store, a.org, t.jobs.map(j => j.id), sp => { t.jobs.forEach(j => { j.payouts = ctx.payouts(sp[j.id], id => nameOf(a.store, id)); }); J(res, 200, t); });   // owner/admin: the whole split
    }
    if (req.method === "GET" && route === "customers") { const sp = new URL(req.url, "http://x").searchParams; return J(res, 200, customers(a, sp.get("q"), sp.get("leads") === "1")); }
    if (req.method === "GET" && route === "quote") {
      const id = new URL(req.url, "http://x").searchParams.get("id"), slab = a.store[a.org] || {}, q = (slab.quotes || []).find(x => x && !x.deleted && x.id === id && mineQ(app, x));
      return q ? J(res, 200, { ok: true, quote: quoteView(a.store, slab, q, a.role), crew: roster(a.store, a.org) }) : J(res, 404, { error: "quote not found" });
    }
    if (req.method === "POST" && route === "reviewlink" && a.org === "obx") {   // owner/admin: the OBX Junk Co. Google review link
      return ctx.readBodyUtf8(req, 4096, (body) => {
        let p; try { p = JSON.parse(body); } catch (e) { return J(res, 400, { error: "bad json" }); }
        const url = String((p && p.url) || "").trim();
        if (!/^https:\/\/(g\.page|search\.google\.com|www\.google\.com|maps\.app\.goo\.gl|g\.co)\/\S+$/.test(url) || url.length > 300) return J(res, 400, { error: "Paste the Google review link (g.page/… or search.google.com/…)." });
        const store = ctx.loadStore(), ex = ((store.obx || {}).docs || []).find(d => d && d.id === "reviewlink_junk");
        const doc = Object.assign({}, ex || {}, { id: "reviewlink_junk", title: "OBX Junk Co. Google review link", text: url, deleted: false, updatedAt: Date.now(), editedBy: a.acct.id });
        try { commit(store, "obx", { docs: [doc] }); } catch (e) { return J(res, 500, { error: "save failed" }); }
        return J(res, 200, { ok: true, reviewUrl: url });
      });
    }
    if (req.method === "POST" && (WRITES[route] || route === "preview")) {
      return ctx.readBodyUtf8(req, 1e5, (body) => {
        let p; try { p = JSON.parse(body); } catch (e) { return J(res, 400, { error: "bad json" }); }
        if (!p || typeof p !== "object") return J(res, 400, { error: "bad json" });
        const prev = drive => { const v = preview(a, p); return v.error ? J(res, v.code, { error: v.error }) : J(res, 200, Object.assign(v, { drive: drive })); };
        const go = d => route === "preview" ? prev(d) : write(p, d);
        const d = (route === "quote" || route === "preview") ? withDrive(a, p) : null;
        if (d && typeof d.then === "function") return d.then(go);   // the only async path: the map lookup
        go(d);
      });
      function write(p, drive) {
        const store = ctx.loadStore(), t = Date.now();   // fresh read right before the write
        const built = WRITES[route](store, a, p, t);
        if (built.error) return J(res, built.code, { error: built.error });
        let merged; try { merged = commit(store, a.org, built.records); } catch (e) { return J(res, 500, { error: "save failed" }); }
        const slab = merged[a.org] || {};
        if (built.customer) { const c = (slab.customers || []).find(x => x && x.id === built.customer.id) || built.customer; return J(res, 200, { ok: true, customer: custView(c, (slab.properties || []).filter(x => x && !x.deleted)) }); }
        const q = (slab.quotes || []).find(x => x && x.id === built.quote.id) || built.quote;
        return J(res, 200, { ok: true, quote: quoteView(merged, slab, q, a.role), drive: drive });
      }
    }
    return J(res, 404, { error: "not found" });
  }
  return { handle: handle, serveShell: serveShell, shellApp: shellApp, auth: auth, today: today, customers: customers, writes: WRITES, payrunRecords: payrunRecords, junkPricing: junkPricing, quoteView: quoteView, jamPackages: jamPk };
}

module.exports = { make, APPS, mineQ, mineC };
