// Checks the Firebase login token the website sends with each request.
// Firebase signs these tokens with Google's keys; we verify the signature with Node's
// built-in crypto, so no extra package or service account is needed.
const crypto = require("crypto");

const PROJECT = process.env.FIREBASE_PROJECT_ID || "jatrify";
const CERTS_URL = process.env.FIREBASE_CERTS_URL || "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
// Local demo/testing only: accept simple unsigned tokens. Never active with a real database.
const DEV_TOKENS = process.env.AUTH_DEV_TOKENS === "1" && process.env.USE_MEMORY_DB === "1" && !process.env.MONGODB_URI;

let certs = {};
let certsUntil = 0;
async function googleCerts(force = false) {
  if (!force && Date.now() < certsUntil) return certs;
  const res = await fetch(CERTS_URL);
  if (!res.ok) throw new Error("Couldn't load Google's signing keys");
  certs = await res.json();
  const age = /max-age=(\d+)/.exec(res.headers.get("cache-control") || "");
  certsUntil = Date.now() + (age ? Number(age[1]) * 1000 : 3600 * 1000);
  return certs;
}

const part = (s) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));

async function verifyIdToken(token) {
  if (DEV_TOKENS && token.startsWith("dev.")) {
    const p = part(token.slice(4));
    return { email: String(p.email || "").toLowerCase(), emailVerified: p.email_verified !== false, uid: p.email, provider: p.provider || "password" };
  }
  const [h, p, sig] = String(token).split(".");
  if (!h || !p || !sig) throw new Error("malformed");
  const header = part(h);
  const payload = part(p);
  if (header.alg !== "RS256" || !header.kid) throw new Error("bad header");
  let pem = (await googleCerts())[header.kid];
  if (!pem) pem = (await googleCerts(true))[header.kid]; // keys rotate
  if (!pem) throw new Error("unknown key");
  const ok = crypto.verify("RSA-SHA256", Buffer.from(`${h}.${p}`), crypto.createPublicKey(pem), Buffer.from(sig, "base64url"));
  if (!ok) throw new Error("bad signature");
  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== PROJECT || payload.iss !== `https://securetoken.google.com/${PROJECT}`) throw new Error("wrong project");
  if (!payload.sub || payload.exp < now - 30 || payload.iat > now + 300) throw new Error("expired");
  if (!payload.email) throw new Error("no email");
  return {
    email: String(payload.email).toLowerCase(),
    emailVerified: !!payload.email_verified,
    uid: payload.sub,
    provider: (payload.firebase && payload.firebase.sign_in_provider) || "",
  };
}

module.exports = { verifyIdToken, DEV_TOKENS };
