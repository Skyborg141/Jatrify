// Where the car is and how long until it arrives.
// Uses the driver's live GPS when their phone is sharing it; otherwise moves the car
// along the route based on the trip's timings.
import { kmBetween } from "./geo";

const minutesSince = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / 60000 : 0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const CITY_KMH = 18;

export function routePath(ride) {
  if (ride.route && ride.route.coords && ride.route.coords.length > 1) return ride.route.coords;
  return [ride.pickup, ...(ride.stops || []), ride.dropoff].map((p) => [p.lat, p.lng]);
}

// Share of the route (0..1) closest to a point
function fractionAlong(path, pt) {
  let best = 0;
  let bestD = Infinity;
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + kmBetween({ lat: path[i - 1][0], lng: path[i - 1][1] }, { lat: path[i][0], lng: path[i][1] }));
  for (let i = 0; i < path.length; i++) {
    const d = kmBetween({ lat: path[i][0], lng: path[i][1] }, pt);
    if (d < bestD) { bestD = d; best = i; }
  }
  return cum[cum.length - 1] ? cum[best] / cum[cum.length - 1] : 0;
}

export function carState(ride) {
  const live = ride.driverLocation || null;
  if (ride.status === "accepted") {
    if (live) {
      const km = kmBetween(live, ride.pickup) * 1.35;
      return { car: { lat: live.lat, lng: live.lng, heading: live.heading }, eta: Math.max(1, Math.ceil((km / CITY_KMH) * 60)), live: true, progress: null };
    }
    const total = ride.pickupEta || 4;
    const t = clamp(minutesSince(ride.acceptedAt) / total, 0, 0.96);
    const start = ride.driverStart || { lat: ride.pickup.lat + 0.011, lng: ride.pickup.lng + 0.011 };
    const car = { lat: start.lat + (ride.pickup.lat - start.lat) * t, lng: start.lng + (ride.pickup.lng - start.lng) * t };
    const heading = (Math.atan2(ride.pickup.lng - start.lng, ride.pickup.lat - start.lat) * 180) / Math.PI;
    return { car: { ...car, heading }, eta: Math.max(1, Math.ceil(total - minutesSince(ride.acceptedAt))), live: false, progress: null };
  }
  if (ride.status === "ongoing") {
    if (live) {
      const f = fractionAlong(routePath(ride), live);
      return { car: { lat: live.lat, lng: live.lng, heading: live.heading }, progress: f, eta: Math.max(1, Math.ceil(ride.minutes * (1 - f))), live: true };
    }
    const f = clamp(minutesSince(ride.startedAt) / ride.minutes, 0, 0.97);
    return { car: null, progress: f, eta: Math.max(1, Math.ceil(ride.minutes - minutesSince(ride.startedAt))), live: false };
  }
  if (ride.status === "completed") return { car: null, progress: 1, eta: 0, live: false };
  return { car: null, progress: null, eta: null, live: false };
}

// Map markers for a trip: pickup, numbered stops, drop-off (+ the car)
export function tripPoints(trip, car) {
  const pts = [];
  if (trip.pickup) pts.push({ ...trip.pickup, kind: "pickup" });
  (trip.stops || []).forEach((s, i) => s && pts.push({ ...s, kind: "stop", label: String(i + 1) }));
  if (trip.dropoff) pts.push({ ...trip.dropoff, kind: "dropoff" });
  if (car) pts.push({ ...car, kind: "car" });
  return pts;
}
