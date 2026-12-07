/* OBX Junk Co. — "Send to customer" on the job screen (Ray 2026-12-07: payment + review links right there, easy to copy
   and send). Interface only: the texts and links come from the server (job.send); an empty string means "not available
   yet", so that row is hidden. Sending is logged ("sent_invoice" / "sent_review") so Ray can see it went out. */
function jkSendHTML(j) {
  var s = j.send || {}, rows = [];
  if (s.invoiceUrl && s.invoiceText) rows.push(["invoice", "💳 Invoice", s.invoiceText]);
  if (s.reviewUrl && s.reviewText) rows.push(["review", "⭐ Review request", s.reviewText]);
  if (!rows.length) return "";
  var sent = (j.state && j.state.sent) || {}, h = '<h2>Send to customer</h2><div class="card">';
  rows.forEach(function (r) {
    var done = sent[r[0]];
    h += '<div style="padding:8px 0;border-bottom:1px solid var(--line)"><div class="row"><span class="grow" style="font-weight:700">' + r[1] + '</span>' +
      (done ? '<span class="chip ok">Sent ' + jkEsc(jkTime(done.ts)) + (done.by ? " · " + jkEsc(done.by) : "") + '</span>' : "") + '</div>' +
      '<div class="muted small" style="margin:6px 0;white-space:pre-wrap;word-break:break-word">' + jkEsc(r[2]) + '</div>' +
      '<div class="row"><button class="btn ' + (done ? "ghost" : "acc") + ' grow" onclick="jkSendGo(\'' + r[0] + '\')">' + (done ? "Send again" : "Send") + '</button>' +
      '<button class="btn ghost grow" onclick="jkSendCopy(\'' + r[0] + '\')">Copy</button></div></div>';
  });
  return h + '</div>';
}
function jkSendText(kind) { var j = jkJob(), s = (j && j.send) || {}; return kind === "invoice" ? s.invoiceText : s.reviewText; }
function jkSendLog(kind) { return jkDo({ act: kind === "invoice" ? "sent_invoice" : "sent_review" }).catch(function () {}); }
/* text it: the customer's phone → the SMS app with the message filled in; no phone → the share sheet; neither → copy */
function jkSendGo(kind) {
  var j = jkJob(), t = jkSendText(kind); if (!j || !t) return;
  var tel = String(j.phone || "").replace(/[^\d+]/g, "");
  if (tel) { window.location.href = "sms:" + tel + "?&body=" + encodeURIComponent(t); return jkSendLog(kind); }
  if (navigator.share) return navigator.share({ text: t }).then(function () { jkSendLog(kind); }, function () {});
  jkSendCopy(kind);
}
function jkSendCopy(kind) {
  var t = jkSendText(kind); if (!t) return;
  var ok = function () { JK.msg = "Sent to clipboard: paste it into a text."; jkSendLog(kind); jkRender(); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, function () { prompt("Copy this:", t); jkSendLog(kind); });
  else { prompt("Copy this:", t); jkSendLog(kind); }
}
