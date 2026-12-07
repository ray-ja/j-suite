/* job-splits.js — who gets what from a job, for the spin-off screens (Ray 12/7: "show individual people how much they're
   getting paid from the job"). The numbers come from the main app's own engine (payrun-engine.js op "jobs", run in a
   child), never re-derived here. Memoised per store fingerprint, so a screen refresh with nothing changed is free.
   Failure → {} (the screens just show no pay line). */
const crypto = require("crypto"), ENGINE = require("./payrun-engine.js");
const memo = new Map();   // fingerprint → Promise<{jobId: split}>
function fingerprint(store, org, ids) {
  const s = store[org] || {}, h = crypto.createHash("sha1");
  ["income", "jobs", "quotes", "customers", "timeclock", "expenses", "jobExpenses", "jobMaterials", "receipts", "docs"].forEach(k => h.update(k + JSON.stringify(s[k] || [])));
  h.update(JSON.stringify((store.users || []).filter(u => u && u.kind !== "membership").map(u => u.id + (u.updatedAt || 0))));
  return h.update(ids.join(",")).digest("hex");
}
function jobSplits(store, org, jobIds, cb) {
  const ids = Array.from(new Set((jobIds || []).filter(Boolean))).sort();
  if (!ids.length) return cb({});
  const k = org + ":" + fingerprint(store, org, ids);
  if (!memo.has(k)) {
    if (memo.size > 50) memo.clear();
    memo.set(k, new Promise(res => ENGINE.runChild(store, org, "jobs", { jobIds: ids }, (e, r) => { if (e) memo.delete(k); res(e ? {} : (r || {})); })));
  }
  memo.get(k).then(cb, () => cb({}));
}
const D = c => Math.round(c || 0) / 100;
/* the viewer's own share only (crew never see anyone else's, nor the business's) */
function myPay(split, userId) {
  if (!split || !split.per || !split.per[userId]) return null;
  const p = split.per[userId], amt = D(p.field + p.sales + p.admin);
  const note = { estimate: "Estimate from the booked price and crew. Final once the job is done.", owed: "Earned: the job is done. Paid out on the next payout run.", final: "The customer has paid. Paid out on the next payout run." }[split.basis] || "";
  return { amount: amt, basis: split.basis, note: note };
}
/* the whole split, owner/admin only */
function payouts(split, nameOf) {
  if (!split) return null;
  const rows = [];
  Object.keys(split.per || {}).forEach(id => { const p = split.per[id], n = nameOf(id) || id;
    if (p.field) rows.push({ id: id, name: n, role: "field", amount: D(p.field) });
    if (p.sales) rows.push({ id: id, name: n, role: "sales", amount: D(p.sales) });
    if (p.admin) rows.push({ id: id, name: n, role: "admin", amount: D(p.admin) }); });
  const c = split.cents || {};
  return { basis: split.basis, total: D(c.amount), hardCosts: D(c.hardCosts), tax: D(c.tax), business: D(c.business), people: rows };
}
module.exports = { jobSplits, myPay, payouts };
