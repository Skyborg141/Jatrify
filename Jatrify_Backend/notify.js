// Notifications: saved for the in-app bell, and sent as phone/desktop push.
// Push uses the standard Web Push protocol with VAPID keys made on first start and
// kept in the database, so there's nothing to set up. Pushes carry no data: the
// app's service worker fetches the message text from /push/inbox when woken.
const crypto = require("crypto");

let db = null;
let vapid = null;

async function initPush(database) {
  db = database;
  const settings = db.collection("settings");
  let row = await settings.findOne({ key: "vapid" });
  if (!row) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const jwk = publicKey.export({ format: "jwk" });
    const raw = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
    row = { key: "vapid", publicKey: raw.toString("base64url"), privateKey: privateKey.export({ format: "pem", type: "pkcs8" }), createdAt: new Date().toISOString() };
    await settings.insertOne(row);
  }
  vapid = { publicKey: row.publicKey, key: crypto.createPrivateKey(row.privateKey) };
}

const pushPublicKey = () => (vapid ? vapid.publicKey : null);

function vapidHeader(endpoint) {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const h = b({ typ: "JWT", alg: "ES256" });
  const p = b({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: process.env.VAPID_CONTACT || "mailto:support@jatrify.app" });
  const sig = crypto.sign("SHA256", Buffer.from(`${h}.${p}`), { key: vapid.key, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `vapid t=${h}.${p}.${sig}, k=${vapid.publicKey}`;
}

async function sendPush(sub) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: { Authorization: vapidHeader(sub.endpoint), TTL: "300", Urgency: "high", "Content-Length": "0" },
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (res.status === 404 || res.status === 410) await db.collection("pushSubs").deleteOne({ endpoint: sub.endpoint });
  } catch (e) { /* offline: the in-app bell still shows it */ }
}

// notify("a@b.com", { title, body, url }) or notify([...emails], {...})
async function notify(to, { title, body = "", url = "/dashboard", tag = null }) {
  if (!db || !to) return;
  for (const addr of (Array.isArray(to) ? to : [to]).filter(Boolean)) {
    await db.collection("notifications").insertOne({ email: addr, title, body, url, tag, read: false, createdAt: new Date().toISOString() });
    if (!vapid) continue;
    const subs = await db.collection("pushSubs").find({ email: addr }).limit(10).toArray();
    subs.forEach((s) => { sendPush(s); });
  }
}

module.exports = { initPush, notify, pushPublicKey, vapidHeader };
