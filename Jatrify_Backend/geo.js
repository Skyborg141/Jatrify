// Locations and road routes.
// Routes come from OSRM (OpenStreetMap routing, free, no key). If it can't be
// reached, we fall back to straight-line distance x 1.35, so booking never breaks.
const OSRM_URL = (process.env.OSRM_URL || "https://router.project-osrm.org").replace(/\/$/, "");

// Jatrify operates inside this box around Dhaka city.
const DHAKA = { minLat: 23.65, maxLat: 23.95, minLng: 90.3, maxLng: 90.55 };

const num = (v) => (typeof v === "number" ? v : Number(v));
function inDhaka(p) {
  return !!p && Number.isFinite(num(p.lat)) && Number.isFinite(num(p.lng)) &&
    num(p.lat) >= DHAKA.minLat && num(p.lat) <= DHAKA.maxLat && num(p.lng) >= DHAKA.minLng && num(p.lng) <= DHAKA.maxLng;
}

// Clean up a place sent by the browser: keep only what we store.
function cleanPlace(p) {
  if (!inDhaka(p)) return null;
  const name = String(p.name || "").trim().slice(0, 120) || "Pinned location";
  return {
    name,
    area: String(p.area || "").trim().slice(0, 80),
    lat: Math.round(num(p.lat) * 1e6) / 1e6,
    lng: Math.round(num(p.lng) * 1e6) / 1e6,
    ...(p.id ? { id: String(p.id).slice(0, 40) } : {}),
  };
}

function straightKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Keep at most `max` points so routes stay small to store and send.
function thin(coords, max = 220) {
  if (coords.length <= max) return coords;
  const step = (coords.length - 1) / (max - 1);
  const out = [];
  for (let i = 0; i < max; i++) out.push(coords[Math.round(i * step)]);
  return out;
}

const cache = new Map();
// Toll roads inside Dhaka (cars only; motorbikes and CNGs aren't allowed on them)
const TOLL_ROADS = [{ match: /expressway|এক্সপ্রেসওয়ে|উড়াল মহাসড়ক/i, name: "Dhaka Elevated Expressway", fee: 80 }];
function tollsOn(route) {
  const found = [];
  for (const leg of route.legs || []) for (const st of leg.steps || []) {
    const label = `${st.name || ""} ${st.ref || ""}`;
    for (const t of TOLL_ROADS) if (st.distance > 300 && t.match.test(label) && !found.some((f) => f.name === t.name)) found.push({ name: t.name, fee: t.fee });
  }
  return found;
}

async function getRoute(points, opts = {}) {
  const key = points.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join(";") + (opts.avoidTolls ? ";notoll" : "");
  if (cache.has(key)) return cache.get(key);
  let result = null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const coords = points.map((p) => `${p.lng},${p.lat}`).join(";");
    const ask = (extra) => fetch(`${OSRM_URL}/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=true${extra}`, { signal: ctrl.signal });
    let res = await ask(opts.avoidTolls ? "&exclude=toll" : "");
    if (!res.ok && opts.avoidTolls) res = await ask(""); // routing server can't avoid tolls: use the normal route
    clearTimeout(timer);
    const data = res.ok ? await res.json() : null;
    const r = data && data.code === "Ok" && data.routes && data.routes[0];
    if (r && r.distance > 0) {
      result = {
        km: Math.round((r.distance / 1000) * 10) / 10,
        coords: thin(r.geometry.coordinates.map(([lng, lat]) => [Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5])),
        source: "road",
        tolls: tollsOn(r),
      };
    }
  } catch (e) { /* network problem: use the estimate below */ }
  if (!result) {
    let km = 0;
    for (let i = 1; i < points.length; i++) km += straightKm(points[i - 1], points[i]);
    result = { km: Math.round(km * 1.35 * 10) / 10, coords: points.map((p) => [p.lat, p.lng]), source: "estimate", tolls: [] };
  }
  if (result.source === "road") {
    cache.set(key, result);
    if (cache.size > 400) cache.delete(cache.keys().next().value);
  }
  return result;
}

module.exports = { DHAKA, inDhaka, cleanPlace, straightKm, getRoute };
