/* obx-card-cash-tests.js — Ray's obx (junk + yard) payment rules, server side. Pure node, Stripe stubbed.
   1) every Stripe Payment Link the server mints for obx is pinned to card (never ACH); jam keeps dashboard defaults.
   2) the cash-discount line: obx = "Paying cash?" (no checks), price rounded to the whole dollar; others unchanged.
   Run: node obx-card-cash-tests.js → 0 failed. */
const S = require("./sync-server"); const IB = require("./js/193-invoice-builder.js"); let n = 0, f = 0;
const ok = (c, m) => { n++; if (!c) { f++; console.log("FAIL", m); } };
const PMT = "payment_method_types[0]";

/* payLinkForm */
ok(S.payLinkForm("obx", { a: "1" })[PMT] === "card", "obx link form pinned to card");
ok(!(PMT in S.payLinkForm("jam", { a: "1" })), "jam link form left to dashboard defaults");
ok(!(PMT in S.payLinkForm("", { a: "1" })), "no org → untouched");

/* stubbed Stripe: capture every payment_links form; the link call fails so nothing is cached/saved to data.json */
let seen = [];
S.__stripeTest({ keyFor: () => "rk_test_stub", call: (key, path, form, cb) => {
  if (path === "/v1/prices") return cb(200, { id: "price_x" });
  if (path === "/v1/payment_links") { seen.push(form); return cb(500, { error: { message: "stub" } }); }
  cb(200, {});
} });
const scope = { key: "inv_q1", remainingCents: 30000 };
["obx", "jam"].forEach(org => {
  seen = []; let got = null;
  S.invEnsureScopeLink({ [org]: { payLinks: [] } }, org, scope, "Invoice", "https://fallback", (r) => { got = r; });
  ok(seen.length === 1, org + ": invEnsureScopeLink minted one link");
  ok(org === "obx" ? seen[0][PMT] === "card" : !(PMT in seen[0]), org + ": invEnsureScopeLink payment_method_types " + (org === "obx" ? "= card" : "unset"));
  ok(got && got.url === "https://fallback", org + ": falls back to the invoice's own link on a Stripe failure");
  seen = [];
  const q = { id: "q1", customerId: "c1", total: 300, plan: { installments: [{ n: 1, cents: 10000 }, { n: 2, cents: 20000 }] } };
  S.ppMintLink({ [org]: { customers: [{ id: "c1", name: "Pat" }], quotes: [q] } }, org, q, q.plan.installments[0], () => {});
  ok(seen.length === 1 && (org === "obx" ? seen[0][PMT] === "card" : !(PMT in seen[0])), org + ": payplan installment link payment_method_types " + (org === "obx" ? "= card" : "unset"));
});
S.__stripeTest(null);

/* cash line helper */
ok(IB.invCashLine("obx", 300, 3) === "💵 Paying cash? Save 3%: $291 (you save $9)", "obx 300 → $291, save $9: " + IB.invCashLine("obx", 300, 3));
ok(IB.invCashLine("obx", 412.5, 3) === "💵 Paying cash? Save 3%: $400 (you save $12.50)", "obx rounds to nearest dollar, save = due − rounded: " + IB.invCashLine("obx", 412.5, 3));
ok(IB.invCashLine("obx", 10, 3) === "", "obx: rounding eats the discount → no line");
ok(IB.invCashLine("obx", 300, 0) === "", "no discount → no line");
ok(IB.invCashLine("jam", 300, 3, (x) => "$" + x.toFixed(2)) === "💵 Paying cash or check? Save 3% — $291.00 (you save $9.00)", "jam keeps cash-or-check + cents");

/* hosted /i/ page */
ok(S.bizOrgOf(S.pubBizOf({}, "obx", { items: [{ name: "Yard cleanup" }] })) === "obx" && S.bizOrgOf(S.JUNK_BIZ) === "obx" && S.bizOrgOf(S.pubBizOf({}, "jam", {})) === "jam", "bizOrgOf maps obx, junk, jam");
const cust = { name: "Pat" };
const q = { id: "q1", invoiceNo: "INV-1", date: "2026-12-01", invoiced: true, total: 300, items: [{ name: "Yard cleanup", qty: 1, price: 300 }], paymentLink: "https://buy.stripe.com/abc" };
const hObx = S.renderInvoicePage(S.pubBizOf({}, "obx", q), cust, q);
ok(hObx.indexOf("Paying cash? Save 3%: $291 (you save $9)") >= 0 && hObx.indexOf("cash or check") < 0, "obx hosted page: cash-only whole-dollar line");
const qj = Object.assign({}, q, { kind: "junk" });
ok(S.renderInvoicePage(S.pubBizOf({}, "obx", qj), cust, qj).indexOf("Paying cash? Save 3%: $291") >= 0, "junk hosted page: cash-only whole-dollar line");
const hJam = S.renderInvoicePage(S.pubBizOf({}, "jam", q), cust, q);
ok(hJam.indexOf("Paying cash or check? Save 3% — $291.00 (you save $9.00)") >= 0, "jam hosted page unchanged");

console.log(n - f + "/" + n + " passed, " + f + " failed"); process.exit(f ? 1 : 0);
