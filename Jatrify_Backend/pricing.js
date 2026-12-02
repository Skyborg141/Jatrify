// Fare rules. The frontend shows the numbers this file produces (via /quote),
// so the price a rider sees is the price the server charges.
const data = require("./data.json");
const { straightKm } = require("./geo");

const placesById = Object.fromEntries(data.places.map((p) => [p.id, p]));
const typesById = Object.fromEntries(data.rideTypes.map((t) => [t.id, t]));

const STOP_FEE = 20; // per extra stop
const STOP_MINUTES = 3; // waiting time added per stop
const MAX_STOPS = 2;
const MAX_SURGE = 2;

// Dhaka rush hours: Sunday–Thursday, 8:00–10:30 and 17:00–20:30 (Bangladesh time, UTC+6).
function isRushHour(date = new Date()) {
  const d = new Date(date.getTime() + 6 * 3600 * 1000);
  const day = d.getUTCDay(); // 0 Sun … 5 Fri, 6 Sat
  if (day === 5 || day === 6) return false;
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return (m >= 480 && m < 630) || (m >= 1020 && m < 1230);
}

// Surge multiplier for one ride type.
// waiting: open requests for this type, free: online drivers without a trip, online: all online drivers.
function surgeFor({ rush, waiting = 0, free = 0, online = 0 }) {
  let demand = 1;
  if (online > 0 && free === 0) demand = Math.min(1.6, 1.3 + 0.1 * waiting);
  else if (waiting > free) demand = Math.min(1.6, 1 + 0.15 * (waiting - free));
  const m = Math.min(MAX_SURGE, (rush ? 1.2 : 1) * demand);
  const rounded = Math.round(m * 10) / 10;
  return rounded < 1.05 ? 1 : rounded;
}

function surgeReason(surge, rush) {
  if (surge <= 1) return null;
  return rush ? "Rush hour in Dhaka" : "High demand right now";
}

function quote(typeId, km, { surge = 1, stops = 0 } = {}) {
  const t = typesById[typeId];
  if (!t || km == null) return null;
  const baseFare = Math.max(t.min, Math.round(t.base + t.perKm * km));
  const stopFee = STOP_FEE * stops;
  const fare = Math.round(baseFare * surge) + stopFee;
  const minutes = Math.max(5, Math.round((km / t.speedKmh) * 60) + STOP_MINUTES * stops);
  return { type: t.id, name: t.name, seats: t.seats, km, minutes, baseFare, surge, stopFee, fare };
}

// Older code paths: distance between two of the built-in places.
function tripDistanceKm(fromId, toId) {
  const a = placesById[fromId];
  const b = placesById[toId];
  if (!a || !b) return null;
  return Math.round(straightKm(a, b) * 1.35 * 10) / 10;
}

module.exports = { data, placesById, typesById, quote, surgeFor, surgeReason, isRushHour, tripDistanceKm, STOP_FEE, MAX_STOPS };
