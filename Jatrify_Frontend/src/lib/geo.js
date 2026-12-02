// Address search and place helpers.
// Search uses Photon (https://photon.komoot.io), a free OpenStreetMap geocoder with no API key.
// If it can't be reached, the built-in list of popular Dhaka places still works.
import { places, placesById } from "./pricing";

const PHOTON = "https://photon.komoot.io";
export const DHAKA = { minLat: 23.65, maxLat: 23.95, minLng: 90.3, maxLng: 90.55, center: { lat: 23.7808, lng: 90.4074 } };

export const inDhaka = (p) => !!p && p.lat >= DHAKA.minLat && p.lat <= DHAKA.maxLat && p.lng >= DHAKA.minLng && p.lng <= DHAKA.maxLng;

export function kmBetween(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(toRad(b.lat - a.lat) / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(toRad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const samePlace = (a, b) => !!a && !!b && Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4;

// Popular places from our own list (instant, works offline)
export function localMatches(q, limit = 6) {
  const s = q.trim().toLowerCase();
  if (!s) return places.slice(0, limit);
  return places.filter((p) => p.name.toLowerCase().includes(s) || p.area.toLowerCase().includes(s)).slice(0, limit);
}

function fromPhoton(f) {
  const p = f.properties || {};
  const [lng, lat] = f.geometry.coordinates;
  const street = [p.housenumber, p.street].filter(Boolean).join(" ");
  const name = p.name || street || p.district || p.city;
  if (!name) return null;
  const area = [p.name && street ? street : null, p.district || p.locality, p.city && p.city !== name ? p.city : null].filter(Boolean).slice(0, 2).join(", ");
  return { name, area: area || "Dhaka", lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
}

const bbox = `${DHAKA.minLng},${DHAKA.minLat},${DHAKA.maxLng},${DHAKA.maxLat}`;

export async function searchPlaces(q, signal) {
  const url = `${PHOTON}/api/?q=${encodeURIComponent(q)}&limit=8&lang=en&lat=${DHAKA.center.lat}&lon=${DHAKA.center.lng}&bbox=${bbox}`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error("search failed");
  const data = await res.json();
  const out = [];
  for (const f of data.features || []) {
    const p = fromPhoton(f);
    if (p && inDhaka(p) && !out.some((o) => o.name === p.name && kmBetween(o, p) < 0.3)) out.push(p);
  }
  return out;
}

// Name for a GPS position: the nearest address, or the closest popular place.
export async function describePoint(lat, lng) {
  try {
    const res = await fetch(`${PHOTON}/reverse?lat=${lat}&lon=${lng}&lang=en`);
    const data = await res.json();
    const p = data.features && data.features[0] && fromPhoton(data.features[0]);
    if (p) return { ...p, lat, lng };
  } catch { /* fall through */ }
  const near = places.reduce((best, p) => (kmBetween({ lat, lng }, p) < kmBetween({ lat, lng }, best) ? p : best), places[0]);
  return { name: `Near ${near.name}`, area: near.area, lat, lng };
}

export function currentPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error("Location isn't available in this browser.")); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => reject(new Error("Couldn't get your location. Check that location access is allowed.")),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });
}

// Places in URLs: a popular place by id ("gulshan1"), anything else as "lat,lng,name".
export function encodePlace(p) {
  if (!p) return "";
  if (p.id && placesById[p.id]) return p.id;
  return `${p.lat.toFixed(5)},${p.lng.toFixed(5)},${p.name}`;
}
export function decodePlace(s) {
  if (!s) return null;
  if (placesById[s]) return { ...placesById[s] };
  const m = s.match(/^(-?[\d.]+),(-?[\d.]+),(.*)$/);
  if (!m) return null;
  const p = { lat: Number(m[1]), lng: Number(m[2]), name: m[3] || "Pinned location", area: "" };
  return inDhaka(p) ? p : null;
}

// Google Maps turn-by-turn directions for drivers
export function directionsUrl(to, via = []) {
  const wp = via.length ? `&waypoints=${via.map((p) => `${p.lat},${p.lng}`).join("|")}` : "";
  return `https://www.google.com/maps/dir/?api=1&destination=${to.lat},${to.lng}${wp}&travelmode=driving`;
}
