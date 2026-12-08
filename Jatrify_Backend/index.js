// Jatrify API: riders, drivers, fleet owners and admins.
try { require("dotenv").config(); } catch (e) { /* dotenv is optional; hosts set env vars directly */ }

const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const { connect, ObjectId } = require("./db");
const { placesById, typesById, quote, surgeFor, surgeReason, isRushHour, MAX_STOPS } = require("./pricing");
const { inDhaka, cleanPlace, straightKm, getRoute } = require("./geo");
const { verifyIdToken } = require("./auth");
const { notify, pushPublicKey, initPush } = require("./notify");
const { sendReceipt, sendEmail } = require("./receipts");
// Email the receipt in the background and note when it went out
function emailReceipt(ride) {
  sendReceipt(ride, ride.riderEmail)
    .then((ok) => ok && col("rides").updateOne({ _id: ride._id }, { $set: { receiptSentAt: new Date().toISOString() } }))
    .catch(() => {});
}

const app = express();
const port = process.env.PORT || 5000;
app.use(cors());
app.use(express.json({ limit: "1mb" })); // documents are sent as compressed photos
// The trip PIN and the rider's matching lists are only for the rider. Every response passes through here.
const RIDER_ONLY = ["pin", "blockedDrivers", "priorityDrivers"];
function scrubRide(r, viewer) {
  if (!r || typeof r !== "object" || !r.riderEmail || !("pin" in r || "blockedDrivers" in r || "priorityDrivers" in r)) return r;
  const out = { ...r };
  if (viewer !== r.riderEmail) delete out.pin;
  delete out.blockedDrivers; delete out.priorityDrivers;
  return out;
}
function scrub(body, viewer) {
  if (Array.isArray(body)) return body.map((x) => scrubRide(x, viewer));
  if (body && typeof body === "object" && !body.riderEmail) {
    let changed = null;
    for (const [k, v] of Object.entries(body)) {
      if (v && typeof v === "object" && (v.riderEmail || Array.isArray(v))) { changed = changed || { ...body }; changed[k] = scrub(v, viewer); }
    }
    return changed || body;
  }
  return scrubRide(body, viewer);
}
app.use((req, res, next) => {
  const send = res.json.bind(res);
  res.json = (body) => send(scrub(body, req.auth ? req.auth.email : null));
  next();
});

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
  credit: u.credit || 0, // Jatrify credit in taka (referrals, refunds, admin grants)
  owedFee: u.owedFee || 0, // late-cancel / no-show fee added to the next trip
  referralCode: u.referralCode || null,
  referredBy: u.referredBy ? true : false,
  licenceDocId: u.licenceDocId || null,
  licenceExpiry: u.licenceExpiry || null,
  gender: u.gender || "",
  trustedContacts: Array.isArray(u.trustedContacts) ? u.trustedContacts : [],
  autoShare: !!u.autoShare,
  favouriteDrivers: Array.isArray(u.favouriteDrivers) ? u.favouriteDrivers : [],
  blockedDrivers: Array.isArray(u.blockedDrivers) ? u.blockedDrivers : [],
  destFilter: u.destFilter || null,
  licenceStatus: u.licenceStatus || (u.licenceDocId ? "pending" : null),
  licenceReason: u.licenceReason || "",
  plusUntil: u.plusUntil || null,
  suspended: !!u.suspended,
  suspendReason: u.suspended ? u.suspendReason || "" : "",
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
// The driver's current trip: the one in progress, else the one they're heading to.
// A trip accepted while finishing another one is "queued" and returned by driverQueued.
async function driverBusy(driverEmail) {
  const list = await col("rides").find({ driverEmail: email(driverEmail), status: { $in: ["accepted", "ongoing"] } }).limit(5).toArray();
  return list.find((r) => r.status === "ongoing") || list.find((r) => !r.queued) || null;
}
async function driverQueued(driverEmail) {
  return col("rides").findOne({ driverEmail: email(driverEmail), status: "accepted", queued: true });
}
const round1 = (n) => Math.round(n * 10) / 10;
// A location counts as live if the driver's phone sent it in the last 2 minutes.
const isFresh = (loc, ms = 2 * 60 * 1000) => !!loc && Date.now() - new Date(loc.at).getTime() < ms;

// ---------------------------------------------------------------------------
// Who is calling? Every request (except a few public ones) must carry a valid
// Firebase login token, and may only act for the email in that token.
// ---------------------------------------------------------------------------
const PUBLIC = [
  ["GET", /^\/$/], ["GET", /^\/stats\/public$/], ["GET", /^\/stats\/driver\/[^/]+$/], ["GET", /^\/share\/[^/]+$/],
  ["GET", /^\/quote$/], ["POST", /^\/quote$/], ["GET", /^\/drivers\/nearby$/], ["GET", /^\/promos\/check$/], ["GET", /^\/referrals\/check$/], ["GET", /^\/intercity$/],
  ["GET", /^\/push\/key$/], ["GET", /^\/push\/inbox\/[^/]+$/],
];
// Fields that name the person acting. They must match the logged-in user.
const IDENTITY_KEYS = ["riderEmail", "driverEmail", "ownerEmail", "admin", "email", "rider", "driver", "owner"];
const OWN_PATH = /^\/(users|driver|stats\/rider|stats\/owner)\/([^/]+)/;

app.use(async (req, res, next) => {
  const header = req.headers.authorization || "";
  req.auth = null;
  if (header.startsWith("Bearer ")) {
    try { req.auth = await verifyIdToken(header.slice(7).trim()); }
    catch (e) { return res.status(401).json({ error: "Your login has expired. Please log in again.", code: "auth_invalid" }); }
  }
  const isPublic = PUBLIC.some(([m, re]) => m === req.method && re.test(req.path));
  if (!req.auth) {
    if (isPublic) return next();
    return res.status(401).json({ error: "Please log in to continue.", code: "auth_required" });
  }
  const claimed = [];
  for (const k of IDENTITY_KEYS) {
    if (typeof req.query[k] === "string" && req.query[k]) claimed.push(req.query[k]);
    if (req.body && typeof req.body[k] === "string" && req.body[k]) claimed.push(req.body[k]);
  }
  const own = OWN_PATH.exec(req.path);
  if (own) claimed.push(decodeURIComponent(own[2]));
  if (claimed.some((c) => email(c) !== req.auth.email)) {
    return res.status(403).json({ error: "You can only act on your own account.", code: "not_yours" });
  }
  // Suspended accounts can still read and contact support, but can't do anything else.
  if (req.method !== "GET" && !req.path.startsWith("/tickets") && !req.path.startsWith("/push")) {
    try {
      const u = await col("users").findOne({ email: req.auth.email });
      if (u && u.suspended) return res.status(403).json({ error: `Your account is suspended${u.suspendReason ? `: ${u.suspendReason}` : ""}. Contact support from the Help page.`, code: "suspended" });
    } catch (e) { /* database not ready yet */ }
  }
  next();
});

const me = (req) => req.auth.email;
const needVerified = (req) => {
  if (!req.auth.emailVerified) fail(403, "Please verify your email address first. We sent you a link when you signed up.", "email_unverified");
};
async function amAdmin(req) {
  return !!req.auth && isAdmin(await col("users").findOne({ email: req.auth.email }));
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------
app.get("/", (req, res) => res.send("Jatrify server is running"));

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
// Referral codes: first letters of the name + 3 digits, e.g. SHOUV482
async function newReferralCode(name) {
  const base = String(name || "JATRA").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 5) || "JATRA";
  for (let i = 0; i < 20; i++) {
    const code = base + String(Math.floor(100 + Math.random() * 900));
    if (!(await col("users").findOne({ referralCode: code }))) return code;
  }
  return base + crypto.randomBytes(3).toString("hex").toUpperCase();
}
const REFERRAL_CREDIT = 50; // ৳ for the new rider and, after their first trip, the friend who invited them

// Apply someone's referral code to a new account: ৳50 credit now, ৳50 for the referrer later.
async function applyReferral(user, code) {
  const c = String(code || "").trim().toUpperCase();
  if (!c) return null;
  const referrer = await col("users").findOne({ referralCode: c });
  if (!referrer || referrer.email === user.email) fail(400, "That referral code isn't valid.");
  await col("users").updateOne({ _id: user._id }, { $set: { referredBy: referrer.email }, $inc: { credit: REFERRAL_CREDIT } });
  notify(referrer.email, { title: "Your friend joined Jatrify", body: `${user.name || "Someone"} used your code. You get ৳${REFERRAL_CREDIT} credit after their first trip.`, url: "/dashboard/profile" });
  return referrer;
}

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
  if (b.referralCode && !(await col("users").findOne({ referralCode: String(b.referralCode).trim().toUpperCase() })))
    fail(400, "That referral code isn't valid. Check it or leave it empty.");
  if (existing) {
    // An older account without a usable role: finish setting it up.
    const set = { name, role, phone: String(b.phone || existing.phone || "").trim(), location: String(b.location || existing.location || "Dhaka").trim(), online: false };
    if (typeof b.photo === "string" && b.photo.trim()) set.photo = b.photo.trim();
    if (!existing.referralCode) set.referralCode = await newReferralCode(name);
    await col("users").updateOne({ _id: existing._id }, { $set: set });
    if (b.referralCode && !existing.referredBy) await applyReferral({ ...existing, ...set }, b.referralCode);
    return res.json(publicUser(await col("users").findOne({ _id: existing._id })));
  }
  const doc = {
    email: addr, name, role,
    phone: String(b.phone || "").trim(),
    location: String(b.location || "Dhaka").trim(),
    photo: String(b.photo || "").trim(),
    online: false, credit: 0, owedFee: 0,
    referralCode: await newReferralCode(name),
    createdAt: now(),
  };
  const r = await col("users").insertOne(doc);
  if (b.referralCode) await applyReferral({ ...doc, _id: r.insertedId }, b.referralCode);
  res.status(201).json(publicUser(await col("users").findOne({ _id: r.insertedId })));
}));

app.get("/users/:email", route(async (req, res) => {
  const u = await col("users").findOne({ email: email(req.params.email) });
  if (!u) return res.status(404).json({ error: "not_found" });
  if (!u.referralCode && normaliseRole(u.role)) { // accounts made before referrals existed
    u.referralCode = await newReferralCode(u.name);
    await col("users").updateOne({ _id: u._id }, { $set: { referralCode: u.referralCode } });
  }
  res.json(publicUser(u));
}));

// Enter a friend's referral code later (only before your first completed trip)
app.patch("/users/:email/referral", route(async (req, res) => {
  const u = await getUser(req.params.email);
  if (u.referredBy) fail(409, "You've already used a referral code.");
  if (await col("rides").findOne({ riderEmail: u.email, status: "completed" })) fail(409, "Referral codes are for new riders, before their first trip.");
  await applyReferral(u, req.body.code);
  res.json(publicUser(await col("users").findOne({ _id: u._id })));
}));

app.patch("/users/:email", route(async (req, res) => {
  const u = await getUser(req.params.email);
  const set = {};
  for (const k of ["name", "phone", "location", "photo"]) {
    if (typeof req.body[k] === "string") set[k] = req.body[k].trim();
  }
  if (set.name === "") fail(400, "Name cannot be empty.");
  if (req.body.gender !== undefined) set.gender = GENDERS.includes(req.body.gender) ? req.body.gender : "";
  if (req.body.autoShare !== undefined) set.autoShare = !!req.body.autoShare;
  if (req.body.trustedContacts !== undefined) {
    const list = Array.isArray(req.body.trustedContacts) ? req.body.trustedContacts : fail(400, "Send a list of contacts.");
    if (list.length > 3) fail(400, "You can add up to 3 trusted contacts.");
    set.trustedContacts = list.map((c) => {
      const name = String((c && c.name) || "").trim().slice(0, 40);
      const phone = cleanPhone(c && c.phone);
      const mail = String((c && c.email) || "").trim().toLowerCase().slice(0, 120);
      if (!name) fail(400, "Give each trusted contact a name.");
      if (!phone && !mail) fail(400, `Add a phone number or email for ${name}.`);
      if (c.phone && !phone) fail(400, `${name}'s phone number doesn't look right. Use a Bangladeshi mobile number.`);
      if (mail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) fail(400, `${name}'s email doesn't look right.`);
      return { name, phone, email: mail };
    });
  }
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
  needVerified(req);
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
  if (b.registrationDocId) {
    const d = await col("documents").findOne({ _id: toId(b.registrationDocId), ownerEmail: owner.email, kind: "registration" });
    if (!d) fail(400, "Upload the registration paper photo again.");
    doc.registrationDocId = String(d._id);
    doc.registrationExpiry = d.expiresAt || null;
  }
  const r = await col("vehicles").insertOne(doc);
  const admins = (await col("users").find({ role: "admin" }).limit(50).toArray()).filter(isAdmin).map((u) => u.email);
  notify(admins, { title: "Vehicle waiting for approval", body: `${owner.name}: ${model} · ${plate}`, url: "/dashboard/approvals" });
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
  const v = await col("vehicles").findOne({ _id: toId(req.params.id) });
  notify(v.ownerEmail, { title: status === "approved" ? `${v.model} approved` : `${v.model} wasn't approved`, body: status === "approved" ? "Drivers can now apply to drive it." : String(req.body.note || "See the reason in your fleet."), url: "/dashboard/fleet" });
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
  needVerified(req);
  if (!driver.licenceDocId) fail(400, "Upload a photo of your driving licence first, so the owner can check it.", "licence_missing");
  if (expired(driver.licenceExpiry)) fail(400, "Your driving licence has expired. Upload your renewed licence first.", "licence_expired");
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
    licenceDocId: driver.licenceDocId, status: "pending", createdAt: now(),
  };
  const r = await col("applications").insertOne(doc);
  notify(v.ownerEmail, { title: "New driver application", body: `${driver.name} wants to drive your ${v.model}.`, url: "/dashboard/drivers" });
  res.status(201).json({ ...doc, _id: r.insertedId });
}));

app.get("/applications", route(async (req, res) => {
  let q;
  if (req.query.driver) q = { driverEmail: email(req.query.driver) };
  else if (req.query.owner) q = { ownerEmail: email(req.query.owner) };
  else fail(400, "Missing filter.");
  const list = await col("applications").find(q).sort({ createdAt: -1 }).limit(200).toArray();
  // Owners see whether Jatrify has checked each driver's licence
  const drivers = list.length ? await col("users").find({ email: { $in: [...new Set(list.map((x) => x.driverEmail))] } }).limit(200).toArray() : [];
  const by = Object.fromEntries(drivers.map((d) => [d.email, d]));
  res.json(list.map((x) => ({ ...x, licenceStatus: by[x.driverEmail] ? by[x.driverEmail].licenceStatus || (by[x.driverEmail].licenceDocId ? "pending" : null) : null })));
}));

app.patch("/applications/:id", route(async (req, res) => {
  const a = await col("applications").findOne({ _id: toId(req.params.id), ownerEmail: email(req.body.ownerEmail) });
  if (!a) fail(404, "Application not found.");
  if (a.status !== "pending") fail(409, "This application has already been answered.");
  const status = req.body.status;
  if (!["approved", "rejected"].includes(status)) fail(400, "Status must be approved or rejected.");
  if (status === "approved") {
    const drv = await col("users").findOne({ email: a.driverEmail });
    if (!drv || drv.licenceStatus !== "verified") fail(409, "Jatrify hasn't verified this driver's licence yet. You can approve once it's checked.", "licence_unverified");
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
  notify(a.driverEmail, { title: status === "approved" ? `You can now drive the ${a.vehicle.model}` : "Application not accepted", body: status === "approved" ? "Go online from the Drive page to start getting requests." : `The owner chose not to go ahead with the ${a.vehicle.model}.`, url: status === "approved" ? "/dashboard/drive" : "/dashboard/vehicle" });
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
    const ok = await col("rides").updateOne({ _id: r._id, status: "scheduled" }, { $set: { status: "requested", requestedAt: now() } });
    if (ok.matchedCount) {
      notify(r.riderEmail, { title: "Finding your scheduled ride", body: `We're looking for a driver for your trip to ${r.dropoff.name}.`, url: "/ride", tag: "ride" });
      alertDrivers(r);
    }
  }
  await sweepSafety();
  await sweepDrivers();
  const stale = new Date(t - 20 * 60000).toISOString();
  const expired = await col("rides").find({ status: "requested", $or: [{ requestedAt: { $lt: stale } }, { requestedAt: { $exists: false }, createdAt: { $lt: stale } }] }).limit(200).toArray();
  for (const r of expired) {
    const ok = await col("rides").updateOne({ _id: r._id, status: "requested" }, { $set: { status: "cancelled", cancelledBy: "system", cancelReason: "No driver accepted in time. You weren't charged.", cancelledAt: now() } });
    if (!ok.matchedCount) continue;
    await refundBooking(r);
    notify(r.riderEmail, { title: "No driver available", body: "Nobody accepted your request in time. You weren't charged. Try again or pick another ride type.", url: "/ride", tag: "ride" });
  }
}

// RideCheck: ask the rider if everything is OK when the car stops for long or leaves the route.
async function sweepSafety() {
  const trips = await col("rides").find({ status: "ongoing" }).limit(500).toArray();
  for (const r of trips) {
    if (r.mode === "rental" || r.mode === "intercity") continue; // long trips stop for breaks
    const d = await col("users").findOne({ email: r.driverEmail });
    if (!d || !isFresh(d.loc)) continue;
    const here = { lat: d.loc.lat, lng: d.loc.lng };
    const set = {};
    if (!r.lastMove || straightKm(r.lastMove, here) > 0.08) set.lastMove = { ...here, at: now() };
    const lm = set.lastMove || r.lastMove;
    const quiet = !r.check || (!r.check.open && minsSince(r.check.at) > 15);
    if (quiet) {
      if (minsSince(lm.at) >= RIDECHECK_STOP_MIN && straightKm(here, r.dropoff) > 0.3) set.check = { kind: "stopped", at: now(), open: true };
      else if (r.route && r.route.source === "road" && kmFromPath(here, r.route.coords) > RIDECHECK_OFFROUTE_KM) set.check = { kind: "offroute", at: now(), open: true };
    }
    if (Object.keys(set).length) await col("rides").updateOne({ _id: r._id, status: "ongoing" }, { $set: set });
    if (set.check) notify(r.riderEmail, { title: "Is everything OK?", body: set.check.kind === "stopped" ? "Your car hasn't moved for a while. Tap to tell us you're fine or get help." : "Your car is away from the planned route. Tap to tell us you're fine or get help.", url: "/ride", tag: "ridecheck" });
  }
}

// Daily driving limit and document expiry
let lastDocSweep = 0;
async function sweepDrivers() {
  const online = await col("users").find({ role: "driver", online: true }).limit(2000).toArray();
  for (const u of online) {
    if (!u.onlineSince) { await col("users").updateOne({ _id: u._id }, { $set: { onlineSince: now() } }); continue; }
    if (onlineMinutesToday(u) >= MAX_ONLINE_MIN && !(await driverBusy(u.email))) {
      await goOffline(u);
      notify(u.email, { title: "Time for a rest", body: `You've been online ${Math.round(MAX_ONLINE_MIN / 60)} hours today, so we've taken you offline. You can drive again tomorrow.`, url: "/dashboard/drive" });
    }
  }
  if (Date.now() - lastDocSweep < 60 * 60 * 1000) return;
  lastDocSweep = Date.now();
  const soon = new Date(Date.now() + 6 * 3600 * 1000 + 30 * 864e5).toISOString().slice(0, 10);
  const drivers = await col("users").find({ role: "driver", licenceExpiry: { $lte: soon } }).limit(2000).toArray();
  for (const u of drivers) {
    if (expired(u.licenceExpiry)) {
      if (u.online && !(await driverBusy(u.email))) await goOffline(u);
      if (u.licenceWarned !== "expired") { await col("users").updateOne({ _id: u._id }, { $set: { licenceWarned: "expired" } }); notify(u.email, { title: "Your driving licence has expired", body: "Upload your renewed licence to go online again.", url: "/dashboard/vehicle" }); }
    } else if (!u.licenceWarned) {
      await col("users").updateOne({ _id: u._id }, { $set: { licenceWarned: "soon" } });
      notify(u.email, { title: "Your licence expires soon", body: `It expires on ${u.licenceExpiry}. Upload the renewed licence before then.`, url: "/dashboard/vehicle" });
    }
  }
  const cars = await col("vehicles").find({ registrationExpiry: { $lte: soon } }).limit(2000).toArray();
  for (const v of cars) {
    const state = expired(v.registrationExpiry) ? "expired" : "soon";
    if (v.expiryWarned === state) continue;
    await col("vehicles").updateOne({ _id: v._id }, { $set: { expiryWarned: state } });
    const msg = state === "expired" ? { title: "Vehicle registration expired", body: `${v.model} · ${v.plate} can't be driven until the renewed papers are uploaded.` } : { title: "Vehicle registration expires soon", body: `${v.model} · ${v.plate} expires on ${v.registrationExpiry}.` };
    notify([v.ownerEmail, v.driverEmail].filter(Boolean), { ...msg, url: "/dashboard/fleet" });
    if (state === "expired" && v.driverEmail) { const d = await col("users").findOne({ email: v.driverEmail }); if (d && d.online && !(await driverBusy(d.email))) await goOffline(d); }
  }
}

// Trusted contacts: share the live trip with them automatically once a driver accepts.
async function shareWithContacts(ride) {
  const rider = await col("users").findOne({ email: ride.riderEmail });
  if (!rider || !rider.autoShare || !Array.isArray(rider.trustedContacts)) return;
  const link = `${process.env.APP_URL || "https://jatrify.vercel.app"}/trip/${ride.shareToken}`;
  const names = [];
  for (const c of rider.trustedContacts) {
    if (!c.email) continue;
    names.push(c.name);
    if (await col("users").findOne({ email: c.email })) notify(c.email, { title: `${rider.name} is on a Jatrify trip`, body: `${ride.pickup.name} → ${destName(ride)}. Tap to follow it live.`, url: `/trip/${ride.shareToken}` });
    sendEmail(c.email, `${rider.name} shared a Jatrify trip with you`, `<p>${rider.name} is travelling from <b>${ride.pickup.name}</b> to <b>${destName(ride)}</b>.</p><p><a href="${link}">Follow the trip live</a></p><p style="color:#888">You get this because ${rider.name} added you as a trusted contact in Jatrify.</p>`);
  }
  if (names.length) await col("rides").updateOne({ _id: ride._id }, { $set: { sharedWith: names } });
}

// Live position of the assigned driver, added to rides the rider is watching.
async function withLive(ride) {
  if (ride && ride.driverEmail && ["accepted", "ongoing"].includes(ride.status)) {
    const d = await col("users").findOne({ email: ride.driverEmail });
    if (d && isFresh(d.loc)) ride.driverLocation = d.loc;
  }
  if (ride && ride.status === "accepted") ride.cancelFeeNow = cancelFeeFor(ride); // shown before the rider cancels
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
  const nextRide = await driverQueued(u.email);
  res.json({
    online: !!u.online && !!vehicle, vehicle, activeRide, nextRide, location: u.loc || null, rateRider: recent,
    onlineMinutes: onlineMinutesToday(u), maxOnlineMinutes: MAX_ONLINE_MIN, destFilter: u.destFilter || null,
    licenceExpiry: u.licenceExpiry || null,
  });
}));

app.patch("/driver/:email/online", route(async (req, res) => {
  const u = await requireRole(req.params.email, "driver");
  const online = !!req.body.online;
  if (online) needVerified(req);
  const vehicle = online ? await driverVehicle(u.email) : null;
  if (online && !vehicle) fail(409, "You need an assigned vehicle before going online.");
  if (online && u.licenceStatus === "rejected") fail(409, `Your licence wasn't accepted: ${u.licenceReason || "please upload a clearer photo"}. Upload it again on the My vehicle page.`, "licence_rejected");
  if (online && expired(u.licenceExpiry)) fail(409, "Your driving licence has expired. Upload your renewed licence on the My vehicle page.", "licence_expired");
  if (online && vehicle && expired(vehicle.registrationExpiry)) fail(409, "This vehicle's registration has expired. Ask the owner to upload the renewed papers.", "registration_expired");
  if (online && onlineMinutesToday(u) >= MAX_ONLINE_MIN) fail(409, `You've been online ${Math.round(MAX_ONLINE_MIN / 60)} hours today. Rest and go online again tomorrow.`, "hours_limit");
  if (online && !u.online) await col("users").updateOne({ _id: u._id }, { $set: { online: true, onlineSince: now() } });
  if (!online && u.online) await goOffline(u);
  res.json({ online, onlineMinutes: onlineMinutesToday({ ...u, online, onlineSince: online ? u.onlineSince || now() : null }) });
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
  // On a trip: only requests starting near the drop-off can be queued, and only one.
  const current = await driverBusy(u.email);
  if (current && (current.status !== "ongoing" || ["rental", "intercity"].includes(current.mode) || (await driverQueued(u.email)))) return res.json([]);
  const dest = u.destFilter && Number.isFinite(u.destFilter.lat) ? u.destFilter : null;
  const rides = (await col("rides").find({ status: "requested", type: vehicle.type }).limit(50).toArray()).map(light)
    .filter((r) => !blockReason(r, u) && (!dest || towardDest(r, dest)))
    .filter((r) => !current || (!["rental", "intercity"].includes(r.mode) && straightKm(current.dropoff, r.pickup) <= QUEUE_RADIUS_KM));
  if (current) rides.forEach((r) => { r.queue = true; });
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
  const r = await getRoute([pickup, ...stops, dropoff], { avoidTolls: !!b.avoidTolls });
  const rush = isRushHour(when || new Date());
  const tollFee = (r.tolls || []).reduce((a, t) => a + t.fee, 0);
  const state = when ? null : await fleetState(); // scheduled rides: no live-demand surge
  const options = Object.keys(typesById).map((t) => {
    const s = state ? state.byType[t] : {};
    const surge = surgeFor({ rush, ...s });
    const o = { ...quote(t, r.km, { surge, stops: stops.length }), surgeReason: surgeReason(surge, rush), available: state ? s.free : null };
    // Tolls are for cars; motorbikes and CNGs can't use the expressway
    if (tollFee && !["moto", "cng"].includes(t)) { o.toll = tollFee; o.fare += tollFee; }
    return o;
  });
  return { pickup, dropoff, stops, route: { coords: r.coords, source: r.source }, km: r.km, rush, options, tolls: r.tolls || [], avoidTolls: !!b.avoidTolls };
}

// Hourly rental: a car and driver for 2, 4 or 8 hours from the pickup point.
async function priceRental(b) {
  const pickup = resolvePlace(b.pickup, b.pickupId || b.from);
  if (!pickup) fail(400, "Choose a pickup point inside Dhaka.");
  const hours = Number(b.hours);
  if (!RENTAL_HOURS.includes(hours)) fail(400, "Choose 2, 4 or 8 hours.");
  const state = await fleetState();
  const options = Object.keys(RENTAL_RATES).map((t) => ({
    type: t, name: typesById[t].name, seats: typesById[t].seats, km: 0, minutes: hours * 60,
    baseFare: RENTAL_RATES[t] * hours, surge: 1, stopFee: 0, fare: RENTAL_RATES[t] * hours, perHour: RENTAL_RATES[t],
    surgeReason: null, available: state.byType[t].free,
  }));
  return { mode: "rental", hours, pickup, dropoff: { ...pickup }, stops: [], route: { coords: [[pickup.lat, pickup.lng], [pickup.lat, pickup.lng]], source: "none" }, km: 0, rush: false, options };
}
// Intercity: from anywhere in Dhaka to another city's centre, at a fixed price.
async function priceIntercity(b) {
  const pickup = resolvePlace(b.pickup, b.pickupId || b.from);
  if (!pickup) fail(400, "Choose a pickup point inside Dhaka.");
  const city = INTERCITY[b.city];
  if (!city) fail(400, "Choose a city.");
  const state = await fleetState();
  const dropoff = { name: `${city.name} city centre`, area: city.name, lat: city.lat, lng: city.lng };
  const options = INTERCITY_TYPES.map((t) => ({
    type: t, name: typesById[t].name, seats: typesById[t].seats, km: city.km, minutes: city.hours * 60,
    baseFare: city.prices[t], surge: 1, stopFee: 0, fare: city.prices[t], surgeReason: null, available: state.byType[t].free,
  }));
  return { mode: "intercity", city: b.city, cityName: city.name, pickup, dropoff, stops: [], route: { coords: [[pickup.lat, pickup.lng], [city.lat, city.lng]], source: "none" }, km: city.km, rush: false, options };
}
async function priceAny(b, when) {
  if (b.mode === "rental") return priceRental(b);
  if (b.mode === "intercity") return priceIntercity(b);
  const trip = await priceTrip(b, when);
  if (b.mode === "parcel") { trip.mode = "parcel"; trip.options = trip.options.filter((o) => PARCEL_TYPES.includes(o.type)); }
  return trip;
}
app.get("/quote", route(async (req, res) => res.json(await priceAny(req.query))));
app.post("/quote", route(async (req, res) => {
  await sweep();
  const trip = await priceAny(req.body || {}, parseSchedule(req.body && req.body.scheduledFor));
  // Plus members see their price; the real check happens when they book.
  if (req.body && req.body.plus) trip.options.forEach((o) => { o.plusDiscount = plusDiscountFor(o); });
  res.json(trip);
}));
app.get("/intercity", route(async (req, res) => {
  res.json(Object.entries(INTERCITY).map(([id, c]) => ({ id, name: c.name, km: c.km, hours: c.hours, from: c.prices.go })));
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

// Is this referral code real? (checked before an account is created)
app.get("/referrals/check", route(async (req, res) => {
  const code = String(req.query.code || "").trim().toUpperCase();
  const u = code && (await col("users").findOne({ referralCode: code }));
  if (!u) fail(404, "That referral code isn't valid. Check it or leave it empty.");
  res.json({ code, name: u.name.split(" ")[0] });
}));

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
// ---------------------------------------------------------------------------
// Ride rules: waiting time, cancellation and no-show fees
// ---------------------------------------------------------------------------
const FREE_WAIT_MIN = 5; // the driver waits this long for free after arriving
const WAIT_FEE_PER_MIN = 3; // then ৳3 a minute…
const WAIT_FEE_MAX = 60; // …up to ৳60
const LATE_CANCEL_AFTER_MIN = 3; // cancelling later than this after a driver accepts costs…
const LATE_CANCEL_FEE = 30; // …৳30
const ARRIVED_CANCEL_FEE = 50; // cancelling after the driver has arrived, or not showing up: ৳50
// Hourly rentals: price per hour by vehicle type; overtime per minute costs 25% more.
const RENTAL_HOURS = [2, 4, 8];
const RENTAL_RATES = { cng: 250, go: 450, premier: 650, xl: 750 };
const PARCEL_TYPES = ["moto", "go"];
const QUEUE_RADIUS_KM = 3; // a driver finishing a trip may accept one more request starting this close to the drop-off
const FAVOURITE_FIRST_SEC = 20; // a rider's online favourite drivers see the request first, for this long
const MAX_ONLINE_MIN = Number(process.env.MAX_ONLINE_MINUTES || 12 * 60); // daily driving limit
const RIDECHECK_STOP_MIN = Number(process.env.RIDECHECK_STOP_MIN || 8); // car hasn't moved for this long
const RIDECHECK_OFFROUTE_KM = 1; // car is this far from the planned route
const GENDERS = ["female", "male", "other"];
const CANCEL_REASONS = {
  rider: { changed_plans: "My plans changed", driver_far: "Driver is too far away", waited_long: "Waited too long", wrong_details: "Wrong pickup or destination", other_ride: "Found another ride", driver_asked: "Driver asked me to cancel", other: "Something else" },
  driver: { rider_unreachable: "Couldn't reach the rider", too_far: "Pickup is too far", vehicle_problem: "Problem with my vehicle", unsafe: "I felt unsafe", rider_asked: "Rider asked me to cancel", other: "Something else" },
};
const COMPLIMENTS = { conversation: "Great conversation", clean: "Clean car", safe: "Safe driving", navigation: "Knows the city", music: "Great music", extra_mile: "Went the extra mile" };
const PLUS_PRICE = 299; // ৳ for 30 days
const PLUS_OFF_PCT = 10, PLUS_OFF_MAX = 50;
// Intercity: fixed prices from Dhaka, tolls included (book at least 2 hours ahead)
const INTERCITY = {
  chattogram: { name: "Chattogram", lat: 22.3569, lng: 91.7832, km: 250, hours: 6, prices: { go: 9500, premier: 12500, xl: 14500 } },
  sylhet: { name: "Sylhet", lat: 24.8949, lng: 91.8687, km: 240, hours: 6, prices: { go: 9000, premier: 12000, xl: 14000 } },
  coxsbazar: { name: "Cox's Bazar", lat: 21.4272, lng: 92.0058, km: 400, hours: 10, prices: { go: 15000, premier: 19500, xl: 22500 } },
  rajshahi: { name: "Rajshahi", lat: 24.3745, lng: 88.6042, km: 255, hours: 6, prices: { go: 9500, premier: 12500, xl: 14500 } },
  khulna: { name: "Khulna", lat: 22.8456, lng: 89.5403, km: 230, hours: 5, prices: { go: 9000, premier: 12000, xl: 14000 } },
  mymensingh: { name: "Mymensingh", lat: 24.7471, lng: 90.4203, km: 120, hours: 3, prices: { go: 5000, premier: 6500, xl: 7500 } },
  cumilla: { name: "Cumilla", lat: 23.4607, lng: 91.1809, km: 100, hours: 3, prices: { go: 4200, premier: 5500, xl: 6500 } },
};
const INTERCITY_TYPES = ["go", "premier", "xl"];
const plusActive = (u) => !!(u && u.plusUntil && new Date(u.plusUntil).getTime() > Date.now());
// Jatrify Plus: no busy-time price, then 10% off (up to ৳50). Jatrify covers it, so the driver earns the full fare.
function plusDiscountFor(o) {
  const surgeAmt = o.surge > 1 ? Math.round(o.baseFare * o.surge) - o.baseFare : 0;
  return surgeAmt + Math.min(PLUS_OFF_MAX, Math.round(((o.fare - surgeAmt - (o.toll || 0)) * PLUS_OFF_PCT) / 100));
}
const monthStart = () => `${dhakaToday().slice(0, 7)}-01T00:00:00+06:00`;
const PREFS = ["quiet", "ac", "luggage", "pet"];

function cleanPhone(v) {
  const p = String(v || "").replace(/[\s-]/g, "");
  if (!p) return "";
  return /^(\+?880|0)1[3-9]\d{8}$/.test(p) ? p : null;
}
const destName = (ride) => (ride.mode === "rental" ? `${ride.hours}-hour rental` : ride.dropoff.name);

// Can this driver take this request? Returns null, or the reason they can't.
function blockReason(ride, driver) {
  if ((ride.blockedDrivers || []).includes(driver.email)) return "This rider can't be matched with you.";
  if (ride.womenOnly && driver.gender !== "female") return "This rider asked for a woman driver.";
  if (ride.priorityDrivers && ride.priorityUntil && Date.now() < new Date(ride.priorityUntil).getTime() && !ride.priorityDrivers.includes(driver.email))
    return "This request is offered to the rider's favourite drivers first. Try again in a few seconds.";
  return null;
}
// Destination filter: the trip should take the driver closer to where they're heading.
function towardDest(ride, dest) {
  if (ride.mode === "rental" || ride.mode === "intercity") return false;
  const before = straightKm(ride.pickup, dest);
  const after = straightKm(ride.dropoff, dest);
  return after <= 3 || after <= before - 1;
}
// Shortest distance (km) from a point to a route given as [[lat, lng], …]
function kmFromPath(pt, coords) {
  if (!coords || coords.length < 2) return 0;
  const k = 111.32;
  const cos = Math.cos((pt.lat * Math.PI) / 180);
  const P = (c) => ({ x: c[1] * k * cos, y: c[0] * k });
  const p = { x: pt.lng * k * cos, y: pt.lat * k };
  let best = Infinity;
  for (let i = 1; i < coords.length; i++) {
    const a = P(coords[i - 1]); const b = P(coords[i]);
    const dx = b.x - a.x; const dy = b.y - a.y;
    const L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  }
  return best;
}
// Driving-hours limit: minutes online today (Dhaka time)
const dhakaToday = () => new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
function onlineMinutesToday(u) {
  const day = dhakaToday();
  let m = u.onlineDay && u.onlineDay.date === day ? u.onlineDay.minutes : 0;
  if (u.online && u.onlineSince) {
    const midnight = new Date(`${day}T00:00:00+06:00`).getTime();
    m += Math.max(0, (Date.now() - Math.max(midnight, new Date(u.onlineSince).getTime())) / 60000);
  }
  return Math.round(m * 10) / 10;
}
async function goOffline(u) {
  await col("users").updateOne({ _id: u._id }, { $set: { online: false, onlineDay: { date: dhakaToday(), minutes: onlineMinutesToday(u) } }, $unset: { onlineSince: "" } });
}
const expired = (date) => !!date && date < dhakaToday();
const minsSince = (iso) => (Date.now() - new Date(iso).getTime()) / 60000;

function cancelFeeFor(ride) {
  if (ride.status !== "accepted" || ride.queued) return 0;
  if (ride.arrivedAt) return ARRIVED_CANCEL_FEE;
  return minsSince(ride.acceptedAt) > LATE_CANCEL_AFTER_MIN ? LATE_CANCEL_FEE : 0;
}

// Undo what booking took from the rider (credit, carried-over fee, promo use)
async function refundBooking(ride, extraFee = 0) {
  const inc = {};
  if (ride.creditUsed) inc.credit = ride.creditUsed;
  if (ride.previousFee || extraFee) inc.owedFee = (ride.previousFee || 0) + extraFee;
  if (Object.keys(inc).length) await col("users").updateOne({ email: ride.riderEmail }, { $inc: inc });
  if (ride.promoCode) await col("promos").updateOne({ code: ride.promoCode }, { $inc: { usedCount: -1 } });
}

// Tell free, online drivers with the right vehicle about a new request
async function alertDrivers(ride) {
  const s = await fleetState();
  const to = s.vehicles
    .filter((v) => v.type === ride.type && !s.busy.has(v.driverEmail) && s.drivers[v.driverEmail] && !blockReason({ ...ride, priorityUntil: null }, s.drivers[v.driverEmail]))
    .filter((v) => !ride.priorityDrivers || ride.priorityDrivers.includes(v.driverEmail))
    .map((v) => v.driverEmail).slice(0, 25);
  const what = ride.mode === "intercity" ? `Intercity: ${ride.pickup.name} → ${ride.cityName}` : ride.mode === "rental" ? `${ride.hours}-hour rental from ${ride.pickup.name}` : ride.mode === "parcel" ? `Parcel: ${ride.pickup.name} → ${ride.dropoff.name}` : `${ride.pickup.name} → ${ride.dropoff.name}`;
  notify(to, { title: ride.mode === "parcel" ? "New delivery request" : "New ride request", body: `${what} · ৳${ride.gross + (ride.waitFee || 0)}`, url: "/dashboard/drive", tag: "request" });
}

async function canSeeRide(req, ride) {
  const addr = me(req);
  return [ride.riderEmail, ride.driverEmail, ride.ownerEmail].includes(addr) || (ride.splitEmails || []).includes(addr) || (await amAdmin(req));
}

// ---------------------------------------------------------------------------
// Rides
// ---------------------------------------------------------------------------
app.post("/rides", route(async (req, res) => {
  await sweep(true);
  needVerified(req);
  const b = req.body || {};
  const rider = await getUser(b.riderEmail);
  if (!typesById[b.type]) fail(400, "Choose a ride type.");
  const method = ["bkash", "group"].includes(b.paymentMethod) ? b.paymentMethod : "cash";
  const when = parseSchedule(b.scheduledFor);
  if (b.mode === "intercity" && (!when || when.getTime() < Date.now() + 2 * 3600 * 1000 - 60000)) fail(400, "Book intercity trips at least 2 hours ahead.");
  if (when) {
    if ((await col("rides").countDocuments({ riderEmail: rider.email, status: "scheduled" })) >= 3) fail(409, "You can have up to 3 scheduled rides.");
  } else {
    if (await col("rides").findOne({ riderEmail: rider.email, status: { $in: ACTIVE_RIDE } })) fail(409, "You already have a ride in progress.");
    if (await col("rides").findOne({ riderEmail: rider.email, status: "completed", paid: false })) fail(409, "Please pay for your last trip before booking a new one.");
  }
  const mode = ["rental", "parcel", "intercity"].includes(b.mode) ? b.mode : "ride";
  if (mode === "intercity" && !INTERCITY_TYPES.includes(b.type)) fail(400, "Intercity trips are by Go, Premier or XL.");
  if (mode === "rental" && !RENTAL_RATES[b.type]) fail(400, "Rentals are available for CNG, Go, Premier and XL.");
  if (mode === "parcel" && !PARCEL_TYPES.includes(b.type)) fail(400, "Parcels go by Moto or Go.");
  const extras = { mode };
  if (mode === "parcel") {
    const p = b.parcel || {};
    const recipientName = String(p.recipientName || "").trim().slice(0, 40);
    const recipientPhone = cleanPhone(p.recipientPhone);
    const item = String(p.item || "").trim().slice(0, 80);
    if (!recipientName) fail(400, "Who should receive the parcel?");
    if (!recipientPhone) fail(400, "Add the receiver's mobile number (e.g. 01712345678).");
    if (!item) fail(400, "Say what you're sending, e.g. documents or a small box.");
    extras.parcel = { recipientName, recipientPhone, item, size: p.size === "medium" ? "medium" : "small" };
  }
  if (mode === "ride" && b.passenger && (b.passenger.name || b.passenger.phone)) {
    const name = String(b.passenger.name || "").trim().slice(0, 40);
    const phone = cleanPhone(b.passenger.phone);
    if (!name) fail(400, "Add the name of the person riding.");
    if (!phone) fail(400, "Add the rider's mobile number so the driver can reach them.");
    extras.passenger = { name, phone };
  }
  const prefs = {};
  for (const k of PREFS) if (b.prefs && b.prefs[k]) prefs[k] = true;
  if (Object.keys(prefs).length) extras.prefs = prefs;
  if (b.womenOnly) {
    if (rider.gender !== "female") fail(400, "Set your gender to female in Profile to ask for a woman driver.");
    extras.womenOnly = true;
  }
  const trip = await priceAny(b, when);
  const q = trip.options.find((o) => o.type === b.type);
  if (!q) fail(400, "That ride type isn't available for this trip.");
  if (mode === "rental") Object.assign(extras, { hours: trip.hours, perHour: q.perHour });
  if (mode === "intercity") Object.assign(extras, { city: trip.city, cityName: trip.cityName });
  if (q.toll) Object.assign(extras, { toll: q.toll, tolls: trip.tolls });
  if (trip.avoidTolls) extras.avoidTolls = true;
  // Family or business account pays
  if (method === "group") {
    const g = b.groupId ? await col("groups").findOne({ _id: toId(b.groupId) }) : null;
    if (!g) fail(400, "Choose a family or business account to pay with.");
    const m = (g.members || []).find((x) => x.email === rider.email && x.status === "active");
    if (!m && g.ownerEmail !== rider.email) fail(403, "You're not part of that account.");
    if (g.type === "family" && m && m.limit > 0) {
      const spent = sum(await col("rides").find({ "group.id": String(g._id), riderEmail: rider.email, status: { $in: ["completed", ...ACTIVE_RIDE] }, createdAt: { $gte: new Date(monthStart()).toISOString() } }).limit(2000).toArray(), (r) => r.fare);
      if (spent + q.fare > m.limit) fail(409, `This trip would go over your monthly family limit of ৳${m.limit} (৳${Math.max(0, m.limit - spent)} left).`);
    }
    extras.group = { id: String(g._id), type: g.type, name: g.name, ownerEmail: g.ownerEmail };
    if (g.type === "business" && b.tripNote) extras.tripNote = String(b.tripNote).trim().slice(0, 80);
  }
  // Favourite drivers who are free right now get the first chance to accept.
  const favs = rider.favouriteDrivers || [];
  if (favs.length && !when) {
    const st = await fleetState();
    const ready = st.vehicles.filter((v) => v.type === q.type && favs.includes(v.driverEmail) && !st.busy.has(v.driverEmail)
      && st.drivers[v.driverEmail] && !blockReason({ ...extras, blockedDrivers: rider.blockedDrivers }, st.drivers[v.driverEmail])).map((v) => v.driverEmail);
    if (ready.length) Object.assign(extras, { priorityDrivers: ready, priorityUntil: new Date(Date.now() + FAVOURITE_FIRST_SEC * 1000).toISOString() });
  }
  // Upfront price: if it went up since the rider saw it, ask them to confirm the new one.
  if (b.expectedFare != null && q.fare > Number(b.expectedFare))
    fail(409, `Prices changed while you were booking. ${q.name} is now ৳${q.fare}.`, "price_changed");
  const plusDiscount = plusActive(rider) ? plusDiscountFor(q) : 0;
  const promo = b.promoCode ? await checkPromo(b.promoCode, rider.email, q.fare - plusDiscount) : null;
  const afterPromo = q.fare - plusDiscount - (promo ? promo.discount : 0);
  const previousFee = rider.owedFee || 0;
  const creditUsed = b.useCredit ? Math.max(0, Math.min(rider.credit || 0, afterPromo)) : 0;
  if (creditUsed || previousFee) {
    const r = await col("users").updateOne({ _id: rider._id, credit: { $gte: creditUsed } }, { $inc: { credit: -creditUsed }, $set: { owedFee: 0 } });
    if (!r.matchedCount) fail(409, "Your credit balance changed. Please try again.");
  }
  const doc = {
    riderEmail: rider.email, riderName: rider.name, riderPhoto: rider.photo || "", riderPhone: rider.phone || rider.phonenumber || "",
    pickup: trip.pickup, dropoff: trip.dropoff, stops: trip.stops, route: trip.route,
    type: q.type, typeName: q.name, km: q.km, minutes: q.minutes,
    baseFare: q.baseFare, surge: q.surge, surgeReason: q.surgeReason, stopFee: q.stopFee,
    gross: q.fare, promoCode: promo ? promo.code : null, discount: promo ? promo.discount : 0,
    creditUsed, previousFee, waitFee: 0, plusDiscount,
    fare: afterPromo - creditUsed + previousFee, // gross stays the driver's fare; discounts are paid by Jatrify
    paymentMethod: method, paid: false, split: [], splitEmails: [],
    status: when ? "scheduled" : "requested", scheduledFor: when ? when.toISOString() : null,
    shareToken: crypto.randomBytes(12).toString("hex"), riderMsgs: 0, driverMsgs: 0,
    ...extras, pin: String(crypto.randomInt(0, 10000)).padStart(4, "0"), blockedDrivers: rider.blockedDrivers || [],
    createdAt: now(), requestedAt: when ? null : now(),
  };
  const r = await col("rides").insertOne(doc);
  if (promo) await col("promos").updateOne({ code: promo.code }, { $inc: { usedCount: 1 } });
  if (!when) alertDrivers(doc);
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
  if (!(await canSeeRide(req, ride))) fail(403, "This is not your ride.");
  res.json(await withLive(ride));
}));

app.patch("/rides/:id/accept", route(async (req, res) => {
  const driver = await requireRole(req.body.driverEmail, "driver");
  if (!driver.online) fail(409, "Go online to accept rides.");
  const vehicle = await driverVehicle(driver.email);
  if (!vehicle) fail(409, "You need an assigned vehicle.");
  const ride = await col("rides").findOne({ _id: toId(req.params.id) });
  if (!ride) fail(404, "Ride not found.");
  const why = blockReason(ride, driver);
  if (why) fail(ride.priorityDrivers ? 409 : 403, why);
  if (expired(driver.licenceExpiry)) fail(409, "Your driving licence has expired.", "licence_expired");
  // Busy? A driver near the end of a trip may queue one request that starts close to the drop-off.
  const current = await driverBusy(driver.email);
  let queuedAfter = null;
  if (current) {
    const long = (m) => m === "rental" || m === "intercity";
    const near = current.status === "ongoing" && !long(current.mode) && !long(ride.mode) && straightKm(current.dropoff, ride.pickup) <= QUEUE_RADIUS_KM;
    if (!near || (await driverQueued(driver.email))) fail(409, "Finish your current trip first.");
    queuedAfter = current;
  }
  // Pickup ETA from the driver's live position (city traffic ≈ 18 km/h), or a short estimate without GPS.
  const here = queuedAfter ? { lat: queuedAfter.dropoff.lat, lng: queuedAfter.dropoff.lng } : isFresh(driver.loc, 10 * 60 * 1000) ? driver.loc : null;
  let pickupEta = here ? Math.max(2, Math.min(40, Math.round(((straightKm(here, ride.pickup) * 1.35) / 18) * 60))) : 3 + (parseInt(String(ride._id).slice(-2), 16) % 4);
  if (queuedAfter) pickupEta += Math.max(2, Math.round(queuedAfter.minutes - minsSince(queuedAfter.startedAt)));
  const r = await col("rides").updateOne(
    { _id: ride._id, status: "requested", type: vehicle.type },
    { $set: {
      status: "accepted", acceptedAt: now(), pickupEta, driverStart: here ? { lat: here.lat, lng: here.lng } : null,
      driverEmail: driver.email, driverName: driver.name, driverPhoto: driver.photo || "",
      driverPhone: driver.phone || driver.phonenumber || "", ownerEmail: vehicle.ownerEmail,
      vehicle: { id: String(vehicle._id), model: vehicle.model, plate: vehicle.plate, color: vehicle.color, type: vehicle.type },
      ...(queuedAfter ? { queued: true, afterRideId: String(queuedAfter._id) } : {}),
    } }
  );
  if (!r.matchedCount) fail(409, "Another driver already took this ride.");
  await col("users").updateOne({ _id: driver._id }, { $inc: { accepts: 1 } });
  shareWithContacts(ride);
  notify(ride.riderEmail, { title: "Driver found", body: `${driver.name} ${queuedAfter ? "is finishing a nearby trip and will come next, in" : "is coming in"} about ${pickupEta} min · ${vehicle.color || ""} ${vehicle.model} ${vehicle.plate}`.replace(/\s+/g, " "), url: "/ride", tag: "ride" });
  res.json(await withLive(await col("rides").findOne({ _id: ride._id })));
}));

// Driver is at the pickup point: the free waiting time starts.
app.patch("/rides/:id/arrived", route(async (req, res) => {
  const addr = email(req.body.driverEmail);
  const r = await col("rides").updateOne({ _id: toId(req.params.id), driverEmail: addr, status: "accepted", queued: { $ne: true }, arrivedAt: { $exists: false } }, { $set: { arrivedAt: now() } });
  if (!r.matchedCount) fail(409, "This trip can't be updated right now.");
  const ride = await col("rides").findOne({ _id: toId(req.params.id) });
  notify(ride.riderEmail, { title: "Your driver has arrived", body: `${ride.vehicle.model} · ${ride.vehicle.plate}. Waiting is free for ${FREE_WAIT_MIN} minutes.`, url: "/ride", tag: "ride" });
  res.json(await withLive(ride));
}));

app.patch("/rides/:id/start", route(async (req, res) => {
  const addr = email(req.body.driverEmail);
  const ride = await col("rides").findOne({ _id: toId(req.params.id), driverEmail: addr, status: "accepted", queued: { $ne: true } });
  if (!ride) fail(409, "This trip can't be updated right now.");
  // Safety PIN: the rider tells the driver the 4-digit code before the trip starts.
  if (ride.pin && String(req.body.pin || "").trim() !== ride.pin) fail(400, "That PIN doesn't match. Ask the rider for the 4-digit PIN shown in their app.", "wrong_pin");
  const drv = await col("users").findOne({ email: addr });
  const startAt = drv && isFresh(drv.loc) ? { lat: drv.loc.lat, lng: drv.loc.lng } : { lat: ride.pickup.lat, lng: ride.pickup.lng };
  const waited = ride.arrivedAt ? Math.floor(minsSince(ride.arrivedAt)) - FREE_WAIT_MIN : 0;
  const waitFee = Math.max(0, Math.min(WAIT_FEE_MAX, waited * WAIT_FEE_PER_MIN));
  const r = await col("rides").updateOne({ _id: ride._id, status: "accepted" }, { $set: { status: "ongoing", startedAt: now(), waitFee, lastMove: { ...startAt, at: now() } }, $inc: { fare: waitFee } });
  if (!r.matchedCount) fail(409, "This trip can't be updated right now.");
  if (ride.group && ride.group.type === "family" && ride.group.ownerEmail !== ride.riderEmail)
    notify(ride.group.ownerEmail, { title: `${ride.riderName.split(" ")[0]} started a trip`, body: `${ride.pickup.name} → ${destName(ride)}. Tap to follow it live.`, url: `/trip/${ride.shareToken}` });
  notify(ride.riderEmail, { title: ride.mode === "parcel" ? "Parcel picked up" : "Trip started", body: `${ride.mode === "rental" ? `Your ${ride.hours}-hour rental has started.` : `Heading to ${ride.dropoff.name}.`}${waitFee ? ` Waiting time added: ৳${waitFee}.` : ""}`, url: "/ride", tag: "ride" });
  res.json(await withLive(await col("rides").findOne({ _id: ride._id })));
}));

app.patch("/rides/:id/complete", route(async (req, res) => {
  const addr = email(req.body.driverEmail);
  const ride = await col("rides").findOne({ _id: toId(req.params.id), driverEmail: addr, status: "ongoing" });
  if (!ride) fail(409, "This trip can't be updated right now.");
  const set = { status: "completed", completedAt: now() };
  // Rentals: minutes beyond the booked hours cost 25% more than the hourly rate.
  if (ride.mode === "rental" && ride.hours) {
    const over = Math.max(0, Math.ceil(minsSince(ride.startedAt) - ride.hours * 60));
    if (over) { set.overtimeMin = over; set.overtimeFee = Math.round(((over * ride.perHour) / 60) * 1.25); set.fare = ride.fare + set.overtimeFee; ride.fare = set.fare; }
  }
  // Split fare: everyone who accepted pays an equal share; the rider pays the rest.
  const split = (ride.split || []).map((p) => (p.status === "invited" ? { ...p, status: "expired" } : p));
  const sharers = split.filter((p) => p.status === "accepted");
  if (sharers.length) {
    const share = Math.round(ride.fare / (sharers.length + 1));
    split.forEach((p) => { if (p.status === "accepted") Object.assign(p, { share, paid: false }); });
    set.riderShare = ride.fare - share * sharers.length;
  }
  set.split = split;
  // Cash is collected by the driver at drop-off, so the trip is paid as soon as it ends.
  if (ride.paymentMethod === "cash" || ride.fare <= 0) Object.assign(set, { paid: true, paidAt: now() });
  // Family and business trips go on the account's bill
  if (ride.paymentMethod === "group" && ride.group) Object.assign(set, { paid: true, paidAt: now(), billedTo: ride.group.name });
  const r = await col("rides").updateOne({ _id: ride._id, status: "ongoing" }, { $set: set });
  if (!r.matchedCount) fail(409, "This trip can't be updated right now.");
  const done = await col("rides").findOne({ _id: ride._id });
  const due = done.riderShare != null ? done.riderShare : done.fare;
  if (ride.paymentMethod === "group" && ride.group) {
    await col("groups").updateOne({ _id: toId(ride.group.id) }, { $inc: { due: done.fare } });
    if (ride.group.ownerEmail !== ride.riderEmail) notify(ride.group.ownerEmail, { title: `${ride.riderName.split(" ")[0]}'s trip ended`, body: `${ride.pickup.name} → ${destName(ride)} · ৳${done.fare} billed to ${ride.group.name}.`, url: "/dashboard/groups" });
  }
  checkQuests(addr);
  // A trip the driver queued during this one becomes their current trip.
  const next = await col("rides").findOne({ driverEmail: addr, status: "accepted", queued: true });
  if (next) {
    const eta = Math.max(2, Math.round(((straightKm(ride.dropoff, next.pickup) * 1.35) / 18) * 60));
    await col("rides").updateOne({ _id: next._id }, { $set: { acceptedAt: now(), pickupEta: eta, driverStart: { lat: ride.dropoff.lat, lng: ride.dropoff.lng } }, $unset: { queued: "", afterRideId: "" } });
    notify(next.riderEmail, { title: "Your driver is on the way", body: `${next.driverName} finished the previous trip and is coming in about ${eta} min.`, url: "/ride", tag: "ride" });
  }
  notify(ride.riderEmail, { title: "You've arrived", body: done.billedTo ? `৳${done.fare} billed to ${done.billedTo}. Rate your trip with ${ride.driverName.split(" ")[0]}.` : done.paid ? `Paid ৳${done.fare} in cash. Rate your trip with ${ride.driverName.split(" ")[0]}.` : `Please pay ৳${due} with bKash.`, url: "/ride", tag: "ride" });
  sharers.forEach((p) => notify(p.email, { title: "Pay your share", body: `${ride.riderName} split the ride to ${ride.dropoff.name}. Your share is ৳${split.find((x) => x.email === p.email).share}.`, url: "/dashboard/trips" }));
  if (done.paid) emailReceipt(done);
  // Referral reward: the friend who invited this rider gets credit after their first trip.
  const rider = await col("users").findOne({ email: ride.riderEmail });
  if (rider && rider.referredBy && !rider.referralRewarded) {
    await col("users").updateOne({ _id: rider._id }, { $set: { referralRewarded: true } });
    await col("users").updateOne({ email: rider.referredBy }, { $inc: { credit: REFERRAL_CREDIT } });
    notify(rider.referredBy, { title: `You earned ৳${REFERRAL_CREDIT} credit`, body: `${rider.name} took their first Jatrify trip. Your credit is ready to use.`, url: "/ride" });
  }
  res.json(await withLive(done));
}));

app.patch("/rides/:id/cancel", route(async (req, res) => {
  const addr = email(req.body.email);
  const ride = await col("rides").findOne({ _id: toId(req.params.id) });
  if (!ride) fail(404, "Ride not found.");
  const role = ride.riderEmail === addr ? "rider" : ride.driverEmail === addr ? "driver" : null;
  if (role && req.body.reason) {
    const code = CANCEL_REASONS[role][req.body.reason] ? req.body.reason : "other";
    await col("cancellations").insertOne({ rideId: String(ride._id), role, email: addr, code, status: ride.status, at: now() });
    if (role === "rider") await col("rides").updateOne({ _id: ride._id }, { $set: { cancelReasonCode: code } });
  }
  if (ride.riderEmail === addr) {
    const fee = cancelFeeFor(ride);
    const r = await col("rides").updateOne(
      { _id: ride._id, status: { $in: ["scheduled", "requested", "accepted"] } },
      { $set: { status: "cancelled", cancelledBy: "rider", cancelledAt: now(), ...(fee ? { cancelFee: fee, cancelReason: `Cancelled after the driver ${ride.arrivedAt ? "arrived" : "was on the way"}. A ৳${fee} fee is added to your next trip.` } : {}) } }
    );
    if (!r.matchedCount) fail(409, "This ride can no longer be cancelled.");
    await refundBooking(ride, fee);
    if (ride.driverEmail && ride.status === "accepted") notify(ride.driverEmail, { title: "Ride cancelled by the rider", body: fee ? `You'll get the ৳${fee} cancellation fee.` : "You're free to take another request.", url: "/dashboard/drive" });
  } else if (ride.driverEmail === addr) {
    // A driver backing out puts the request back in the queue for other drivers.
    const r = await col("rides").updateOne(
      { _id: ride._id, status: "accepted", driverEmail: addr },
      { $set: { status: "requested", requestedAt: now() }, $unset: { driverEmail: "", driverName: "", driverPhoto: "", driverPhone: "", ownerEmail: "", vehicle: "", acceptedAt: "", pickupEta: "", driverStart: "", arrivedAt: "", queued: "", afterRideId: "" } }
    );
    if (!r.matchedCount) fail(409, "This ride can no longer be cancelled.");
    await col("users").updateOne({ email: addr }, { $inc: { driverCancels: 1 } });
    notify(ride.riderEmail, { title: "Finding you another driver", body: "Your driver couldn't make it. We're looking for someone else nearby.", url: "/ride", tag: "ride" });
    alertDrivers(ride);
  } else fail(403, "This is not your ride.");
  res.json(await col("rides").findOne({ _id: ride._id }));
}));

// The driver waited the full free time and the rider never came.
app.patch("/rides/:id/no-show", route(async (req, res) => {
  const addr = email(req.body.driverEmail);
  const ride = await col("rides").findOne({ _id: toId(req.params.id), driverEmail: addr, status: "accepted" });
  if (!ride) fail(409, "This trip can't be updated right now.");
  if (!ride.arrivedAt || minsSince(ride.arrivedAt) < FREE_WAIT_MIN) fail(409, `Wait at least ${FREE_WAIT_MIN} minutes after arriving before marking a no-show.`);
  await col("rides").updateOne({ _id: ride._id }, { $set: { status: "cancelled", cancelledBy: "driver", cancelledAt: now(), cancelFee: ARRIVED_CANCEL_FEE, cancelReason: `The rider didn't come to the pickup point. A ৳${ARRIVED_CANCEL_FEE} no-show fee is added to their next trip.` } });
  await refundBooking(ride, ARRIVED_CANCEL_FEE);
  notify(ride.riderEmail, { title: "Ride cancelled: no-show", body: `Your driver waited ${FREE_WAIT_MIN}+ minutes. A ৳${ARRIVED_CANCEL_FEE} fee is added to your next trip.`, url: "/dashboard/trips" });
  res.json(await col("rides").findOne({ _id: ride._id }));
}));

// bKash payment: by the rider (their part), or by a friend who agreed to split.
app.patch("/rides/:id/pay", route(async (req, res) => {
  const txn = String(req.body.transactionId || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{8,12}$/.test(txn)) fail(400, "Enter the 8–12 character bKash transaction ID.");
  const ride = await col("rides").findOne({ _id: toId(req.params.id) });
  if (!ride || ride.status !== "completed") fail(409, "This trip isn't finished yet.");
  const payer = me(req);
  if (payer === ride.riderEmail) {
    const r = await col("rides").updateOne({ _id: ride._id, paid: false }, { $set: { paid: true, paidAt: now(), transactionId: txn, paymentMethod: "bkash" } });
    if (!r.matchedCount) fail(409, "This trip is already paid.");
    const paid = await col("rides").findOne({ _id: ride._id });
    emailReceipt(paid);
    return res.json(paid);
  }
  const split = ride.split || [];
  const mine = split.find((p) => p.email === payer && p.status === "accepted");
  if (!mine) fail(403, "This is not your ride.");
  if (mine.paid) fail(409, "You've already paid your share.");
  Object.assign(mine, { paid: true, paidAt: now(), transactionId: txn });
  await col("rides").updateOne({ _id: ride._id }, { $set: { split } });
  notify(ride.riderEmail, { title: "Split payment received", body: `${mine.name} paid their ৳${mine.share} share.`, url: "/dashboard/trips" });
  res.json(await col("rides").findOne({ _id: ride._id }));
}));

// ---------------------------------------------------------------------------
// Split fare with other Jatrify users (bKash trips)
// ---------------------------------------------------------------------------
app.post("/rides/:id/split", route(async (req, res) => {
  const ride = await col("rides").findOne({ _id: toId(req.params.id), riderEmail: email(req.body.riderEmail) });
  if (!ride) fail(404, "Ride not found.");
  if (!["accepted", "ongoing"].includes(ride.status)) fail(409, "You can split once a driver is on the way, until the trip ends.");
  if (ride.paymentMethod !== "bkash") fail(409, "Fare splitting works for bKash trips, so everyone can pay their share.");
  const addr = email(req.body.inviteEmail);
  if (!addr || addr === ride.riderEmail) fail(400, "Enter a friend's Jatrify email.");
  const friend = await col("users").findOne({ email: addr });
  if (!friend) fail(404, "No Jatrify account uses that email. Ask your friend to sign up first.");
  const split = ride.split || [];
  if (split.some((p) => p.email === addr)) fail(409, "You've already invited this person.");
  if (split.filter((p) => p.status !== "declined").length >= 3) fail(409, "You can split with up to 3 people.");
  split.push({ email: addr, name: friend.name, status: "invited", invitedAt: now() });
  await col("rides").updateOne({ _id: ride._id }, { $set: { split, splitEmails: split.map((p) => p.email) } });
  notify(addr, { title: `${ride.riderName} wants to split a ride`, body: `${ride.pickup.name} → ${ride.dropoff.name}. Accept to pay an equal share with bKash.`, url: "/dashboard/trips" });
  res.json(await withLive(await col("rides").findOne({ _id: ride._id })));
}));

app.patch("/rides/:id/split", route(async (req, res) => {
  const addr = email(req.body.email);
  const ride = await col("rides").findOne({ _id: toId(req.params.id) });
  if (!ride) fail(404, "Ride not found.");
  const split = ride.split || [];
  const mine = split.find((p) => p.email === addr);
  if (!mine) fail(403, "You weren't invited to this ride.");
  if (mine.status !== "invited" || !["accepted", "ongoing"].includes(ride.status)) fail(409, "This split invite has ended.");
  mine.status = req.body.accept ? "accepted" : "declined";
  mine.respondedAt = now();
  await col("rides").updateOne({ _id: ride._id }, { $set: { split } });
  notify(ride.riderEmail, { title: `${mine.name} ${req.body.accept ? "accepted" : "declined"} your split`, body: req.body.accept ? "The fare will be shared when the trip ends." : "You'll pay their part.", url: "/ride" });
  res.json(light(await col("rides").findOne({ _id: ride._id })));
}));

// Rides other people asked me to split
app.get("/splits", route(async (req, res) => {
  const addr = email(req.query.email);
  res.json((await col("rides").find({ splitEmails: addr }).sort({ createdAt: -1 }).limit(50).toArray()).map(light));
}));

// Rider rates the driver, optionally with a tip.
app.patch("/rides/:id/rate", route(async (req, res) => {
  const rating = Number(req.body.rating);
  if (!(rating >= 1 && rating <= 5)) fail(400, "Rating must be between 1 and 5.");
  const tip = Math.max(0, Math.min(1000, Math.round(Number(req.body.tip) || 0)));
  const compliments = rating >= 4 && Array.isArray(req.body.compliments) ? [...new Set(req.body.compliments.filter((c) => COMPLIMENTS[c]))] : [];
  const r = await col("rides").updateOne(
    { _id: toId(req.params.id), riderEmail: email(req.body.riderEmail), status: "completed", rating: { $exists: false } },
    { $set: { rating: Math.round(rating), review: String(req.body.comment || "").trim().slice(0, 300), ratedAt: now(), ...(tip ? { tip } : {}), ...(compliments.length ? { compliments } : {}) } }
  );
  if (!r.matchedCount) fail(409, "This trip has already been rated.");
  const ride = await col("rides").findOne({ _id: toId(req.params.id) });
  notify(ride.driverEmail, { title: `${ride.riderName.split(" ")[0]} rated you ${Math.round(rating)}★`, body: tip ? `They also tipped you ৳${tip}.` : `${ride.pickup.name} → ${ride.dropoff.name}`, url: "/dashboard/earnings" });
  res.json({ ok: true, tip });
}));

// Tip after the trip (once, within 7 days)
app.patch("/rides/:id/tip", route(async (req, res) => {
  const tip = Math.round(Number(req.body.tip));
  if (!(tip >= 10 && tip <= 1000)) fail(400, "Tips are between ৳10 and ৳1,000.");
  const ride = await col("rides").findOne({ _id: toId(req.params.id), riderEmail: email(req.body.riderEmail), status: "completed" });
  if (!ride) fail(404, "Trip not found.");
  if (ride.tip) fail(409, "You've already tipped for this trip.");
  if (Date.now() - new Date(ride.completedAt).getTime() > 7 * 864e5) fail(409, "Tips can be added up to 7 days after the trip.");
  await col("rides").updateOne({ _id: ride._id, tip: { $exists: false } }, { $set: { tip, tipLaterAt: now() } });
  notify(ride.driverEmail, { title: `${ride.riderName.split(" ")[0]} sent you a ৳${tip} tip`, body: `For the trip ${ride.pickup.name} → ${destName(ride)}.`, url: "/dashboard/earnings" });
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
  notify(who === "rider" ? ride.driverEmail : ride.riderEmail, { title: `Message from ${String(msg.name || "").split(" ")[0]}`, body: text.slice(0, 120), url: who === "rider" ? "/dashboard/drive" : "/ride", tag: `chat-${ride._id}` });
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
    status: ride.status, pickup: ride.pickup, dropoff: ride.dropoff, stops: ride.stops || [], route: ride.route || null, mode: ride.mode || "ride", hours: ride.hours || null,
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
  const admins = (await col("users").find({ role: "admin" }).limit(50).toArray()).filter(isAdmin).map((u) => u.email);
  notify(admins, { title: "🚨 Safety alert", body: `${doc.byName} (${who}) · ${doc.ride.pickup} → ${doc.ride.dropoff}`, url: "/dashboard/safety", tag: "sos" });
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
// What a trip earns the driver before commission: the fare (before promos/credit) + waiting time.
// Tips and cancellation fees are added separately; tips are never commissioned.
const fareEarned = (r) => gross(r) + (r.waitFee || 0) + (r.overtimeFee || 0);
const COMMISSION_PCT = Math.max(0, Math.min(50, Number(process.env.COMMISSION_PCT || 20)));
async function driverMoney(addr) {
  const done = await col("rides").find({ driverEmail: addr, status: "completed" }).limit(5000).toArray();
  const fees = await col("rides").find({ driverEmail: addr, status: "cancelled", cancelFee: { $gt: 0 } }).limit(5000).toArray();
  const fares = sum(done, fareEarned) + sum(fees, (r) => r.cancelFee);
  const tips = sum(done, (r) => r.tip || 0);
  const tolls = sum(done, (r) => r.toll || 0); // passed straight to the toll plaza, so no commission
  const commission = Math.round(((fares - tolls) * COMMISSION_PCT) / 100);
  const bonuses = sum(await col("bonuses").find({ driverEmail: addr }).limit(5000).toArray(), (x) => x.amount);
  const paidOut = sum(await col("payouts").find({ driverEmail: addr }).limit(5000).toArray(), (p) => p.amount);
  const net = fares - commission + tips + bonuses;
  return { done, fees, fares, tips, tolls, bonuses, commission, net, paidOut, balance: net - paidOut };
}
const sum = (rides, f) => rides.reduce((s, r) => s + f(r), 0);
const avg = (rides, key) => {
  const rated = rides.filter((r) => r[key]);
  return { rating: rated.length ? round1(sum(rated, (r) => r[key]) / rated.length) : null, ratingCount: rated.length };
};

app.get("/stats/driver/:email", route(async (req, res) => {
  const addr = email(req.params.email);
  const m = await driverMoney(addr);
  // Riders see a driver's rating and trip count only; earnings are for the driver and admins.
  const compliments = {};
  m.done.forEach((r) => (r.compliments || []).forEach((c) => { compliments[c] = (compliments[c] || 0) + 1; }));
  const badges = Object.entries(compliments).sort((a, b) => b[1] - a[1]).map(([id, count]) => ({ id, label: COMPLIMENTS[id], count }));
  if (!req.auth || (req.auth.email !== addr && !(await amAdmin(req)))) return res.json({ trips: m.done.length, ...avg(m.done, "rating"), badges: badges.slice(0, 3) });
  const todays = m.done.filter((r) => dhakaDate(r.completedAt) === today());
  const todayFees = m.fees.filter((r) => dhakaDate(r.cancelledAt) === today());
  res.json({
    trips: m.done.length, earnings: m.fares + m.tips, tips: m.tips, fees: sum(m.fees, (r) => r.cancelFee),
    commissionPct: COMMISSION_PCT, commission: m.commission, net: m.net, paidOut: m.paidOut, balance: m.balance,
    bonuses: m.bonuses, tolls: m.tolls, badges,
    todayTrips: todays.length, todayEarnings: sum(todays, (r) => fareEarned(r) + (r.tip || 0)) + sum(todayFees, (r) => r.cancelFee),
    ...avg(m.done, "rating"), ...(await driverWeek(addr, m)),
  });
}));

// Last 7 days of earnings, and how reliably the driver finishes the trips they accept
async function driverWeek(addr, m) {
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const date = new Date(Date.now() + 6 * 3600 * 1000 - i * 864e5).toISOString().slice(0, 10);
    const d = m.done.filter((r) => dhakaDate(r.completedAt) === date);
    const f = m.fees.filter((r) => dhakaDate(r.cancelledAt) === date);
    week.push({ date, trips: d.length, earnings: sum(d, (r) => fareEarned(r) + (r.tip || 0)) + sum(f, (r) => r.cancelFee) });
  }
  const u = (await col("users").findOne({ email: addr })) || {};
  const accepts = u.accepts || 0;
  const cancels = u.driverCancels || 0;
  return {
    week, weekEarnings: sum(week, (d) => d.earnings), weekTrips: sum(week, (d) => d.trips),
    accepts, driverCancels: cancels, cancelRate: accepts ? Math.round((cancels / accepts) * 100) : null,
    onlineMinutes: onlineMinutesToday(u), maxOnlineMinutes: MAX_ONLINE_MIN,
  };
}

app.get("/stats/rider/:email", route(async (req, res) => {
  const addr = email(req.params.email);
  const rides = await col("rides").find({ riderEmail: addr }).limit(5000).toArray();
  const done = rides.filter((r) => r.status === "completed");
  res.json({
    trips: done.length, spent: sum(done, (r) => (r.fare || 0) + (r.tip || 0)), saved: sum(done, (r) => (r.discount || 0) + (r.creditUsed || 0)),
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
    trips: done.length, earnings: sum(done, fareEarned),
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
    completed: done.length, revenue: sum(done, fareEarned), discounts: sum(done, (r) => (r.discount || 0) + (r.creditUsed || 0) + (r.plusDiscount || 0)),
    plusMembers: users.filter(plusActive).length,
    plusRevenue: sum(await col("plusPayments").find({}).limit(20000).toArray(), (p) => p.amount),
    pendingLicences: users.filter((u) => u.role === "driver" && u.licenceDocId && (u.licenceStatus || "pending") === "pending").length,
    // Same per-driver rounding as the payouts page, cancellation fees included
    commission: await (async () => {
      let total = 0;
      for (const d of users.filter((u) => u.role === "driver")) total += (await driverMoney(d.email)).commission;
      return total;
    })(),
    commissionPct: COMMISSION_PCT,
    openTickets: await col("tickets").countDocuments({ status: "open" }),
    suspended: users.filter((u) => u.suspended).length,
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
// Notifications: in-app bell + phone/desktop push
// ---------------------------------------------------------------------------
app.get("/push/key", route(async (req, res) => res.json({ publicKey: pushPublicKey() })));

app.post("/push/subscribe", route(async (req, res) => {
  const sub = (req.body && req.body.subscription) || {};
  if (!/^https:\/\//.test(String(sub.endpoint || ""))) fail(400, "Invalid push subscription.");
  const existing = await col("pushSubs").findOne({ endpoint: sub.endpoint });
  if (existing) {
    await col("pushSubs").updateOne({ endpoint: sub.endpoint }, { $set: { email: me(req) } });
    return res.json({ inboxId: existing.inboxId });
  }
  const doc = { email: me(req), endpoint: sub.endpoint, inboxId: crypto.randomBytes(16).toString("hex"), lastFetched: now(), createdAt: now() };
  await col("pushSubs").insertOne(doc);
  res.status(201).json({ inboxId: doc.inboxId });
}));

app.post("/push/unsubscribe", route(async (req, res) => {
  await col("pushSubs").deleteOne({ endpoint: String(req.body.endpoint || ""), email: me(req) });
  res.json({ ok: true });
}));

// The service worker calls this when a push arrives, to get the message text.
app.get("/push/inbox/:id", route(async (req, res) => {
  const sub = await col("pushSubs").findOne({ inboxId: String(req.params.id) });
  if (!sub) return res.json([]);
  const list = await col("notifications").find({ email: sub.email, createdAt: { $gt: sub.lastFetched } }).sort({ createdAt: 1 }).limit(5).toArray();
  await col("pushSubs").updateOne({ inboxId: sub.inboxId }, { $set: { lastFetched: now() } });
  res.json(list.map((n) => ({ title: n.title, body: n.body, url: n.url, tag: n.tag })));
}));

app.get("/notifications", route(async (req, res) => {
  const items = await col("notifications").find({ email: me(req) }).sort({ createdAt: -1 }).limit(30).toArray();
  res.json({ unread: items.filter((n) => !n.read).length, items });
}));

app.patch("/notifications/read", route(async (req, res) => {
  await col("notifications").updateMany({ email: me(req), read: false }, { $set: { read: true } });
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------------
// Help & support tickets
// ---------------------------------------------------------------------------
const TICKET_TYPES = {
  lost: "I lost an item", trip: "Problem with a trip", payment: "Payment or fare",
  behaviour: "Driver or rider behaviour", account: "My account", app: "The app isn't working", other: "Something else",
};
const adminEmails = async () => (await col("users").find({ role: "admin" }).limit(50).toArray()).filter(isAdmin).map((u) => u.email);

app.post("/tickets", route(async (req, res) => {
  const u = await getUser(me(req));
  const b = req.body || {};
  if (!TICKET_TYPES[b.category]) fail(400, "Choose what you need help with.");
  const text = String(b.message || "").trim().slice(0, 2000);
  if (text.length < 5) fail(400, "Tell us a little more about the problem.");
  let ride = null;
  if (b.rideId) {
    const r = await col("rides").findOne({ _id: toId(b.rideId) });
    if (!r || !(await canSeeRide(req, r))) fail(404, "Trip not found.");
    ride = { id: String(r._id), pickup: r.pickup.name, dropoff: r.dropoff.name, date: r.createdAt, driverName: r.driverName || null, riderName: r.riderName, vehicle: r.vehicle ? `${r.vehicle.model} · ${r.vehicle.plate}` : null, fare: r.fare };
  }
  const doc = {
    email: u.email, name: u.name, role: isAdmin(u) ? "admin" : normaliseRole(u.role), category: b.category, categoryLabel: TICKET_TYPES[b.category],
    ride, status: "open", messages: [{ from: "user", name: u.name, text, at: now() }], userUnread: false, createdAt: now(), updatedAt: now(),
  };
  const r = await col("tickets").insertOne(doc);
  notify(await adminEmails(), { title: `Support: ${doc.categoryLabel}`, body: `${u.name}: ${text.slice(0, 100)}`, url: "/dashboard/support" });
  res.status(201).json({ ...doc, _id: r.insertedId });
}));

app.get("/tickets", route(async (req, res) => {
  let q;
  if (req.query.admin) { await requireRole(req.query.admin, "admin"); q = req.query.status ? { status: req.query.status } : {}; }
  else q = { email: me(req) };
  res.json(await col("tickets").find(q).sort({ updatedAt: -1 }).limit(200).toArray());
}));

app.post("/tickets/:id/reply", route(async (req, res) => {
  const t = await col("tickets").findOne({ _id: toId(req.params.id) });
  if (!t) fail(404, "Request not found.");
  const staff = await amAdmin(req);
  if (!staff && t.email !== me(req)) fail(403, "This is not your request.");
  const text = String(req.body.text || "").trim().slice(0, 2000);
  if (!text) fail(400, "Type a reply.");
  const u = await getUser(me(req));
  const asSupport = staff && t.email !== me(req);
  await col("tickets").updateOne({ _id: t._id }, {
    $push: { messages: { from: asSupport ? "support" : "user", name: asSupport ? "Jatrify Support" : u.name, text, at: now() } },
    $set: { status: asSupport ? "answered" : "open", updatedAt: now(), userUnread: asSupport },
  });
  if (asSupport) notify(t.email, { title: "Jatrify Support replied", body: text.slice(0, 120), url: "/dashboard/help" });
  else notify(await adminEmails(), { title: `Support reply from ${u.name}`, body: text.slice(0, 120), url: "/dashboard/support" });
  res.json(await col("tickets").findOne({ _id: t._id }));
}));

app.patch("/tickets/:id", route(async (req, res) => {
  const t = await col("tickets").findOne({ _id: toId(req.params.id) });
  if (!t) fail(404, "Request not found.");
  if (t.email !== me(req) && !(await amAdmin(req))) fail(403, "This is not your request.");
  const set = { updatedAt: now() };
  if (req.body.status === "closed") set.status = "closed";
  if (req.body.read) set.userUnread = false;
  await col("tickets").updateOne({ _id: t._id }, { $set: set });
  res.json(await col("tickets").findOne({ _id: t._id }));
}));

// ---------------------------------------------------------------------------
// Documents: driving licence (drivers) and registration paper (owners).
// Photos are shrunk in the browser and stored in the database (no file service needed).
// ---------------------------------------------------------------------------
app.post("/documents", route(async (req, res) => {
  const u = await getUser(me(req));
  const kind = req.body.kind;
  if (kind === "licence" && normaliseRole(u.role) !== "driver") fail(403, "Only drivers upload a licence.");
  if (kind === "registration" && normaliseRole(u.role) !== "owner") fail(403, "Only fleet owners upload registration papers.");
  if (!["licence", "registration"].includes(kind)) fail(400, "Unknown document type.");
  const data = String(req.body.data || "");
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data)) fail(400, "Upload a JPG, PNG or WebP photo.");
  if (data.length > 700000) fail(413, "That photo is too large. Try a smaller one.");
  const expiresAt = String(req.body.expiresAt || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresAt) || Number.isNaN(new Date(expiresAt).getTime())) fail(400, "Enter the expiry date printed on the document.");
  if (expiresAt < dhakaToday()) fail(400, "That document has already expired. Upload a valid one.");
  const doc = { ownerEmail: u.email, kind, data, size: data.length, expiresAt, createdAt: now() };
  const r = await col("documents").insertOne(doc);
  if (kind === "licence") {
    if (u.licenceDocId) await col("documents").deleteOne({ _id: toId(u.licenceDocId) });
    await col("users").updateOne({ _id: u._id }, { $set: { licenceDocId: String(r.insertedId), licenceExpiry: expiresAt, licenceStatus: "pending" }, $unset: { licenceWarned: "", licenceReason: "" } });
    const admins = (await col("users").find({ role: "admin" }).limit(50).toArray()).filter(isAdmin).map((x) => x.email);
    notify(admins, { title: "Licence to check", body: `${u.name} uploaded a driving licence.`, url: "/dashboard/licences" });
  }
  res.status(201).json({ _id: r.insertedId, kind, expiresAt, createdAt: doc.createdAt });
}));

app.get("/documents/:id", route(async (req, res) => {
  const d = await col("documents").findOne({ _id: toId(req.params.id) });
  if (!d) fail(404, "Document not found.");
  const addr = me(req);
  let ok = d.ownerEmail === addr || (await amAdmin(req));
  // Owners may see the licence of a driver who applied to them
  if (!ok && d.kind === "licence") ok = !!(await col("applications").findOne({ driverEmail: d.ownerEmail, ownerEmail: addr }));
  if (!ok) fail(403, "You can't view this document.");
  res.json({ _id: d._id, kind: d.kind, data: d.data, expiresAt: d.expiresAt || null, createdAt: d.createdAt });
}));

// ---------------------------------------------------------------------------
// Admin tools: charts, suspending accounts, driver payouts
// ---------------------------------------------------------------------------
app.get("/admin/charts", route(async (req, res) => {
  await requireRole(req.query.admin, "admin");
  const days = Math.max(7, Math.min(60, Number(req.query.days) || 14));
  const keys = [];
  for (let i = days - 1; i >= 0; i--) keys.push(dhakaDate(new Date(Date.now() - i * 864e5).toISOString()));
  const rows = Object.fromEntries(keys.map((k) => [k, { date: k, trips: 0, revenue: 0, signups: 0, cancelled: 0 }]));
  const since = new Date(Date.now() - (days + 1) * 864e5).toISOString();
  for (const r of await col("rides").find({ createdAt: { $gte: since } }).limit(20000).toArray()) {
    if (r.status === "completed" && rows[dhakaDate(r.completedAt)]) { rows[dhakaDate(r.completedAt)].trips += 1; rows[dhakaDate(r.completedAt)].revenue += fareEarned(r); }
    if (r.status === "cancelled" && rows[dhakaDate(r.cancelledAt)]) rows[dhakaDate(r.cancelledAt)].cancelled += 1;
  }
  for (const u of await col("users").find({ createdAt: { $gte: since } }).limit(20000).toArray()) if (rows[dhakaDate(u.createdAt)]) rows[dhakaDate(u.createdAt)].signups += 1;
  res.json(keys.map((k) => rows[k]));
}));

app.patch("/admin/users/:target/suspend", route(async (req, res) => {
  const admin = await requireRole(req.body.admin, "admin");
  const u = await getUser(decodeURIComponent(req.params.target));
  if (u.email === admin.email) fail(400, "You can't suspend yourself.");
  const suspended = !!req.body.suspended;
  const set = suspended ? { suspended: true, suspendReason: String(req.body.reason || "").trim().slice(0, 200), suspendedAt: now(), online: false } : { suspended: false, suspendReason: "" };
  await col("users").updateOne({ _id: u._id }, { $set: set });
  notify(u.email, { title: suspended ? "Your account is suspended" : "Your account is active again", body: suspended ? (set.suspendReason || "Contact support from the Help page.") : "You can use Jatrify as normal.", url: "/dashboard/help" });
  res.json(publicUser({ ...u, ...set }));
}));

app.get("/admin/payouts", route(async (req, res) => {
  await requireRole(req.query.admin, "admin");
  const drivers = await col("users").find({ role: "driver" }).limit(2000).toArray();
  const rows = [];
  for (const d of drivers) {
    const m = await driverMoney(d.email);
    const last = await col("payouts").find({ driverEmail: d.email }).sort({ createdAt: -1 }).limit(1).toArray();
    rows.push({ email: d.email, name: d.name, phone: d.phone || "", trips: m.done.length, fares: m.fares, tips: m.tips, commission: m.commission, net: m.net, paidOut: m.paidOut, balance: m.balance, lastPayoutAt: last[0] ? last[0].createdAt : null });
  }
  res.json({ commissionPct: COMMISSION_PCT, rows: rows.sort((a, b) => b.balance - a.balance) });
}));

app.post("/admin/payouts", route(async (req, res) => {
  const admin = await requireRole(req.body.admin, "admin");
  const driver = await requireRole(req.body.payee, "driver").catch(() => fail(404, "Driver not found."));
  const amount = Math.round(Number(req.body.amount));
  if (!(amount > 0 && amount <= 1000000)) fail(400, "Enter the amount you paid.");
  const doc = { driverEmail: driver.email, driverName: driver.name, amount, note: String(req.body.note || "").trim().slice(0, 200), by: admin.name, createdAt: now() };
  await col("payouts").insertOne(doc);
  notify(driver.email, { title: `Payout sent: ৳${amount}`, body: doc.note || "Jatrify sent your earnings.", url: "/dashboard/earnings" });
  res.status(201).json(doc);
}));

app.get("/payouts", route(async (req, res) => {
  res.json(await col("payouts").find({ driverEmail: email(req.query.driver) }).sort({ createdAt: -1 }).limit(100).toArray());
}));

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
// Two starter promo codes so riders can try discounts right away (admins can switch them off).
// ---------------------------------------------------------------------------
// Rider: favourite and blocked drivers
// ---------------------------------------------------------------------------
app.get("/users/:email/drivers", route(async (req, res) => {
  const u = await getUser(req.params.email);
  const emails = [...new Set([...(u.favouriteDrivers || []), ...(u.blockedDrivers || [])])];
  const people = emails.length ? await col("users").find({ email: { $in: emails } }).limit(100).toArray() : [];
  const by = Object.fromEntries(people.map((p) => [p.email, p]));
  const row = (e, list) => ({ email: e, list, name: (by[e] && by[e].name) || e, photo: (by[e] && by[e].photo) || "" });
  res.json([...(u.favouriteDrivers || []).map((e) => row(e, "favourite")), ...(u.blockedDrivers || []).map((e) => row(e, "blocked"))]);
}));
// {target, list: favourite|blocked, on}
app.post("/users/:email/drivers", route(async (req, res) => {
  const u = await getUser(req.params.email);
  const target = email(req.body.target);
  const list = req.body.list === "blocked" ? "blocked" : "favourite";
  if (req.body.on) {
    const d = await col("users").findOne({ email: target });
    if (!d || normaliseRole(d.role) !== "driver") fail(404, "Driver not found.");
    if (!(await col("rides").findOne({ riderEmail: u.email, driverEmail: target, status: "completed" }))) fail(403, "You can only save drivers you've ridden with.");
  }
  const fav = new Set(u.favouriteDrivers || []);
  const blk = new Set(u.blockedDrivers || []);
  (list === "favourite" ? fav : blk)[req.body.on ? "add" : "delete"](target);
  if (req.body.on) (list === "favourite" ? blk : fav).delete(target); // a driver can't be both
  if (fav.size > 20 || blk.size > 50) fail(400, "That list is full.");
  const set = { favouriteDrivers: [...fav], blockedDrivers: [...blk] };
  await col("users").updateOne({ _id: u._id }, { $set: set });
  res.json(publicUser({ ...u, ...set }));
}));

// ---------------------------------------------------------------------------
// Drivers: destination filter and demand heatmap
// ---------------------------------------------------------------------------
app.patch("/driver/:email/destination", route(async (req, res) => {
  const u = await requireRole(req.params.email, "driver");
  let destFilter = null;
  if (req.body.place) {
    const p = cleanPlace(req.body.place);
    if (!p) fail(400, "Choose a place inside Dhaka.");
    destFilter = { ...p, setAt: now() };
  }
  await col("users").updateOne({ _id: u._id }, { $set: { destFilter } });
  res.json({ destFilter });
}));

// Where riders have asked for rides in the last hour (cells of about 1 km), plus busy-time prices.
app.get("/drivers/heatmap", route(async (req, res) => {
  const u = await requireRole(req.query.driver, "driver");
  const since = new Date(Date.now() - 60 * 60000).toISOString();
  const recent = await col("rides").find({ createdAt: { $gte: since } }).limit(5000).toArray();
  const cells = {};
  for (const r of recent) {
    if (!r.pickup) continue;
    const key = `${Math.round(r.pickup.lat / 0.01)}:${Math.round(r.pickup.lng / 0.01)}`;
    const c = (cells[key] = cells[key] || { lat: Math.round(r.pickup.lat / 0.01) * 0.01, lng: Math.round(r.pickup.lng / 0.01) * 0.01, count: 0, open: 0 });
    c.count += 1;
    if (r.status === "requested") c.open += 1;
  }
  const st = await fleetState();
  const rush = isRushHour(new Date());
  const vehicle = await driverVehicle(u.email);
  const surge = Object.fromEntries(Object.keys(typesById).map((t) => [t, surgeFor({ rush, ...st.byType[t] })]));
  res.json({ cells: Object.values(cells).sort((a, b) => b.count - a.count).slice(0, 40), surge, myType: vehicle ? vehicle.type : null, rush });
}));

// ---------------------------------------------------------------------------
// RideCheck answer: "I'm OK" or "Get help" (which raises a safety alert)
// ---------------------------------------------------------------------------
app.patch("/rides/:id/check", route(async (req, res) => {
  const addr = email(req.body.email);
  const ride = await col("rides").findOne({ _id: toId(req.params.id), riderEmail: addr });
  if (!ride) fail(404, "Ride not found.");
  if (!ride.check || !ride.check.open) fail(409, "There's nothing to answer right now.");
  const ok = !!req.body.ok;
  await col("rides").updateOne({ _id: ride._id }, { $set: { check: { ...ride.check, open: false, answer: ok ? "ok" : "help", answeredAt: now() } } });
  if (!ok) {
    const doc = {
      rideId: String(ride._id), byEmail: addr, byName: ride.riderName, role: "rider",
      note: `RideCheck: the car ${ride.check.kind === "stopped" ? "stopped for a long time" : "left the planned route"} and the rider asked for help.`,
      location: null, status: "open", createdAt: now(),
      ride: { status: ride.status, pickup: ride.pickup.name, dropoff: ride.dropoff.name, riderName: ride.riderName, riderPhone: ride.riderPhone, driverName: ride.driverName || null, driverPhone: ride.driverPhone || null, vehicle: ride.vehicle ? `${ride.vehicle.model} · ${ride.vehicle.plate}` : null },
    };
    await col("incidents").insertOne(doc);
    const admins = (await col("users").find({ role: "admin" }).limit(50).toArray()).filter(isAdmin).map((u) => u.email);
    notify(admins, { title: "🚨 RideCheck: rider needs help", body: `${ride.riderName} · ${ride.pickup.name} → ${ride.dropoff.name}`, url: "/dashboard/safety", tag: "sos" });
  }
  res.json(await withLive(await col("rides").findOne({ _id: ride._id })));
}));

// ---------------------------------------------------------------------------
// In-app calls (WebRTC). The server only passes the connection messages between
// rider and driver; the audio goes directly between the two browsers.
// ---------------------------------------------------------------------------
const CALL_KINDS = ["offer", "answer", "ice", "end", "decline"];
let callSeq = 0;
app.post("/rides/:id/call", route(async (req, res) => {
  const addr = email(req.body.email);
  const ride = await col("rides").findOne({ _id: toId(req.params.id) });
  if (!ride) fail(404, "Ride not found.");
  const who = participant(ride, addr);
  if (!who) fail(403, "This is not your ride.");
  if (!["accepted", "ongoing"].includes(ride.status)) fail(409, "Calls work only during a trip.");
  const kind = req.body.kind;
  if (!CALL_KINDS.includes(kind)) fail(400, "Unknown call message.");
  const data = req.body.data == null ? null : req.body.data;
  if (JSON.stringify(data || "").length > 20000) fail(413, "Call message too large.");
  const to = who === "rider" ? ride.driverEmail : ride.riderEmail;
  const msg = { rideId: String(ride._id), from: addr, to, kind, data, seq: Date.now() * 1000 + (callSeq++ % 1000), at: now() };
  await col("calls").insertOne(msg);
  if (kind === "offer") {
    const name = who === "rider" ? ride.riderName : ride.driverName;
    notify(to, { title: `Incoming call from ${name}`, body: "Open Jatrify to answer.", url: who === "rider" ? "/dashboard/drive" : "/ride", tag: "call" });
  }
  res.status(201).json({ seq: msg.seq });
}));
app.get("/rides/:id/call", route(async (req, res) => {
  const addr = email(req.query.email);
  const ride = await col("rides").findOne({ _id: toId(req.params.id) });
  if (!ride || !participant(ride, addr)) fail(403, "This is not your ride.");
  const after = Number(req.query.after) || 0;
  const fresh = new Date(Date.now() - 2 * 60000).toISOString();
  const list = await col("calls").find({ rideId: String(ride._id), to: addr, seq: { $gt: after }, at: { $gte: fresh } }).limit(200).toArray();
  res.json(list.sort((a, b) => a.seq - b.seq).map(({ kind, data, seq, from }) => ({ kind, data, seq, from })));
}));

// ---------------------------------------------------------------------------
// Admin: live city map, refunds, renewing vehicle papers
// ---------------------------------------------------------------------------
app.get("/admin/live", route(async (req, res) => {
  await requireRole(req.query.admin, "admin");
  const st = await fleetState();
  const vehicleBy = Object.fromEntries(st.vehicles.map((v) => [v.driverEmail, v]));
  const drivers = Object.values(st.drivers).filter((d) => isFresh(d.loc, 10 * 60 * 1000)).map((d) => ({
    email: d.email, name: d.name, lat: d.loc.lat, lng: d.loc.lng, heading: d.loc.heading,
    type: vehicleBy[d.email] ? vehicleBy[d.email].type : null, plate: vehicleBy[d.email] ? vehicleBy[d.email].plate : null, busy: st.busy.has(d.email),
  }));
  const rides = (await col("rides").find({ status: { $in: ACTIVE_RIDE } }).limit(500).toArray()).map((r) => ({
    _id: r._id, status: r.status, mode: r.mode || "ride", type: r.type, typeName: r.typeName, pickup: r.pickup, dropoff: r.dropoff,
    riderName: r.riderName, driverName: r.driverName || null, fare: r.fare, createdAt: r.createdAt, check: r.check && r.check.open ? r.check.kind : null,
  }));
  res.json({ drivers, rides, at: now() });
}));

// {admin, payee, amount, note, ticketId?, rideId?}: adds Jatrify credit
app.post("/admin/refund", route(async (req, res) => {
  const admin = await requireRole(req.body.admin, "admin");
  const payee = await getUser(req.body.payee);
  const amount = Math.round(Number(req.body.amount));
  if (!(amount >= 1 && amount <= 5000)) fail(400, "Refunds are between ৳1 and ৳5,000.");
  const note = String(req.body.note || "").trim().slice(0, 200);
  await col("users").updateOne({ _id: payee._id }, { $inc: { credit: amount } });
  await col("refunds").insertOne({ email: payee.email, amount, note, ticketId: req.body.ticketId || null, rideId: req.body.rideId || null, by: admin.email, createdAt: now() });
  if (req.body.ticketId) {
    const t = await col("tickets").findOne({ _id: toId(req.body.ticketId) });
    if (t) await col("tickets").updateOne({ _id: t._id }, { $set: { status: "answered", userUnread: true, updatedAt: now() }, $push: { messages: { from: "support", name: "Jatrify Support", text: `We've added ৳${amount} Jatrify credit to your account${note ? `: ${note}` : "."} It comes off your next trip automatically.`, at: now() } } });
  }
  notify(payee.email, { title: `৳${amount} credit added`, body: note || "A refund from Jatrify support. It comes off your next trip automatically.", url: "/dashboard/profile" });
  res.status(201).json({ email: payee.email, amount, credit: (payee.credit || 0) + amount });
}));

// Owner uploads renewed registration papers for a vehicle
app.patch("/vehicles/:id/registration", route(async (req, res) => {
  const owner = await requireRole(req.body.ownerEmail, "owner");
  const v = await col("vehicles").findOne({ _id: toId(req.params.id), ownerEmail: owner.email });
  if (!v) fail(404, "Vehicle not found.");
  const d = await col("documents").findOne({ _id: toId(req.body.registrationDocId), ownerEmail: owner.email, kind: "registration" });
  if (!d) fail(400, "Upload the registration paper photo again.");
  await col("vehicles").updateOne({ _id: v._id }, { $set: { registrationDocId: String(d._id), registrationExpiry: d.expiresAt }, $unset: { expiryWarned: "" } });
  res.json(await col("vehicles").findOne({ _id: v._id }));
}));

// ---------------------------------------------------------------------------
// Admin: why trips get cancelled
// ---------------------------------------------------------------------------
app.get("/admin/cancellations", route(async (req, res) => {
  await requireRole(req.query.admin, "admin");
  const days = Math.max(1, Math.min(90, Number(req.query.days) || 30));
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const list = await col("cancellations").find({ at: { $gte: since } }).limit(20000).toArray();
  const out = {};
  for (const role of ["rider", "driver"]) {
    const mine = list.filter((c) => c.role === role);
    out[role] = Object.entries(CANCEL_REASONS[role]).map(([code, label]) => ({ code, label, count: mine.filter((c) => c.code === code).length }))
      .filter((x) => x.count).sort((a, b) => b.count - a.count);
    out[`${role}Total`] = mine.length;
  }
  res.json({ days, ...out });
}));

// ---------------------------------------------------------------------------
// Admin: check drivers' licences
// ---------------------------------------------------------------------------
app.get("/admin/licences", route(async (req, res) => {
  await requireRole(req.query.admin, "admin");
  const status = ["pending", "verified", "rejected"].includes(req.query.status) ? req.query.status : "pending";
  const list = await col("users").find({ role: "driver", licenceDocId: { $exists: true } }).limit(2000).toArray();
  res.json(list.filter((u) => (u.licenceStatus || "pending") === status).map((u) => ({
    email: u.email, name: u.name, phone: u.phone || "", photo: u.photo || "", licenceDocId: u.licenceDocId,
    licenceExpiry: u.licenceExpiry || null, licenceStatus: u.licenceStatus || "pending", licenceReason: u.licenceReason || "", createdAt: u.createdAt,
  })));
}));
// {admin, status: verified|rejected, reason}
app.patch("/admin/licences/:target", route(async (req, res) => {
  await requireRole(req.body.admin, "admin");
  const u = await requireRole(req.params.target, "driver");
  if (!u.licenceDocId) fail(409, "This driver hasn't uploaded a licence.");
  const status = req.body.status;
  if (!["verified", "rejected"].includes(status)) fail(400, "Choose verified or rejected.");
  const reason = String(req.body.reason || "").trim().slice(0, 200);
  if (status === "rejected" && reason.length < 3) fail(400, "Say why, so the driver can fix it.");
  await col("users").updateOne({ _id: u._id }, { $set: { licenceStatus: status, licenceReason: status === "rejected" ? reason : "", licenceCheckedAt: now() } });
  if (status === "rejected" && u.online && !(await driverBusy(u.email))) await goOffline(u);
  notify(u.email, status === "verified"
    ? { title: "Licence verified", body: "Jatrify checked your driving licence. Fleet owners can now approve you.", url: "/dashboard/vehicle" }
    : { title: "Licence not accepted", body: `${reason}. Upload it again on the My vehicle page.`, url: "/dashboard/vehicle" });
  res.json(publicUser(await col("users").findOne({ _id: u._id })));
}));

// ---------------------------------------------------------------------------
// Driver bonuses (quests): "Finish 15 trips this week, get ৳300"
// ---------------------------------------------------------------------------
async function questProgress(q, driverEmail) {
  const rides = await col("rides").find({ driverEmail, status: "completed", completedAt: { $gte: q.startsAt, $lte: q.endsAt } }).limit(5000).toArray();
  return rides.filter((r) => !q.types || !q.types.length || q.types.includes(r.type)).length;
}
async function checkQuests(driverEmail) {
  const at = now();
  const quests = await col("quests").find({ active: true, startsAt: { $lte: at }, endsAt: { $gte: at } }).limit(50).toArray();
  for (const q of quests) {
    if (await col("bonuses").findOne({ questId: String(q._id), driverEmail })) continue;
    if ((await questProgress(q, driverEmail)) < q.target) continue;
    await col("bonuses").insertOne({ questId: String(q._id), driverEmail, amount: q.reward, title: q.title, createdAt: now() });
    notify(driverEmail, { title: `Bonus earned: ৳${q.reward}`, body: `You finished "${q.title}". It's added to your earnings.`, url: "/dashboard/earnings" });
  }
}
app.get("/quests", route(async (req, res) => {
  const u = await requireRole(req.query.driver, "driver");
  const at = now();
  const quests = await col("quests").find({ active: true, endsAt: { $gte: at } }).limit(50).toArray();
  const out = [];
  for (const q of quests) {
    const done = q.startsAt <= at ? await questProgress(q, u.email) : 0;
    const bonus = await col("bonuses").findOne({ questId: String(q._id), driverEmail: u.email });
    out.push({ _id: q._id, title: q.title, target: q.target, reward: q.reward, types: q.types || [], startsAt: q.startsAt, endsAt: q.endsAt, done: Math.min(done, q.target), earned: !!bonus });
  }
  const earned = await col("bonuses").find({ driverEmail: u.email }).sort({ createdAt: -1 }).limit(20).toArray();
  res.json({ quests: out, bonuses: earned });
}));
app.get("/admin/quests", route(async (req, res) => {
  await requireRole(req.query.admin, "admin");
  const quests = await col("quests").find({}).sort({ createdAt: -1 }).limit(100).toArray();
  for (const q of quests) { const b = await col("bonuses").find({ questId: String(q._id) }).limit(10000).toArray(); q.winners = b.length; q.paid = sum(b, (x) => x.amount); }
  res.json(quests);
}));
// {admin, title, target, reward, days, types}
app.post("/admin/quests", route(async (req, res) => {
  const admin = await requireRole(req.body.admin, "admin");
  const title = String(req.body.title || "").trim().slice(0, 80);
  const target = Math.round(Number(req.body.target));
  const reward = Math.round(Number(req.body.reward));
  const days = Math.round(Number(req.body.days));
  const types = Array.isArray(req.body.types) ? req.body.types.filter((t) => typesById[t]) : [];
  if (title.length < 3) fail(400, "Give the bonus a title.");
  if (!(target >= 1 && target <= 500)) fail(400, "Trips needed must be between 1 and 500.");
  if (!(reward >= 10 && reward <= 20000)) fail(400, "The reward must be between ৳10 and ৳20,000.");
  if (!(days >= 1 && days <= 31)) fail(400, "Bonuses last 1 to 31 days.");
  const q = { title, target, reward, types, days, startsAt: now(), endsAt: new Date(Date.now() + days * 864e5).toISOString(), active: true, by: admin.email, createdAt: now() };
  const r = await col("quests").insertOne(q);
  const drivers = (await col("users").find({ role: "driver" }).limit(5000).toArray()).map((d) => d.email);
  notify(drivers, { title: `New bonus: ৳${reward}`, body: `${title}: finish ${target} trips in ${days} day${days > 1 ? "s" : ""}.`, url: "/dashboard/earnings" });
  res.status(201).json({ ...q, _id: r.insertedId });
}));
app.patch("/admin/quests/:id", route(async (req, res) => {
  await requireRole(req.body.admin, "admin");
  const r = await col("quests").updateOne({ _id: toId(req.params.id) }, { $set: { active: false, endedAt: now() } });
  if (!r.matchedCount) fail(404, "Bonus not found.");
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------------
// Gift cards: codes that add Jatrify credit
// ---------------------------------------------------------------------------
const giftCode = () => `GIFT-${crypto.randomBytes(2).toString("hex").toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
app.get("/admin/gifts", route(async (req, res) => {
  await requireRole(req.query.admin, "admin");
  res.json((await col("gifts").find({}).sort({ createdAt: -1 }).limit(200).toArray()).map(({ redeemedBy, ...g }) => ({ ...g, uses: (redeemedBy || []).length })));
}));
// {admin, amount, maxUses, days, note, code?}
app.post("/admin/gifts", route(async (req, res) => {
  const admin = await requireRole(req.body.admin, "admin");
  const amount = Math.round(Number(req.body.amount));
  const maxUses = Math.round(Number(req.body.maxUses) || 1);
  const days = Math.round(Number(req.body.days) || 90);
  if (!(amount >= 10 && amount <= 5000)) fail(400, "Gift cards are worth ৳10 to ৳5,000.");
  if (!(maxUses >= 1 && maxUses <= 1000)) fail(400, "A code can be used 1 to 1,000 times.");
  if (!(days >= 1 && days <= 365)) fail(400, "Gift cards last 1 to 365 days.");
  let code = String(req.body.code || "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
  if (code && !/^[A-Z0-9-]{5,20}$/.test(code)) fail(400, "Codes are 5 to 20 letters, numbers or dashes.");
  code = code || giftCode();
  if (await col("gifts").findOne({ code })) fail(409, "That code already exists.");
  const g = { code, amount, maxUses, note: String(req.body.note || "").trim().slice(0, 100), expiresAt: new Date(Date.now() + days * 864e5).toISOString(), active: true, redeemedBy: [], by: admin.email, createdAt: now() };
  const r = await col("gifts").insertOne(g);
  res.status(201).json({ ...g, _id: r.insertedId, uses: 0 });
}));
app.patch("/admin/gifts/:id", route(async (req, res) => {
  await requireRole(req.body.admin, "admin");
  const r = await col("gifts").updateOne({ _id: toId(req.params.id) }, { $set: { active: false } });
  if (!r.matchedCount) fail(404, "Gift card not found.");
  res.json({ ok: true });
}));
// {email, code}
app.post("/gifts/redeem", route(async (req, res) => {
  const u = await getUser(req.body.email);
  const code = String(req.body.code || "").trim().toUpperCase();
  const g = await col("gifts").findOne({ code });
  if (!g || !g.active) fail(404, "That gift code isn't valid.");
  if (new Date(g.expiresAt).getTime() < Date.now()) fail(410, "That gift code has expired.");
  if ((g.redeemedBy || []).includes(u.email)) fail(409, "You've already used this code.");
  if ((g.redeemedBy || []).length >= g.maxUses) fail(409, "This code has been fully used.");
  const r = await col("gifts").updateOne({ _id: g._id, redeemedBy: { $ne: u.email } }, { $push: { redeemedBy: u.email } });
  if (!r.matchedCount) fail(409, "You've already used this code.");
  await col("users").updateOne({ _id: u._id }, { $inc: { credit: g.amount } });
  res.json({ amount: g.amount, credit: (u.credit || 0) + g.amount });
}));

// ---------------------------------------------------------------------------
// Jatrify Plus: ৳299 for 30 days. No busy-time prices and 10% off (up to ৳50) every trip.
// Payment is a demo bKash transaction ID, like ride payments.
// ---------------------------------------------------------------------------
app.post("/plus/join", route(async (req, res) => {
  const u = await getUser(req.body.email);
  const txn = String(req.body.transactionId || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{8,12}$/.test(txn)) fail(400, "Enter the 8–12 character bKash Transaction ID.");
  const from = plusActive(u) ? new Date(u.plusUntil).getTime() : Date.now();
  const plusUntil = new Date(from + 30 * 864e5).toISOString();
  await col("users").updateOne({ _id: u._id }, { $set: { plusUntil } });
  await col("plusPayments").insertOne({ email: u.email, amount: PLUS_PRICE, transactionId: txn, until: plusUntil, createdAt: now() });
  notify(u.email, { title: "Welcome to Jatrify Plus", body: `No busy-time prices and ${PLUS_OFF_PCT}% off every trip until ${plusUntil.slice(0, 10)}.`, url: "/dashboard/plus" });
  res.json(publicUser({ ...u, plusUntil }));
}));
app.get("/plus", route(async (req, res) => {
  const u = await getUser(req.query.email);
  const saved = sum(await col("rides").find({ riderEmail: u.email, status: "completed", plusDiscount: { $gt: 0 } }).limit(5000).toArray(), (r) => r.plusDiscount);
  res.json({ price: PLUS_PRICE, offPct: PLUS_OFF_PCT, offMax: PLUS_OFF_MAX, active: plusActive(u), until: u.plusUntil || null, saved });
}));

// ---------------------------------------------------------------------------
// Family and business accounts: one person or company pays for others' trips
// ---------------------------------------------------------------------------
const GROUP_MAX = { family: 10, business: 200 };
async function groupSummary(g) {
  const since = new Date(monthStart()).toISOString();
  const rides = await col("rides").find({ "group.id": String(g._id), status: "completed", completedAt: { $gte: since } }).limit(10000).toArray();
  const by = {};
  rides.forEach((r) => { by[r.riderEmail] = (by[r.riderEmail] || 0) + r.fare; });
  return { ...g, monthSpent: sum(rides, (r) => r.fare), monthTrips: rides.length, members: (g.members || []).map((m) => ({ ...m, monthSpent: by[m.email] || 0 })), ownerMonthSpent: by[g.ownerEmail] || 0 };
}
async function ownGroup(id, ownerEmail) {
  const g = await col("groups").findOne({ _id: toId(id) });
  if (!g || g.ownerEmail !== email(ownerEmail)) fail(404, "Account not found.");
  return g;
}
app.get("/groups", route(async (req, res) => {
  const u = await getUser(req.query.email);
  const owned = await col("groups").find({ ownerEmail: u.email }).limit(10).toArray();
  const all = await col("groups").find({}).limit(5000).toArray();
  const memberOf = all.filter((g) => (g.members || []).some((m) => m.email === u.email && m.status !== "removed")).map((g) => {
    const m = g.members.find((x) => x.email === u.email);
    return { _id: g._id, type: g.type, name: g.name, ownerName: g.ownerName, ownerEmail: g.ownerEmail, status: m.status, limit: m.limit || 0 };
  });
  res.json({ owned: await Promise.all(owned.map(groupSummary)), memberOf });
}));
// {email, type, name}
app.post("/groups", route(async (req, res) => {
  const u = await getUser(req.body.email);
  const type = req.body.type === "business" ? "business" : "family";
  const name = String(req.body.name || "").trim().slice(0, 60) || (type === "family" ? `${u.name.split(" ")[0]}'s family` : "");
  if (type === "business" && name.length < 2) fail(400, "Enter the company name.");
  const mine = await col("groups").find({ ownerEmail: u.email, type }).limit(5).toArray();
  if (type === "family" && mine.length) fail(409, "You already have a family account.");
  if (type === "business" && mine.length >= 3) fail(409, "You can manage up to 3 business accounts.");
  const g = { type, name, ownerEmail: u.email, ownerName: u.name, billingEmail: String(req.body.billingEmail || u.email).trim().toLowerCase().slice(0, 120), members: [], due: 0, paidTotal: 0, createdAt: now() };
  const r = await col("groups").insertOne(g);
  res.status(201).json(await groupSummary({ ...g, _id: r.insertedId }));
}));
// {email (owner), member, limit}
app.post("/groups/:id/invite", route(async (req, res) => {
  const g = await ownGroup(req.params.id, req.body.email);
  const target = email(req.body.member);
  const m = await col("users").findOne({ email: target });
  if (!m) fail(404, "No Jatrify account uses that email. Ask them to sign up first.");
  if (target === g.ownerEmail) fail(400, "You're already the account owner.");
  const members = (g.members || []).filter((x) => x.status !== "removed");
  if (members.some((x) => x.email === target)) fail(409, `${m.name} is already invited.`);
  if (members.length >= GROUP_MAX[g.type]) fail(409, "This account is full.");
  const limit = Math.max(0, Math.round(Number(req.body.limit) || 0));
  const member = { email: target, name: m.name, status: "invited", limit: g.type === "family" ? limit : 0, invitedAt: now() };
  await col("groups").updateOne({ _id: g._id }, { $set: { members: [...(g.members || []).filter((x) => x.email !== target), member] } });
  notify(target, { title: g.type === "family" ? `${g.ownerName} added you to their family` : `${g.name} invited you to ride on its account`, body: g.type === "family" ? "Accept to have your trips paid by them." : "Accept to book work trips paid by the company.", url: "/dashboard/groups" });
  res.status(201).json(await groupSummary(await col("groups").findOne({ _id: g._id })));
}));
// {email (member), accept}
app.patch("/groups/:id/respond", route(async (req, res) => {
  const addr = email(req.body.email);
  const g = await col("groups").findOne({ _id: toId(req.params.id) });
  const m = g && (g.members || []).find((x) => x.email === addr && x.status === "invited");
  if (!m) fail(404, "Invite not found.");
  m.status = req.body.accept ? "active" : "removed";
  if (req.body.accept) m.joinedAt = now();
  await col("groups").updateOne({ _id: g._id }, { $set: { members: g.members } });
  if (req.body.accept) notify(g.ownerEmail, { title: `${m.name} joined ${g.name}`, body: "Their trips can now be billed to this account.", url: "/dashboard/groups" });
  res.json({ ok: true, status: m.status });
}));
// {email (owner), member, limit?, remove?}
app.patch("/groups/:id/members", route(async (req, res) => {
  const g = await ownGroup(req.params.id, req.body.email);
  const m = (g.members || []).find((x) => x.email === email(req.body.member) && x.status !== "removed");
  if (!m) fail(404, "Member not found.");
  if (req.body.remove) m.status = "removed";
  if (req.body.limit !== undefined) m.limit = Math.max(0, Math.round(Number(req.body.limit) || 0));
  await col("groups").updateOne({ _id: g._id }, { $set: { members: g.members } });
  res.json(await groupSummary(await col("groups").findOne({ _id: g._id })));
}));
app.post("/groups/:id/leave", route(async (req, res) => {
  const addr = email(req.body.email);
  const g = await col("groups").findOne({ _id: toId(req.params.id) });
  const m = g && (g.members || []).find((x) => x.email === addr && x.status !== "removed");
  if (!m) fail(404, "You're not part of this account.");
  m.status = "removed";
  await col("groups").updateOne({ _id: g._id }, { $set: { members: g.members } });
  res.json({ ok: true });
}));
// {email (owner), transactionId}: pay the bill (demo bKash)
app.post("/groups/:id/settle", route(async (req, res) => {
  const g = await ownGroup(req.params.id, req.body.email);
  if (!(g.due > 0)) fail(409, "Nothing to pay right now.");
  const txn = String(req.body.transactionId || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{8,12}$/.test(txn)) fail(400, "Enter the 8–12 character bKash Transaction ID.");
  await col("groups").updateOne({ _id: g._id }, { $set: { due: 0, lastPaidAt: now() }, $inc: { paidTotal: g.due } });
  await col("groupPayments").insertOne({ groupId: String(g._id), amount: g.due, transactionId: txn, by: g.ownerEmail, createdAt: now() });
  res.json(await groupSummary(await col("groups").findOne({ _id: g._id })));
}));
// Trips for a month (YYYY-MM), for the owner's report
app.get("/groups/:id/report", route(async (req, res) => {
  const g = await ownGroup(req.params.id, req.query.email);
  const month = /^\d{4}-\d{2}$/.test(req.query.month || "") ? req.query.month : dhakaToday().slice(0, 7);
  const from = new Date(`${month}-01T00:00:00+06:00`);
  const to = new Date(from); to.setMonth(to.getMonth() + 1);
  const rides = await col("rides").find({ "group.id": String(g._id), status: "completed", completedAt: { $gte: from.toISOString(), $lt: to.toISOString() } }).limit(10000).toArray();
  res.json({ month, name: g.name, type: g.type, total: sum(rides, (r) => r.fare), rides: rides.sort((a, b) => (a.completedAt < b.completedAt ? -1 : 1)).map((r) => ({
    _id: r._id, date: r.completedAt, rider: r.riderName, riderEmail: r.riderEmail, from: r.pickup.name, to: destName(r), type: r.typeName, km: r.km, fare: r.fare, note: r.tripNote || "",
  })) });
}));

async function ensureDefaults() {
  if ((await col("promos").countDocuments({})) > 0) return;
  await col("promos").insertOne({ code: "WELCOME50", kind: "percent", value: 50, maxDiscount: 100, minFare: null, maxUses: null, perUserOnce: true, expiresAt: null, active: true, usedCount: 0, createdAt: now() });
  await col("promos").insertOne({ code: "JATRA20", kind: "flat", value: 20, maxDiscount: null, minFare: 150, maxUses: null, perUserOnce: false, expiresAt: null, active: true, usedCount: 0, createdAt: now() });
}

connect()
  .then(async (database) => {
    db = database;
    await ensureDefaults();
    await initPush(db);
    if (process.env.USE_MEMORY_DB === "1" && !process.env.MONGODB_URI && process.env.SEED_DEMO === "1") {
      await require("./seed").seedDemo(db);
    }
    app.listen(port, () => console.log(`Jatrify server is running at ${port}`));
  })
  .catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
