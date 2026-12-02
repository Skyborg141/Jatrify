// Fare and distance rules, shared with the backend (Jatrify_Backend/pricing.js).
import data from "./data.json";

export const places = data.places;
export const rideTypes = data.rideTypes;
export const placesById = Object.fromEntries(places.map((p) => [p.id, p]));
export const typesById = Object.fromEntries(rideTypes.map((t) => [t.id, t]));

function straightKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function tripDistanceKm(fromId, toId) {
  const a = placesById[fromId];
  const b = placesById[toId];
  if (!a || !b) return null;
  return Math.round(straightKm(a, b) * 1.35 * 10) / 10;
}

export function quote(typeId, km) {
  const t = typesById[typeId];
  if (!t || km == null) return null;
  const fare = Math.max(t.min, Math.round(t.base + t.perKm * km));
  const minutes = Math.max(5, Math.round((km / t.speedKmh) * 60));
  return { type: t.id, name: t.name, seats: t.seats, fare, minutes, km };
}

// Nearest known place to a GPS position (used by "Use my location")
export function nearestPlace(lat, lng) {
  let best = null;
  let bestD = Infinity;
  for (const p of places) {
    const d = straightKm({ lat, lng }, p);
    if (d < bestD) { bestD = d; best = p; }
  }
  return { place: best, km: bestD };
}
