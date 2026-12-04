// Emailed trip receipts through Resend (resend.com, free tier). Off unless RESEND_API_KEY is set.
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const tk = (n) => `৳${Number(n || 0).toLocaleString("en-IN")}`;

function receiptHtml(ride) {
  const row = (a, b, style = "") => `<tr><td style="padding:6px 0;color:#555;${style}">${a}</td><td style="padding:6px 0;text-align:right;${style}">${b}</td></tr>`;
  const first = ride.mode === "rental" ? `${esc(ride.typeName)} · ${ride.hours}-hour rental` : `${esc(ride.typeName)} · ${ride.km} km${ride.mode === "parcel" ? " · parcel" : ""}`;
  const lines = [row(first, tk(ride.baseFare != null ? ride.baseFare : ride.gross))];
  if (ride.surge > 1) lines.push(row(`Busy-time price (${ride.surge}×)`, `+${tk(Math.round(ride.baseFare * ride.surge) - ride.baseFare)}`));
  if (ride.stopFee) lines.push(row("Extra stops", `+${tk(ride.stopFee)}`));
  if (ride.waitFee) lines.push(row("Waiting time", `+${tk(ride.waitFee)}`));
  if (ride.overtimeFee) lines.push(row(`Extra time (${ride.overtimeMin} min)`, `+${tk(ride.overtimeFee)}`));
  if (ride.previousFee) lines.push(row("Fee from a previous trip", `+${tk(ride.previousFee)}`));
  if (ride.discount) lines.push(row(`Promo ${esc(ride.promoCode)}`, `−${tk(ride.discount)}`));
  if (ride.creditUsed) lines.push(row("Jatrify credit", `−${tk(ride.creditUsed)}`));
  lines.push(row("<b>Total</b>", `<b>${tk(ride.fare)}</b>`, "border-top:1px solid #ddd;"));
  return `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#111">
  <div style="background:#0a0a0b;color:#f5c542;padding:18px 22px;font-size:20px;font-weight:bold">Jatrify</div>
  <div style="padding:22px">
    <p style="font-size:16px">Thanks for riding, ${esc(String(ride.riderName || "").split(" ")[0])}!</p>
    <p style="color:#555">${esc(ride.pickup.name)}${ride.mode === "rental" ? "" : ` → ${esc(ride.dropoff.name)}`}<br>${new Date(ride.completedAt || Date.now()).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" })}<br>Driver: ${esc(ride.driverName)} · ${esc(ride.vehicle && ride.vehicle.plate)}</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px">${lines.join("")}</table>
    <p style="color:#555;font-size:13px">Paid with ${ride.paymentMethod === "bkash" ? `bKash${ride.transactionId ? ` (${esc(ride.transactionId)})` : ""}` : "cash"}.</p>
    <p style="color:#999;font-size:12px">Jatrify is a portfolio project. No real money was charged.</p>
  </div></div>`;
}

async function sendReceipt(ride, to) {
  const key = process.env.RESEND_API_KEY;
  if (!key || !to) return false;
  try {
    const res = await fetch(process.env.RESEND_URL || "https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.RECEIPT_FROM || "Jatrify <onboarding@resend.dev>",
        to: [to],
        subject: ride.mode === "rental" ? `Your Jatrify receipt: ${ride.hours}-hour rental` : `Your Jatrify receipt: ${ride.pickup.name} → ${ride.dropoff.name}`,
        html: receiptHtml(ride),
      }),
    });
    return res.ok;
  } catch (e) { return false; }
}

// Any other email (e.g. trip shared with a trusted contact). Off unless RESEND_API_KEY is set.
async function sendEmail(to, subject, html) {
  const key = process.env.RESEND_API_KEY;
  if (!key || !to) return false;
  try {
    const res = await fetch(process.env.RESEND_URL || "https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.RECEIPT_FROM || "Jatrify <onboarding@resend.dev>", to: [to], subject, html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#111">${html}</div>` }),
    });
    return res.ok;
  } catch (e) { return false; }
}

module.exports = { sendReceipt, sendEmail, receiptHtml };
