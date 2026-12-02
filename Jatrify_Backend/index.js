// Jatrify API: riders, drivers, fleet owners and admins.
try { require("dotenv").config(); } catch (e) { /* dotenv is optional; hosts set env vars directly */ }

const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const { connect, ObjectId } = require("./db");
const { placesById, typesById, quote, surgeFor, surgeReason, isRushHour, MAX_STOPS } = require("./pricing");
const { inDhaka, cleanPlace, straightKm, getRoute } = require("./geo");

const app = express();
const port = process.env.PORT || 5000;
app.use(cors());
app.use(express.json({ limit: "200kb" }));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
// Value of the "security" field that switches an admin account on (set ADMIN_CODE on the server)
const ADMIN_CODE = process.env.ADMIN_CODE || "adminTrueForJatrify";
const ACTIVE_RIDE = ["requested", "accepted", "ongoing"];
const ROLES = ["rider", "driver", "owner"];
const now = () => new Date().toISOString();
const email = (v) => String(v || "").trim().toLowerCase();

class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
const fail = (status, message, code) => { throw new HttpError(status, message, code); };
const route = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((err) => {
    if (!(err instanceof HttpError)) console.error(err);
    res.status(err.status || 500).json({ error: err.status ? err.message : "Something went wrong on the server.", ...(err.code ? { code: err.code } : {}) });
  });
const toId = (id) => {
  if (!ObjectId.isValid(id)) fail(400, "Invalid id.");
  return new ObjectId(id);
};

// Older Taxi Bhai accounts used other role names, or none at all (Google sign-ins).
// Anything unrecognised becomes null, and the app then asks the user to choose a role.
const LEGACY_ROLES = { passenger: "rider", user: "rider", customer: "rider" };
const normaliseRole = (r) => {
  const v = LEGACY_ROLES[r] || r;
  return ROLES.includes(v) || v === "admin" ? v : null;
};
const isAdmin = (u) => !!u && u.role === "admin" && u.security === ADMIN_CODE;
const publicUser = (u) => ({
  _id: u._id,
  email: u.email,
  name: u.name || "",
  role: normaliseRole(u.role),
  isAdmin: isAdmin(u),
  phone: u.phone || u.phonenumber || "",
  location: u.location || "",
  photo: u.photo || "",
  online: !!u.online,
  savedPlaces: Array.isArray(u.savedPlaces) ? u.savedPlaces : [],
  createdAt: u.createdAt || null,
});

let db;
const col = (name) => db.collection(name);

async function getUser(addr) {
  const u = await col("users").findOne({ email: email(addr) });
  if (!u) fail(404, "Account not found. Please sign up first.");
  return u;
}
async function requireRole(addr, role) {
  const u = await getUser(addr);
  if (role === "admin" ? !isAdmin(u) : normaliseRole(u.role) !== role) fail(403, `Only ${role}s can do this.`);
  return u;
}
async function driverVehicle(driverEmail) {
  return col("vehicles").findOne({ driverEmail: email(driverEmail), status: "approved" });
}
async function driverBusy(driverEmail) {
  return col("rides").findOne({ driverEmail: email(driverEmail), status: { $in: ["accepted", "ongoing"] } });
}
const round1 = (n) => Math.round(n * 10) / 10;
// A location counts as live if the driver's phone sent it in the last 2 minutes.
const isFresh = (loc, ms = 2 * 60 * 1000) => !!loc && Date.now() - new Date(loc.at).getTime() < ms;

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------
app.get("/", (req, res) => res.send("Jatrify server is running"));

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
app.post("/users", route(async (req, res) => {
  const b = req.body || {};
  const addr = email(b.email);
  if (!addr) fail(400, "Email is required.");
  const existing = await col("users").findOne({ email: addr });
  if (existing && normaliseRole(existing.role)) return res.json(publicUser(existing));
  const role = normaliseRole(b.role);
  if (!ROLES.includes(role)) fail(400, "Choose whether you want to ride, drive or manage a fleet.");
  const name = String(b.name || "").trim();
  if (!name) fail(400, "Name is required.");
  if (existing) {
    // An older account without a usable role: finish setting it up.
    const set = { name, role, phone: String(b.phone || existing.phone || "").trim(), location: String(b.location || existing.location || "Dhaka").trim(), online: false };
    if (typeof b.photo === "string" && b.photo.trim()) set.photo = b.photo.trim();
    await col("users").updateOne({ _id: existing._id }, { $set: set });
    return res.json(publicUser({ ...existing, ...set }));
  }
  const doc = {
    email: addr, name, role,
    phone: String(b.phone || "").trim(),
    location: String(b.location || "Dhaka").trim(),
    photo: String(b.photo || "").trim(),
    online: false,
    createdAt: now(),
  };
  const r = await col("users").insertOne(doc);
  res.status(201).json(publicUser({ ...doc, _id: r.insertedId }));
}));

app.get("/users/:email", route(async (req, res) => {
  const u = await col("users").findOne({ email: email(req.params.email) });
  if (!u) return res.status(404).json({ error: "not_found" });
  res.json(publicUser(u));
}));

app.patch("/users/:email", route(async (req, res) => {
  const u = await getUser(req.params.email);
  const set = {};
  for (const k of ["name", "phone", "location", "photo"]) {
    if (typeof req.body[k] === "string") set[k] = req.body[k].trim();
  }
  if (set.name === "") fail(400, "Name cannot be empty.");
  await col("users").updateOne({ _id: u._id }, { $set: set });
  res.json(publicUser({ ...u, ...set }));
}));

// Saved places (Home, Work, …), shown first when searching
app.put("/users/:email/places", route(async (req, res) => {
  const u = await getUser(req.params.email);
  const list = Array.isArray(req.body.places) ? req.body.places : fail(400, "Send a list of places.");
  if (list.length > 6) fail(400, "You can save up to 6 places.");
  const places = list.map((p) => {
    const c = cleanPlace(p);
    if (!c) fail(400, "Saved places must be inside Dhaka.");
    return { ...c, label: String(p.label || "").trim().slice(0, 24) || "Saved place" };
  });
  await col("users").updateOne({ _id: u._id }, { $set: { savedPlaces: places } });
  res.json(publicUser({ ...u, savedPlaces: places }));
}));

app.get("/admin/users", route(async (req, res) => {
  await requireRole(req.query.admin, "admin");
  const users = await col("users").find({}).sort({ createdAt: -1 }).limit(500).toArray();
  res.json(users.map(publicUser));
}));

// ---------------------------------------------------------------------------
// Vehicles (fleet owners add them, admins approve them)
// ---------------------------------------------------------------------------
app.post("/vehicles", route(async (req, res) => {
  const b = req.body || {};
  const owner = await requireRole(b.ownerEmail, "owner");
  if (!typesById[b.type]) fail(400, "Choose a valid vehicle type.");
  const plate = String(b.plate || "").trim().toUpperCase();
  const model = String(b.model || "").trim();
  if (!plate || !model) fail(400, "Model and registration number are required.");
  if (await col("vehicles").findOne({ plate })) fail(409, "A vehicle with this registration number already exists.");
  const doc = {
    ownerEmail: owner.email, ownerName: owner.name, type: b.type, model, plate,
    color: String(b.color || "").trim(), year: Number(b.year) || null,
    seats: typesById[b.type].seats, status: "pending", createdAt: now(),
  };
  const r = await col("vehicles").insertOne(doc);
  res.status(201).json({ ...doc, _id: r.insertedId });
}));

app.get("/vehicles", route(async (req, res) => {
  let q;
  if (req.query.owner) q = { ownerEmail: email(req.query.owner) };
  else if (req.query.available) q = { status: "approved", driverEmail: { $exists: false } };
  else if (req.query.admin) {
    await requireRole(req.query.admin, "admin");
    q = req.query.status ? { status: req.query.status } : {};
  } else fail(400, "Missing filter.");
  if (req.query.type) q.type = req.query.type;
  res.json(await col("vehicles").find(q).sort({ createdAt: -1 }).limit(300).toArray());
}));

app.patch("/vehicles/:id/review", route(async (req, res) => {
  await requireRole(req.body.admin, "admin");
  const status = req.body.status;
  if (!["approved", "rejected"].includes(status)) fail(400, "Status must be approved or rejected.");
  const r = await col("vehicles").updateOne(
    { _id: toId(req.params.id), status: "pending" },
    { $set: { status, reviewNote: String(req.body.note || ""), reviewedAt: now() } }
  );
  if (!r.matchedCount) fail(409, "This vehicle has already been reviewed.");
  res.json({ ok: true });
}));

app.patch("/vehicles/:id/unassign", route(async (req, res) => {
  const v = await col("vehicles").findOne({ _id: toId(req.params.id), ownerEmail: email(req.body.ownerEmail) });
  if (!v) fail(404, "Vehicle not found.");
  if (!v.driverEmail) fail(400, "No driver is assigned to this vehicle.");
  if (await driverBusy(v.driverEmail)) fail(409, "The driver is on a trip right now. Try again after it ends.");
  await col("vehicles").updateOne({ _id: v._id }, { $unset: { driverEmail: "", driverName: "", driverPhone: "", driverPhoto: "" } });
  await col("users").updateOne({ email: v.driverEmail }, { $set: { online: false } });
  res.json({ ok: true });
}));

app.delete("/vehicles/:id", route(async (req, res) => {
  const v = await col("vehicles").findOne({ _id: toId(req.params.id), ownerEmail: email(req.query.owner) });
  if (!v) fail(404, "Vehicle not found.");
  if (v.driverEmail && (await driverBusy(v.driverEmail))) fail(409, "The driver is on a trip right now.");
  if (v.driverEmail) await col("users").updateOne({ email: v.driverEmail }, { $set: { online: false } });
  await col("vehicles").deleteOne({ _id: v._id });
  await col("applications").updateMany({ vehicleId: String(v._id), status: "pending" }, { $set: { status: "rejected", note: "Vehicle removed by owner" } });
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------------
// Driver applications (drivers apply for a vehicle, its owner approves)
// ---------------------------------------------------------------------------
app.post("/applications", route(async (req, res) => {
  const b = req.body || {};
  const driver = await requireRole(b.driverEmail, "driver");
  if (await driverVehicle(driver.email)) fail(409, "You already drive a vehicle.");
  const v = await col("vehicles").findOne({ _id: toId(b.vehicleId), status: "approved" });
  if (!v) fail(404, "Vehicle not found.");
  if (v.driverEmail) fail(409, "This vehicle already has a driver.");
  const licenseNo = String(b.licenseNo || "").trim();
  if (!licenseNo) fail(400, "Driving licence number is required.");
  if (await col("applications").findOne({ driverEmail: driver.email, vehicleId: String(v._id), status: "pending" }))
    fail(409, "You already applied for this vehicle.");
  const doc = {
    driverEmail: driver.email, driverName: driver.name, driverPhoto: driver.photo || "",
    driverPhone: driver.phone || driver.phonenumber || "",
    vehicleId: String(v._id), ownerEmail: v.ownerEmail,
    vehicle: { model: v.model, plate: v.plate, type: v.type, color: v.color },
    licenseNo, experienceYears: Number(b.experienceYears) || 0, note: String(b.note || "").trim(),
    status: "pending", createdAt: now(),
  };
  const r = await col("applications").insertOne(doc);
  res.status(201).json({ ...doc, _id: r.insertedId });
}));

app.get("/applications", route(async (req, res) => {
  let q;
  if (req.query.driver) q = { driverEmail: email(req.query.driver) };
  else if (req.query.owner) q = { ownerEmail: email(req.query.owner) };
  else fail(400, "Missing filter.");
  res.json(await col("applications").find(q).sort({ createdAt: -1 }).limit(200).toArray());
}));

app.patch("/applications/:id", route(async (req, res) => {
  const a = await col("applications").findOne({ _id: toId(req.params.id), ownerEmail: email(req.body.ownerEmail) });
  if (!a) fail(404, "Application not found.");
  if (a.status !== "pending") fail(409, "This application has already been answered.");
  const status = req.body.status;
  if (!["approved", "rejected"].includes(status)) fail(400, "Status must be approved or rejected.");
  if (status === "approved") {
    const v = await col("vehicles").findOne({ _id: toId(a.vehicleId) });
    if (!v || v.status !== "approved") fail(409, "The vehicle is no longer available.");
    if (v.driverEmail) fail(409, "This vehicle already has a driver.");
    if (await driverVehicle(a.driverEmail)) fail(409, "This driver already drives another vehicle.");
    await col("vehicles").updateOne({ _id: v._id }, {
      $set: { driverEmail: a.driverEmail, driverName: a.driverName, driverPhone: a.driverPhone, driverPhoto: a.driverPhoto, assignedAt: now() },
    });
    await col("applications").updateMany(
      { vehicleId: a.vehicleId, status: "pending", driverEmail: { $ne: a.driverEmail } },
      { $set: { status: "rejected", note: "Another driver was chosen for this vehicle." } }
    );
    await col("applications").updateMany(
      { driverEmail: a.driverEmail, status: "pending", vehicleId: { $ne: a.vehicleId } },
      { $set: { status: "withdrawn", note: "Driver was approved for another vehicle." } }
    );
  }
  await col("applications").updateOne({ _id: a._id }, { $set: { status, answeredAt: now() } });
  res.json({ ok: true });
}));

app.delete("/applications/:id", route(async (req, res) => {
  const r = await col("applications").updateOne(
    { _id: toId(req.params.id), driverEmail: email(req.query.driver), status: "pending" },
    { $set: { status: "withdrawn" } }
  );
  if (!r.matchedCount) fail(404, "Pending application not found.");
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------------
// Background upkeep (runs at most every 10 s, triggered by incoming requests)
// - scheduled rides are released to drivers 10 minutes before pickup time
// - requests nobody accepts within 20 minutes are cancelled
// ---------------------------------------------------------------------------
let lastSweep = 0;
async function sweep(force = false) {
  if (!force && Date.now() - lastSweep < 10000) return;
  lastSweep = Date.now();
  const t = Date.now();
  const due = await col("rides").find({ status: "scheduled", scheduledFor: { $lte: new Date(t + 10 * 60000).toISOString() } }).limit(200).toArray();
  for (const r of due) {
    if (new Date(r.scheduledFor).getTime() < t - 30 * 60000) {
      await col("rides").updateOne({ _id: r._id, status: "scheduled" }, { $set: { status: "cancelled", cancelledBy: "system", cancelReason: "The scheduled time passed while you had another ride.", cancelledAt: now() } });
      continue;
    }
    if (await col("rides").findOne({ riderEmail: r.riderEmail, status: { $in: ACTIVE_RIDE } })) continue;
    await col("rides").updateOne({ _id: r._id, status: "scheduled" }, { $set: { status: "requested", requestedAt: now() } });
  }
  const stale = new Date(t - 20 * 60000).toISOString();
  await col("rides").updateMany(
    { status: "requested", $or: [{ requestedAt: { $lt: stale } }, { requestedAt: { $exists: false }, createdAt: { $lt: stale } }] },
    { $set: { status: "cancelled", cancelledBy: "system", cancelReason: "No driver accepted in time. You weren't charged.", cancelledAt: now() } }
  );
}

// Live position of the assigned driver, added to rides the rider is watching.
async function withLive(ride) {
  if (ride && ride.driverEmail && ["accepted", "ongoing"].includes(ride.status)) {
    const d = await col("users").findOne({ email: ride.driverEmail });
    if (d && isFresh(d.loc)) ride.driverLocation = d.loc;
  }
  return ride;
}
const light = ({ route: _r, ...ride }) => ride; // lists don't need the route line

// ---------------------------------------------------------------------------
// Drivers: status, location, going online, incoming requests
// ---------------------------------------------------------------------------
app.get("/driver/:email", route(async (req, res) => {
  await sweep();
  const u = await requireRole(req.params.email, "driver");
  const vehicle = await driverVehicle(u.email);
  const activeRide = await withLive(await driverBusy(u.email));
  const toRate = await col("rides").find({ driverEmail: u.email, status: "completed", riderRating: { $exists: false } })
    .sort({ completedAt: -1 }).limit(1).toArray();
  const recent = toRate[0] && Date.now() - new Date(toRate[0].completedAt).getTime() < 6 * 3600 * 1000 ? light(toRate[0]) : null;
  res.json({ online: !!u.online && !!vehicle, vehicle, activeRide, location: u.loc || null, rateRider: recent });
}));

app.patch("/driver/:email/online", route(async (req, res) => {
  const u = await requireRole(req.params.email, "driver");
  const online = !!req.body.online;
  if (online && !(await driverVehicle(u.email))) fail(409, "You need an assigned vehicle before going online.");
  await col("users").updateOne({ _id: u._id }, { $set: { online } });
  res.json({ online });
}));

// The driver's phone sends its GPS position every few seconds while online.
app.patch("/driver/:email/location", route(async (req, res) => {
  const u = await requireRole(req.params.email, "driver");
  const lat = Number(req.body.lat);
  const lng = Number(req.body.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) fail(400, "Invalid location.");
  const loc = { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5, heading: Number.isFinite(Number(req.body.heading)) ? Math.round(Number(req.body.heading)) : null, at: now() };
  await col("users").updateOne({ _id: u._id }, { $set: { loc } });
  res.json(loc);
}));

async function riderRatings(emails) {
  const out = {};
  if (!emails.length) return out;
  const rated = await col("rides").find({ riderEmail: { $in: emails }, riderRating: { $exists: true } }).limit(5000).toArray();
  for (const r of rated) { const o = (out[r.riderEmail] = out[r.riderEmail] || { sum: 0, n: 0 }); o.sum += r.riderRating; o.n += 1; }
  for (const k of Object.keys(out)) out[k] = { rating: round1(out[k].sum / out[k].n), count: out[k].n };
  return out;
}

app.get("/driver/:email/requests", route(async (req, res) => {
  await sweep();
  const u = await requireRole(req.params.email, "driver");
  const vehicle = await driverVehicle(u.email);
  if (!vehicle || !u.online) return res.json([]);
  const rides = (await col("rides").find({ status: "requested", type: vehicle.type }).limit(50).toArray()).map(light);
  const ratings = await riderRatings([...new Set(rides.map((r) => r.riderEmail))]);
  const here = isFresh(u.loc, 10 * 60 * 1000) ? u.loc : null;
  for (const r of rides) {
    r.pickupKm = here ? round1(straightKm(here, r.pickup) * 1.35) : null;
    r.riderRating = ratings[r.riderEmail] || null;
  }
  rides.sort((a, b) => (a.pickupKm ?? 0) - (b.pickupKm ?? 0) || String(a.requestedAt).localeCompare(String(b.requestedAt)));
  res.json(rides.slice(0, 20));
}));

// Online, free drivers near a point (positions rounded to ~100 m), for the rider's map.
app.get("/drivers/nearby", route(async (req, res) => {
  const at = { lat: Number(req.query.lat), lng: Number(req.query.lng) };
  if (!inDhaka(at)) return res.json([]);
  const s = await fleetState();
  const list = [];
  for (const v of s.vehicles) {
    const d = s.drivers[v.driverEmail];
    if (!d || s.busy.has(v.driverEmail) || !isFresh(d.loc, 10 * 60 * 1000)) continue;
    const km = straightKm(at, d.loc);
    if (km <= 6) list.push({ lat: Math.round(d.loc.lat * 1000) / 1000, lng: Math.round(d.loc.lng * 1000) / 1000, heading: d.loc.heading, type: v.type, km: round1(km) });
  }
  res.json(list.sort((a, b) => a.km - b.km).slice(0, 15));
}));

// ---------------------------------------------------------------------------
// Prices: road route, surge, stops
// ---------------------------------------------------------------------------
async function fleetState() {
  const online = await col("users").find({ role: "driver", online: true }).limit(2000).toArray();
  const emails = online.map((u) => u.email);
  const vehicles = emails.length ? await col("vehicles").find({ status: "approved", driverEmail: { $in: emails } }).limit(2000).toArray() : [];
  const busyRides = emails.length ? await col("rides").find({ status: { $in: ["accepted", "ongoing"] }, driverEmail: { $in: emails } }).limit(2000).toArray() : [];
  const busy = new Set(busyRides.map((r) => r.driverEmail));
  const waiting = await col("rides").find({ status: "requested" }).limit(2000).toArray();
  const byType = Object.fromEntries(Object.keys(typesById).map((t) => [t, { online: 0, free: 0, waiting: 0 }]));
  for (const v of vehicles) { const s = byType[v.type]; if (s) { s.online += 1; if (!busy.has(v.driverEmail)) s.free += 1; } }
  for (const r of waiting) if (byType[r.type]) byType[r.type].waiting += 1;
  return { byType, vehicles, busy, drivers: Object.fromEntries(online.map((u) => [u.email, u])) };
}

function resolvePlace(obj, id) {
  if (obj && typeof obj === "object") return cleanPlace(obj);
  if (id && placesById[id]) return cleanPlace(placesById[id]);
  return null;
}

function parseSchedule(v) {
  if (!v) return null;
  const t = new Date(v);
  if (Number.isNaN(t.getTime())) fail(400, "Choose a valid pickup time.");
  const mins = (t.getTime() - Date.now()) / 60000;
  if (mins < 20) fail(400, "Schedule rides at least 20 minutes ahead.");
  if (mins > 7 * 24 * 60) fail(400, "You can schedule up to 7 days ahead.");
  return t;
}

async function priceTrip(b, when = null) {
  const pickup = resolvePlace(b.pickup, b.pickupId || b.from);
  const dropoff = resolvePlace(b.dropoff, b.dropoffId || b.to);
  if (!pickup || !dropoff) fail(400, "Choose a pickup and a destination inside Dhaka.");
  const rawStops = Array.isArray(b.stops) ? b.stops : [];
  if (rawStops.length > MAX_STOPS) fail(400, `You can add up to ${MAX_STOPS} stops.`);
  const stops = rawStops.map((p) => cleanPlace(p) || fail(400, "Every stop must be inside Dhaka."));
  if (!stops.length && straightKm(pickup, dropoff) < 0.2) fail(400, "Pickup and destination are too close together.");
  const r = await getRoute([pickup, ...stops, dropoff]);
  const rush = isRushHour(when || new Date());
  const state = when ? null : await fleetState(); // scheduled rides: no live-demand surge
  const options = Object.keys(typesById).map((t) => {
    const s = state ? state.byType[t] : {};
    const surge = surgeFor({ rush, ...s });
    return { ...quote(t, r.km, { surge, stops: stops.length }), surgeReason: surgeReason(surge, rush), available: state ? s.free : null };
  });
  return { pickup, dropoff, stops, route: { coords: r.coords, source: r.source }, km: r.km, rush, options };
}

app.get("/quote", route(async (req, res) => res.json(await priceTrip(req.query))));
app.post("/quote", route(async (req, res) => {
  await sweep();
  res.json(await priceTrip(req.body || {}, parseSchedule(req.body && req.body.scheduledFor)));
}));

// ---------------------------------------------------------------------------
// Promo codes
// ---------------------------------------------------------------------------
const promoLabel = (p) => (p.kind === "percent" ? `${p.value}% off${p.maxDiscount ? ` (up to ৳${p.maxDiscount})` : ""}` : `৳${p.value} off`);

async function checkPromo(code, riderEmail, fare) {
  const c = String(code || "").trim().toUpperCase();
  if (!c) return null;
  const p = await col("promos").findOne({ code: c });
  if (!p || !p.active) fail(400, "That promo code isn't valid.", "promo_invalid");
  if (p.expiresAt && new Date(p.expiresAt) < new Date()) fail(400, "That promo code has expired.", "promo_invalid");
  if (p.maxUses && (p.usedCount || 0) >= p.maxUses) fail(400, "That promo code has been fully used.", "promo_invalid");
  if (p.minFare && fare < p.minFare) fail(400, `${c} works on trips of ৳${p.minFare} or more.`, "promo_invalid");
  if (p.perUserOnce && riderEmail && (await col("rides").findOne({ riderEmail: email(riderEmail), promoCode: c, status: { $ne: "cancelled" } })))
    fail(400, "You've already used this code.", "promo_invalid");
  let discount = p.kind === "percent" ? Math.round((fare * p.value) / 100) : p.value;
  if (p.maxDiscount) discount = Math.min(discount, p.maxDiscount);
  return { code: c, discount: Math.max(0, Math.min(discount, fare)), description: promoLabel(p) };
}

app.get("/promos/check", route(async (req, res) => {
  res.json(await checkPromo(req.query.code, req.query.rider, Number(req.query.fare) || 0));
}));

app.get("/promos", route(async (req, res) => {
  await requireRole(req.query.admin, "admin");
  const list = await col("promos").find({}).sort({ createdAt: -1 }).limit(200).toArray();
  res.json(list.map((p) => ({ ...p, description: promoLabel(p) })));
}));

app.post("/promos", route(async (req, res) => {
  const b = req.body || {};
  await requireRole(b.admin, "admin");
  const code = String(b.code || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{3,16}$/.test(code)) fail(400, "Codes are 3–16 letters or numbers.");
  if (await col("promos").findOne({ code })) fail(409, "That code already exists.");
  const kind = b.kind === "flat" ? "flat" : "percent";
  const value = Math.round(Number(b.value));
  if (!(value > 0) || (kind === "percent" && value > 100)) fail(400, "Enter a valid discount.");
  const doc = {
    code, kind, value,
    maxDiscount: Number(b.maxDiscount) > 0 ? Math.round(Number(b.maxDiscount)) : null,
    minFare: Number(b.minFare) > 0 ? Math.round(Number(b.minFare)) : null,
    maxUses: Number(b.maxUses) > 0 ? Math.round(Number(b.maxUses)) : null,
    perUserOnce: !!b.perUserOnce,
    expiresAt: b.expiresAt ? new Date(b.expiresAt).toISOString() : null,
    active: true, usedCount: 0, createdAt: now(),
  };
  const r = await col("promos").insertOne(doc);
  res.status(201).json({ ...doc, _id: r.insertedId, description: promoLabel(doc) });
}));

app.patch("/promos/:id", route(async (req, res) => {
  await requireRole(req.body.admin, "admin");
  const r = await col("promos").updateOne({ _id: toId(req.params.id) }, { $set: { active: !!req.body.active } });
  if (!r.matchedCount) fail(404, "Promo not found.");
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------------
// Rides
// ---------------------------------------------------------------------------
app.post("/rides", route(async (req, res) => {
  await sweep(true);
  const b = req.body || {};
  const rider = await getUser(b.riderEmail);
  if (!typesById[b.type]) fail(400, "Choose a ride type.");
  const method = b.paymentMethod === "bkash" ? "bkash" : "cash";
  const when = parseSchedule(b.scheduledFor);
  if (when) {
    if ((await col("rides").countDocuments({ riderEmail: rider.email, status: "scheduled" })) >= 3) fail(409, "You can have up to 3 scheduled rides.");
  } else {
    if (await col("rides").findOne({ riderEmail: rider.email, status: { $in: ACTIVE_RIDE } })) fail(409, "You already have a ride in progress.");
    if (await col("rides").findOne({ riderEmail: rider.email, status: "completed", paid: false })) fail(409, "Please pay for your last trip before booking a new one.");
  }
  const trip = await priceTrip(b, when);
  const q = trip.options.find((o) => o.type === b.type);
  // Upfront price: if it went up since the rider saw it, ask them to confirm the new one.
  if (b.expectedFare != null && q.fare > Number(b.expectedFare))
    fail(409, `Prices changed while you were booking. ${q.name} is now ৳${q.fare}.`, "price_changed");
  const promo = b.promoCode ? await checkPromo(b.promoCode, rider.email, q.fare) : null;
  const doc = {
    riderEmail: rider.email, riderName: rider.name, riderPhoto: rider.photo || "", riderPhone: rider.phone || rider.phonenumber || "",
    pickup: trip.pickup, dropoff: trip.dropoff, stops: trip.stops, route: trip.route,
    type: q.type, typeName: q.name, km: q.km, minutes: q.minutes,
    baseFare: q.baseFare, surge: q.surge, surgeReason: q.surgeReason, stopFee: q.stopFee,
    gross: q.fare, promoCode: promo ? promo.code : null, discount: promo ? promo.discount : 0,
    fare: q.fare - (promo ? promo.discount : 0),
    paymentMethod: method, paid: false,
    status: when ? "scheduled" : "requested", scheduledFor: when ? when.toISOString() : null,
    shareToken: crypto.randomBytes(12).toString("hex"), riderMsgs: 0, driverMsgs: 0,
    createdAt: now(), requestedAt: when ? null : now(),
  };
  const r = await col("rides").insertOne(doc);
  if (promo) await col("promos").updateOne({ code: promo.code }, { $inc: { usedCount: 1 } });
  res.status(201).json({ ...doc, _id: r.insertedId });
}));

app.get("/rides/active", route(async (req, res) => {
  await sweep();
  if (req.query.rider) {
    const addr = email(req.query.rider);
    const ride = (await col("rides").findOne({ riderEmail: addr, status: { $in: ACTIVE_RIDE } }))
      || (await col("rides").findOne({ riderEmail: addr, status: "completed", paid: false }));
    return res.json(await withLive(ride || null));
  }
  if (req.query.driver) return res.json(await withLive((await driverBusy(req.query.driver)) || null));
  fail(400, "Missing filter.");
}));

app.get("/rides", route(async (req, res) => {
  await sweep();
  let q;
  if (req.query.rider) q = { riderEmail: email(req.query.rider) };
  else if (req.query.driver) q = { driverEmail: email(req.query.driver) };
  else if (req.query.owner) q = { ownerEmail: email(req.query.owner) };
  else if (req.query.admin) { await requireRole(req.query.admin, "admin"); q = {}; }
  else fail(400, "Missing filter.");
  if (req.query.status) q.status = req.query.status;
  res.json((await col("rides").find(q).sort({ createdAt: -1 }).limit(200).toArray()).map(light));
}));

app.get("/rides/:id", route(async (req, res) => {
  await sweep();
  const ride = await col("rides").findOne({ _id: toId(req.params.id) });
  if (!ride) fail(404, "Ride not found.");
  res.json(await withLive(ride));
}));

app.patch("/rides/:id/accept", route(async (req, res) => {
  const driver = await requireRole(req.body.driverEmail, "driver");
  if (!driver.online) fail(409, "Go online to accept rides.");
  const vehicle = await driverVehicle(driver.email);
  if (!vehicle) fail(409, "You need an assigned vehicle.");
  if (await driverBusy(driver.email)) fail(409, "Finish your current trip first.");
  const ride = await col("rides").findOne({ _id: toId(req.params.id) });
  if (!ride) fail(404, "Ride not found.");
  // Pickup ETA from the driver's live position (city traffic ≈ 18 km/h), or a short estimate without GPS.
  const here = isFresh(driver.loc, 10 * 60 * 1000) ? driver.loc : null;
  const pickupEta = here ? Math.max(2, Math.min(40, Math.round(((straightKm(here, ride.pickup) * 1.35) / 18) * 60))) : 3 + (parseInt(String(ride._id).slice(-2), 16) % 4);
  const r = await col("rides").updateOne(
    { _id: ride._id, status: "requested", type: vehicle.type },
    { $set: {
      status: "accepted", acceptedAt: now(), pickupEta, driverStart: here ? { lat: here.lat, lng: here.lng } : null,
      driverEmail: driver.email, driverName: driver.name, driverPhoto: driver.photo || "",
      driverPhone: driver.phone || driver.phonenumber || "", ownerEmail: vehicle.ownerEmail,
      vehicle: { id: String(vehicle._id), model: vehicle.model, plate: vehicle.plate, color: vehicle.color, type: vehicle.type },
    } }
  );
  if (!r.matchedCount) fail(409, "Another driver already took this ride.");
  res.json(await withLive(await col("rides").findOne({ _id: ride._id })));
}));

async function driverStep(req, from, to, extra) {
  const addr = email(req.body.driverEmail);
  const r = await col("rides").updateOne({ _id: toId(req.params.id), driverEmail: addr, status: from }, { $set: { status: to, ...extra } });
  if (!r.matchedCount) fail(409, "This trip can't be updated right now.");
  return withLive(await col("rides").findOne({ _id: toId(req.params.id) }));
}
app.patch("/rides/:id/start", route(async (req, res) => res.json(await driverStep(req, "accepted", "ongoing", { startedAt: now() }))));
app.patch("/rides/:id/complete", route(async (req, res) => {
  const ride = await col("rides").findOne({ _id: toId(req.params.id) });
  if (!ride) fail(404, "Ride not found.");
  // Cash is collected by the driver at drop-off, so the trip is paid as soon as it ends.
  const extra = { completedAt: now() };
  if (ride.paymentMethod === "cash" || ride.fare <= 0) Object.assign(extra, { paid: true, paidAt: now() });
  res.json(await driverStep(req, "ongoing", "completed", extra));
}));

app.patch("/rides/:id/cancel", route(async (req, res) => {
  const addr = email(req.body.email);
  const ride = await col("rides").findOne({ _id: toId(req.params.id) });
  if (!ride) fail(404, "Ride not found.");
  if (ride.riderEmail === addr) {
    const r = await col("rides").updateOne(
      { _id: ride._id, status: { $in: ["scheduled", "requested", "accepted"] } },
      { $set: { status: "cancelled", cancelledBy: "rider", cancelledAt: now() } }
    );
    if (!r.matchedCount) fail(409, "This ride can no longer be cancelled.");
    if (ride.promoCode) await col("promos").updateOne({ code: ride.promoCode }, { $inc: { usedCount: -1 } });
  } else if (ride.driverEmail === addr) {
    // A driver backing out puts the request back in the queue for other drivers.
    const r = await col("rides").updateOne(
      { _id: ride._id, status: "accepted", driverEmail: addr },
      { $set: { status: "requested", requestedAt: now() }, $unset: { driverEmail: "", driverName: "", driverPhoto: "", driverPhone: "", ownerEmail: "", vehicle: "", acceptedAt: "", pickupEta: "", driverStart: "" } }
    );
    if (!r.matchedCount) fail(409, "This ride can no longer be cancelled.");
  } else fail(403, "This is not your ride.");
  res.json(await col("rides").findOne({ _id: ride._id }));
}));

app.patch("/rides/:id/pay", route(async (req, res) => {
  const txn = String(req.body.transactionId || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{8,12}$/.test(txn)) fail(400, "Enter the 8–12 character bKash transaction ID.");
  const r = await col("rides").updateOne(
    { _id: toId(req.params.id), riderEmail: email(req.body.riderEmail), status: "completed", paid: false },
    { $set: { paid: true, paidAt: now(), transactionId: txn, paymentMethod: "bkash" } }
  );
  if (!r.matchedCount) fail(409, "This trip is already paid or not finished yet.");
  res.json(await col("rides").findOne({ _id: toId(req.params.id) }));
}));

// Rider rates the driver, optionally with a tip.
app.patch("/rides/:id/rate", route(async (req, res) => {
  const rating = Number(req.body.rating);
  if (!(rating >= 1 && rating <= 5)) fail(400, "Rating must be between 1 and 5.");
  const tip = Math.max(0, Math.min(1000, Math.round(Number(req.body.tip) || 0)));
  const r = await col("rides").updateOne(
    { _id: toId(req.params.id), riderEmail: email(req.body.riderEmail), status: "completed", rating: { $exists: false } },
    { $set: { rating: Math.round(rating), review: String(req.body.comment || "").trim().slice(0, 300), ratedAt: now(), ...(tip ? { tip } : {}) } }
  );
  if (!r.matchedCount) fail(409, "This trip has already been rated.");
  res.json({ ok: true, tip });
}));

// Driver rates the rider.
app.patch("/rides/:id/rate-rider", route(async (req, res) => {
  const rating = Number(req.body.rating);
  if (!(rating >= 1 && rating <= 5)) fail(400, "Rating must be between 1 and 5.");
  const r = await col("rides").updateOne(
    { _id: toId(req.params.id), driverEmail: email(req.body.driverEmail), status: "completed", riderRating: { $exists: false } },
    { $set: { riderRating: Math.round(rating), riderRatedAt: now() } }
  );
  if (!r.matchedCount) fail(409, "You've already rated this rider.");
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------------
// In-trip chat between rider and driver
// ---------------------------------------------------------------------------
const participant = (ride, addr) => (ride.riderEmail === addr ? "rider" : ride.driverEmail === addr ? "driver" : null);

app.get("/rides/:id/messages", route(async (req, res) => {
  const ride = await col("rides").findOne({ _id: toId(req.params.id) });
  if (!ride) fail(404, "Ride not found.");
  if (!participant(ride, email(req.query.email))) fail(403, "This is not your ride.");
  res.json(await col("messages").find({ rideId: String(ride._id) }).sort({ at: 1 }).limit(300).toArray());
}));

app.post("/rides/:id/messages", route(async (req, res) => {
  const addr = email(req.body.email);
  const ride = await col("rides").findOne({ _id: toId(req.params.id) });
  if (!ride) fail(404, "Ride not found.");
  const who = participant(ride, addr);
  if (!who) fail(403, "This is not your ride.");
  if (!["accepted", "ongoing"].includes(ride.status)) fail(409, "Chat is open while your driver is assigned and during the trip.");
  const text = String(req.body.text || "").trim().slice(0, 500);
  if (!text) fail(400, "Type a message.");
  const msg = { rideId: String(ride._id), from: who, name: who === "rider" ? ride.riderName : ride.driverName, text, at: now() };
  const r = await col("messages").insertOne(msg);
  await col("rides").updateOne({ _id: ride._id }, { $inc: { [who === "rider" ? "riderMsgs" : "driverMsgs"]: 1 } });
  res.status(201).json({ ...msg, _id: r.insertedId });
}));

// ---------------------------------------------------------------------------
// Share my trip: a public link that shows only what a friend needs to see
// ---------------------------------------------------------------------------
app.get("/share/:token", route(async (req, res) => {
  await sweep();
  const token = String(req.params.token || "");
  if (!/^[a-f0-9]{24}$/.test(token)) fail(404, "This trip link isn't valid.");
  const ride = await withLive(await col("rides").findOne({ shareToken: token }));
  if (!ride) fail(404, "This trip link isn't valid.");
  const first = (n) => String(n || "").split(" ")[0];
  res.json({
    status: ride.status, pickup: ride.pickup, dropoff: ride.dropoff, stops: ride.stops || [], route: ride.route || null,
    typeName: ride.typeName, km: ride.km, minutes: ride.minutes, pickupEta: ride.pickupEta || null, driverStart: ride.driverStart || null,
    createdAt: ride.createdAt, acceptedAt: ride.acceptedAt || null, startedAt: ride.startedAt || null, completedAt: ride.completedAt || null,
    scheduledFor: ride.scheduledFor || null, riderName: first(ride.riderName), driverName: first(ride.driverName),
    vehicle: ride.vehicle ? { model: ride.vehicle.model, color: ride.vehicle.color, plate: ride.vehicle.plate } : null,
    driverLocation: ride.driverLocation || null, _id: ride._id,
  });
}));

// ---------------------------------------------------------------------------
// Safety: SOS alerts reviewed by admins
// ---------------------------------------------------------------------------
app.post("/rides/:id/sos", route(async (req, res) => {
  const addr = email(req.body.email);
  const ride = await col("rides").findOne({ _id: toId(req.params.id) });
  if (!ride) fail(404, "Ride not found.");
  const who = participant(ride, addr);
  if (!who) fail(403, "This is not your ride.");
  const lat = Number(req.body.lat);
  const lng = Number(req.body.lng);
  const doc = {
    rideId: String(ride._id), byEmail: addr, byName: who === "rider" ? ride.riderName : ride.driverName, role: who,
    note: String(req.body.note || "").trim().slice(0, 500),
    location: Number.isFinite(lat) && Number.isFinite(lng) && req.body.lat != null ? { lat, lng } : null,
    ride: {
      status: ride.status, pickup: ride.pickup.name, dropoff: ride.dropoff.name,
      riderName: ride.riderName, riderPhone: ride.riderPhone, driverName: ride.driverName || null, driverPhone: ride.driverPhone || null,
      vehicle: ride.vehicle ? `${ride.vehicle.model} · ${ride.vehicle.plate}` : null,
    },
    status: "open", createdAt: now(),
  };
  const r = await col("incidents").insertOne(doc);
  res.status(201).json({ ...doc, _id: r.insertedId });
}));

app.get("/incidents", route(async (req, res) => {
  await requireRole(req.query.admin, "admin");
  const q = req.query.status ? { status: req.query.status } : {};
  res.json(await col("incidents").find(q).sort({ createdAt: -1 }).limit(200).toArray());
}));

app.patch("/incidents/:id", route(async (req, res) => {
  const admin = await requireRole(req.body.admin, "admin");
  const r = await col("incidents").updateOne(
    { _id: toId(req.params.id), status: "open" },
    { $set: { status: "resolved", resolvedAt: now(), resolvedBy: admin.name, resolution: String(req.body.note || "").trim().slice(0, 500) } }
  );
  if (!r.matchedCount) fail(409, "This alert is already resolved.");
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------------
// Vehicle condition reports (drivers -> owners)
// ---------------------------------------------------------------------------
app.post("/reports", route(async (req, res) => {
  const b = req.body || {};
  const driver = await requireRole(b.driverEmail, "driver");
  const v = await driverVehicle(driver.email);
  if (!v) fail(409, "You need an assigned vehicle to send a report.");
  const condition = ["good", "service", "damaged"].includes(b.condition) ? b.condition : "good";
  const doc = {
    driverEmail: driver.email, driverName: driver.name, ownerEmail: v.ownerEmail,
    vehicleId: String(v._id), vehicle: { model: v.model, plate: v.plate, type: v.type },
    condition, fuel: Math.max(0, Math.min(100, Number(b.fuel) || 0)), odometer: Number(b.odometer) || null,
    note: String(b.note || "").trim().slice(0, 500), createdAt: now(),
  };
  const r = await col("reports").insertOne(doc);
  res.status(201).json({ ...doc, _id: r.insertedId });
}));

app.get("/reports", route(async (req, res) => {
  let q;
  if (req.query.owner) q = { ownerEmail: email(req.query.owner) };
  else if (req.query.driver) q = { driverEmail: email(req.query.driver) };
  else fail(400, "Missing filter.");
  res.json(await col("reports").find(q).sort({ createdAt: -1 }).limit(100).toArray());
}));

// ---------------------------------------------------------------------------
// Stats for dashboards
// gross = fare before promo discount (what the driver and owner earn on), fare = what the rider pays
// ---------------------------------------------------------------------------
const today = () => new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10); // Dhaka date
const dhakaDate = (iso) => (iso ? new Date(new Date(iso).getTime() + 6 * 3600 * 1000).toISOString().slice(0, 10) : "");
const gross = (r) => (r.gross != null ? r.gross : r.fare || 0);
const sum = (rides, f) => rides.reduce((s, r) => s + f(r), 0);
const avg = (rides, key) => {
  const rated = rides.filter((r) => r[key]);
  return { rating: rated.length ? round1(sum(rated, (r) => r[key]) / rated.length) : null, ratingCount: rated.length };
};

app.get("/stats/driver/:email", route(async (req, res) => {
  const addr = email(req.params.email);
  const done = await col("rides").find({ driverEmail: addr, status: "completed" }).limit(5000).toArray();
  const todays = done.filter((r) => dhakaDate(r.completedAt) === today());
  const earn = (r) => gross(r) + (r.tip || 0);
  res.json({
    trips: done.length, earnings: sum(done, earn), tips: sum(done, (r) => r.tip || 0),
    todayTrips: todays.length, todayEarnings: sum(todays, earn), ...avg(done, "rating"),
  });
}));

app.get("/stats/rider/:email", route(async (req, res) => {
  const addr = email(req.params.email);
  const rides = await col("rides").find({ riderEmail: addr }).limit(5000).toArray();
  const done = rides.filter((r) => r.status === "completed");
  res.json({
    trips: done.length, spent: sum(done, (r) => (r.fare || 0) + (r.tip || 0)), saved: sum(done, (r) => r.discount || 0),
    upcoming: rides.filter((r) => r.status === "scheduled").length, ...avg(done, "riderRating"),
  });
}));

app.get("/stats/owner/:email", route(async (req, res) => {
  const addr = email(req.params.email);
  const vehicles = await col("vehicles").find({ ownerEmail: addr }).limit(1000).toArray();
  const done = await col("rides").find({ ownerEmail: addr, status: "completed" }).limit(5000).toArray();
  res.json({
    vehicles: vehicles.length,
    approved: vehicles.filter((v) => v.status === "approved").length,
    pending: vehicles.filter((v) => v.status === "pending").length,
    drivers: vehicles.filter((v) => v.driverEmail).length,
    pendingApplications: await col("applications").countDocuments({ ownerEmail: addr, status: "pending" }),
    trips: done.length, earnings: sum(done, gross),
  });
}));

app.get("/stats/admin", route(async (req, res) => {
  await requireRole(req.query.admin, "admin");
  await sweep();
  const users = await col("users").find({}).limit(10000).toArray();
  const rides = await col("rides").find({}).limit(10000).toArray();
  const by = (role) => users.filter((u) => normaliseRole(u.role) === role).length;
  const done = rides.filter((r) => r.status === "completed");
  res.json({
    riders: by("rider"), drivers: by("driver"), owners: by("owner"),
    onlineDrivers: users.filter((u) => u.role === "driver" && u.online).length,
    vehicles: await col("vehicles").countDocuments({}),
    pendingVehicles: await col("vehicles").countDocuments({ status: "pending" }),
    rides: rides.length, activeRides: rides.filter((r) => ACTIVE_RIDE.includes(r.status)).length,
    scheduled: rides.filter((r) => r.status === "scheduled").length,
    completed: done.length, revenue: sum(done, gross), discounts: sum(done, (r) => r.discount || 0),
    openIncidents: await col("incidents").countDocuments({ status: "open" }),
    activePromos: await col("promos").countDocuments({ active: true }),
  });
}));

app.get("/stats/public", route(async (req, res) => {
  res.json({
    drivers: await col("users").countDocuments({ role: "driver" }),
    vehicles: await col("vehicles").countDocuments({ status: "approved" }),
    trips: await col("rides").countDocuments({ status: "completed" }),
  });
}));

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
// Two starter promo codes so riders can try discounts right away (admins can switch them off).
async function ensureDefaults() {
  if ((await col("promos").countDocuments({})) > 0) return;
  await col("promos").insertOne({ code: "WELCOME50", kind: "percent", value: 50, maxDiscount: 100, minFare: null, maxUses: null, perUserOnce: true, expiresAt: null, active: true, usedCount: 0, createdAt: now() });
  await col("promos").insertOne({ code: "JATRA20", kind: "flat", value: 20, maxDiscount: null, minFare: 150, maxUses: null, perUserOnce: false, expiresAt: null, active: true, usedCount: 0, createdAt: now() });
}

connect()
  .then(async (database) => {
    db = database;
    await ensureDefaults();
    if (process.env.USE_MEMORY_DB === "1" && !process.env.MONGODB_URI && process.env.SEED_DEMO === "1") {
      await require("./seed").seedDemo(db);
    }
    app.listen(port, () => console.log(`Jatrify server is running at ${port}`));
  })
  .catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
