// Small wrapper around fetch for the Jatrify backend.
// The backend address comes from VITE_API_URL (set on Vercel); local dev uses port 5000.
const BASE = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code; // e.g. "price_changed", "promo_invalid"
  }
}

export const API_BASE = BASE;

// The signed-in user's Firebase login token is sent with every request so the
// server knows who is asking. AuthProvider plugs in the function that gets it.
let getToken = async () => null;
export function setTokenGetter(fn) { getToken = fn; }

export async function api(path, { method = "GET", body } = {}, retried = false) {
  let res;
  const token = await getToken(false).catch(() => null);
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("Can't reach the Jatrify server. It may be waking up, so try again in a few seconds.", 0);
  }
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  // An expired token: get a fresh one and try once more
  if (res.status === 401 && data && data.code === "auth_invalid" && !retried) {
    await getToken(true).catch(() => null);
    return api(path, { method, body }, true);
  }
  if (!res.ok) throw new ApiError((data && data.error) || `Request failed (${res.status})`, res.status, data && data.code);
  return data;
}

export const enc = encodeURIComponent;
