/* payrun-engine.js — runs the main app's OWN pay engine headless, for the /obx Payout run screen and the Friday
   reminder. No copy of the math: it loads every module the j-Suite shell loads, in the shell's order, into a vm
   with DOM stubs (the load-smoke-tests.js technique), hands it the store the way the browser would see it (in
   localStorage, so js/02 load() migrates it exactly as on a phone), and calls js/207 payrunBuild / payrunRecords.

   The server never runs this in its own process: browser code can leave a stray promise behind, and an unhandled
   rejection must not take the live server down. runChild() runs it in a child node (≈0.5 s) and pipes the store in.
   CLI: node payrun-engine.js < {store, org, today, op:"build"|"records", actorId, now}  → JSON on stdout. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = __dirname;
let SCRIPTS = null;
function scripts() {
  if (SCRIPTS) return SCRIPTS;
  const shell = fs.readFileSync(path.join(ROOT, "Business App (v1).html"), "utf8"), list = [];
  shell.replace(/<script\s+src="(js\/[^"]+)"/g, (m, s) => { list.push(s); return m; });
  SCRIPTS = list.map(f => new vm.Script(fs.readFileSync(path.join(ROOT, f), "utf8"), { filename: f }));
  return SCRIPTS;
}
function el() {
  return { style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, children: [], attributes: {}, innerHTML: "", textContent: "", value: "",
    appendChild(c) { return c; }, removeChild() {}, remove() {}, setAttribute() {}, getAttribute() { return null; }, addEventListener() {}, removeEventListener() {},
    querySelector() { return null; }, querySelectorAll() { return []; }, focus() {}, blur() {}, click() {}, scrollIntoView() {}, insertAdjacentHTML() {},
    getBoundingClientRect() { return { top: 0, left: 0, width: 0, height: 0, bottom: 0, right: 0 }; } };
}
function context(store, org) {
  const ls = { jra_app_v1: JSON.stringify(Object.assign({}, store, { biz: org })) };
  const localStorage = { getItem: k => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: k => { delete ls[k]; }, key: i => Object.keys(ls)[i], get length() { return Object.keys(ls).length; }, clear() {} };
  const byId = {}, never = () => new Promise(() => {});
  const document = { head: el(), body: el(), documentElement: el(), readyState: "complete", cookie: "", createElement: el, createTextNode: el, createDocumentFragment: el,
    getElementById: id => byId[id] || (byId[id] = el()), querySelector: s => byId["q:" + s] || (byId["q:" + s] = el()), querySelectorAll: () => [], getElementsByTagName: () => [], addEventListener() {}, removeEventListener() {}, execCommand() {} };
  const w = { localStorage, sessionStorage: localStorage, document, console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    navigator: { userAgent: "payrun-engine", platform: "Linux", maxTouchPoints: 0, onLine: false, serviceWorker: { register: never } },
    location: { href: "file:///app", origin: "file://", protocol: "file:", pathname: "/app", search: "", hash: "", replace() {}, reload() {} },
    isSecureContext: false, innerWidth: 390, innerHeight: 844, devicePixelRatio: 2, addEventListener() {}, removeEventListener() {},
    matchMedia: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {} }),
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    fetch: never, alert() {}, confirm: () => false, prompt: () => null, print() {}, open: () => null, scrollTo() {},
    speechSynthesis: null, indexedDB: null, crypto: { getRandomValues: a => a, subtle: {} }, URL: URL, Blob: function () {}, FormData: function () {}, Image: el,
    Intl: Intl, escape: s => s, unescape: s => s };
  w.window = w; w.self = w; w.globalThis = w; w.top = w; w.parent = w;
  vm.createContext(w);
  scripts().forEach(s => { try { s.runInContext(w, { timeout: 10000 }); } catch (e) { /* a module that needs a real page; the engine modules don't */ } });
  vm.runInContext("S.biz = " + JSON.stringify(org) + ";", w);
  return w;
}
/* in-process (tests, cron scripts). op "build" → the screen; op "records" → what Approve & record writes. */
function run(store, org, op, args) {
  args = args || {};
  const w = context(store, org);
  w.__args = args;
  if (op === "jobs") return JSON.parse(JSON.stringify(vm.runInContext("(" + JOB_SPLITS.toString() + ")(__args.jobIds || [])", w)));
  const b = vm.runInContext("payrunBuild({ today: __args.today })", w);
  if (op === "records") return JSON.parse(JSON.stringify({ build: b, records: vm.runInContext("payrunRecords(__b, __args.actorId, __args.now, __args.hold)", Object.assign(w, { __b: b })) }));
  return JSON.parse(JSON.stringify(b));
}
/* op "jobs": each job's split from the app's own engine (js/39 + js/86), for the junk screens (Ray 12/7: "show individual
   people how much they're getting paid from the job"). Runs INSIDE the vm, so it is the app's math, not a copy.
   final  = the job's real income (paid) · owed = accrued on completion (done, not paid) · estimate = not done yet: the
   same split run on the booked price and the assigned crew. Cents. Admin is the monthly-capped share for paid/owed;
   for an estimate it assumes the cap has room. */
function JOB_SPLITS(jobIds) {
  var pp = payPerPerson(), roll = pp.roll || { perJob: [] }, d = D(), adminId = pp.adminId || "", out = {};
  jobIds.forEach(function (jid) {
    var rows = roll.perJob.filter(function (r) { return r && r.jobId === jid; });
    var j = (d.jobs || []).find(function (x) { return x && x.id === jid && !x.deleted; });
    var basis = "", parts = [];
    if (rows.length) {
      var inc = (d.income || []).some(function (e) { return e && !e.deleted && e.jobId === jid; });
      basis = inc ? "final" : "owed";
      rows.forEach(function (r) { parts.push({ split: r.split, field: r.field, admin: r.adminToMember, adminOverflow: r.adminOverflow }); });
    } else if (j && j.quoteId) {
      var q = (d.quotes || []).find(function (x) { return x && x.id === j.quoteId && !x.deleted; });
      if (!q || !(+(q.finalPrice || q.total) > 0)) return;
      var c = q.customerId ? (d.customers || []).find(function (x) { return x && x.id === q.customerId; }) : null;
      var e = { id: "est_" + jid, quoteId: q.id, jobId: jid, amount: +(q.finalPrice || q.total), date: j.date || q.date || "", crew: (j.crew || []).slice(),
        originator: (q.noSalesCredit ? "" : (q.originator || (c && c.soldBy))) || "", bookedAt: q.acceptedDate || q.date || "", houseAccount: false };
      e = (typeof incomeWithWeights === "function" ? incomeWithWeights([e]) : [e])[0];
      var sp = finJobSplit(e), adm = adminId ? sp.rawAdmin : 0, fs = finFieldSplit(sp.fieldBeforeAdmin + (sp.rawAdmin - adm), sp.crew, e.weights);
      basis = "estimate"; parts.push({ split: sp, field: fs.perMember, admin: adm, adminOverflow: sp.rawAdmin - adm });
    } else return;
    var per = {}, t = { amount: 0, hardCosts: 0, tax: 0, business: 0 };
    var P = function (id) { return per[id] || (per[id] = { field: 0, sales: 0, admin: 0 }); };
    parts.forEach(function (p) {
      var sp = p.split; t.amount += sp.gross; t.hardCosts += sp.passThrough; t.tax += sp.tax; t.business += sp.business + (sp.salesToBusiness || 0);
      Object.keys(p.field || {}).forEach(function (id) { P(id).field += p.field[id]; });
      if (sp.salesToOriginator > 0) P(sp.originator).sales += sp.salesToOriginator;
      if (p.admin > 0 && adminId) P(adminId).admin += p.admin;
    });
    out[jid] = { basis: basis, cents: t, per: per };
  });
  return out;
}
/* the server's way in: a child node, so nothing the app code does can touch the live process. */
function runChild(store, org, op, args, cb) {
  const cp = require("child_process");
  const child = cp.execFile(process.execPath, [__filename], { maxBuffer: 32e6, timeout: 30000 }, (err, out) => {
    if (err) return cb(err);
    let j; try { j = JSON.parse(out); } catch (e) { return cb(new Error("payrun engine: bad output")); }
    if (j && j.error) return cb(new Error(j.error));
    cb(null, j);
  });
  child.stdin.on("error", () => {});
  child.stdin.end(JSON.stringify({ store: store, org: org, op: op, args: args || {} }));
}
module.exports = { run, runChild };

if (require.main === module) {
  process.on("unhandledRejection", () => {});
  const ch = []; process.stdin.on("data", c => ch.push(c)).on("end", () => {
    let out;
    try { const p = JSON.parse(Buffer.concat(ch).toString("utf8")); out = run(p.store, p.org, p.op, p.args); }
    catch (e) { out = { error: "payrun engine: " + (e && e.message) }; }
    process.stdout.write(JSON.stringify(out), () => process.exit(0));
  });
}
