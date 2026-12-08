// Demo data for local testing (only used with USE_MEMORY_DB=1 and SEED_DEMO=1).
// Never runs against a real MongoDB database.
const { placesById, tripDistanceKm, quote } = require("./pricing");

// Where each demo driver waits (place ids from data.json)
const START = ["dhanmondi", "farmgate", "gulshan1", "banani", "mohakhali", "dhanmondi"];

async function seedDemo(db) {
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const users = db.collection("users");
  const vehicles = db.collection("vehicles");
  const rides = db.collection("rides");

  await users.insertOne({ email: "admin@jatrify.test", name: "Jatrify Admin", role: "admin", security: process.env.ADMIN_CODE || "adminTrueForJatrify", phone: "+8801700000000", location: "Dhaka", createdAt: ago(9000) });
  await users.insertOne({ email: "owner@jatrify.test", name: "Farhan Fleet", role: "owner", phone: "+8801711111111", location: "Dhaka", createdAt: ago(8000) });
  await users.insertOne({ email: "rider@jatrify.test", name: "Nusrat Jahan", role: "rider", gender: "female", phone: "+8801722222222", location: "Dhaka", createdAt: ago(7000) });

  const fleet = [
    ["moto", "Yamaha FZS", "DHAKA METRO-HA 11-2233", "Blue", "Rakib Hasan"],
    ["cng", "Bajaj RE CNG", "DHAKA METRO-THA 14-5566", "Green", "Jamal Uddin"],
    ["go", "Toyota Axio", "DHAKA METRO-GA 21-7788", "White", "Sajid Karim"],
    ["premier", "Toyota Premio", "DHAKA METRO-GA 33-9900", "Black", "Imran Chowdhury"],
    ["xl", "Toyota Noah", "DHAKA METRO-CHA 51-1122", "Silver", "Kamal Hossain"],
  ];
  let i = 0;
  for (const [type, model, plate, color, name] of fleet) {
    i += 1;
    const email = `driver${i}@jatrify.test`;
    const p = placesById[START[i - 1]];
    await users.insertOne({
      email, name, role: "driver", gender: "male", phone: `+88018000000${i}`, location: "Dhaka", online: true, createdAt: ago(6000 - i),
      licenceExpiry: "2029-06-30", licenceStatus: "verified",
      loc: { lat: p.lat + 0.004, lng: p.lng - 0.003, heading: 45 * i, at: new Date().toISOString() },
    });
    await vehicles.insertOne({
      ownerEmail: "owner@jatrify.test", ownerName: "Farhan Fleet", type, model, plate, color, year: 2019,
      seats: { moto: 1, cng: 3, go: 4, premier: 4, xl: 7 }[type], status: "approved",
      driverEmail: email, driverName: name, driverPhone: `+88018000000${i}`, driverPhoto: "", createdAt: ago(5000 - i),
    });
  }
  // A woman driver (for riders who ask for one). Offline until she goes online.
  await users.insertOne({ email: "driver6@jatrify.test", name: "Sadia Akter", role: "driver", gender: "female", phone: "+880180000006", location: "Dhaka", online: false, licenceExpiry: "2029-06-30", licenceStatus: "verified", createdAt: ago(5990), loc: { lat: placesById.dhanmondi.lat + 0.002, lng: placesById.dhanmondi.lng + 0.002, heading: 90, at: new Date().toISOString() } });
  await vehicles.insertOne({ ownerEmail: "owner@jatrify.test", ownerName: "Farhan Fleet", type: "go", model: "Suzuki Swift", plate: "DHAKA METRO-GA 61-3030", color: "Red", year: 2022, seats: 4, status: "approved", driverEmail: "driver6@jatrify.test", driverName: "Sadia Akter", driverPhone: "+880180000006", driverPhoto: "", registrationExpiry: "2028-12-31", createdAt: ago(4990) });
  await vehicles.insertOne({ ownerEmail: "owner@jatrify.test", ownerName: "Farhan Fleet", type: "go", model: "Honda Grace", plate: "DHAKA METRO-GA 44-1010", color: "Grey", year: 2020, seats: 4, status: "approved", createdAt: ago(3000) });
  await vehicles.insertOne({ ownerEmail: "owner@jatrify.test", ownerName: "Farhan Fleet", type: "premier", model: "Toyota Allion", plate: "DHAKA METRO-GA 55-2020", color: "Pearl", year: 2021, seats: 4, status: "pending", createdAt: ago(60) });

  // Some finished trips so dashboards are not empty
  const past = [["bracu", "gulshan2", "go", 3, 5], ["dhanmondi", "airport", "premier", 4, 5], ["mirpur10", "farmgate", "cng", 2, 4], ["banani", "motijheel", "go", 3, 4]];
  let n = 0;
  for (const [from, to, type, d, rating] of past) {
    n += 1;
    const q = quote(type, tripDistanceKm(from, to));
    const v = fleet.findIndex((f) => f[0] === type) + 1;
    const p = (id) => ({ id, name: placesById[id].name, area: placesById[id].area, lat: placesById[id].lat, lng: placesById[id].lng });
    await rides.insertOne({
      riderEmail: "rider@jatrify.test", riderName: "Nusrat Jahan", riderPhoto: "", riderPhone: "+8801722222222",
      pickup: p(from), dropoff: p(to), stops: [], type, typeName: q.name, km: q.km, minutes: q.minutes,
      baseFare: q.baseFare, surge: 1, stopFee: 0, gross: q.fare, discount: 0, promoCode: null, fare: q.fare, riderRating: 5,
      paymentMethod: n % 2 ? "cash" : "bkash", paid: true, status: "completed",
      driverEmail: `driver${v}@jatrify.test`, driverName: fleet[v - 1][4], driverPhoto: "", driverPhone: `+88018000000${v}`,
      ownerEmail: "owner@jatrify.test", vehicle: { model: fleet[v - 1][1], plate: fleet[v - 1][2], color: fleet[v - 1][3], type },
      rating, createdAt: ago(d * 1440 + 30), acceptedAt: ago(d * 1440 + 28), startedAt: ago(d * 1440 + 20), completedAt: ago(d * 1440), paidAt: ago(d * 1440),
    });
  }
  keepDemoDriversMoving(db);
  console.log("Demo data loaded: admin@jatrify.test, owner@jatrify.test, rider@jatrify.test, driver1-5@jatrify.test");
}

// Demo drivers have no phone sending GPS, so nudge their positions every 20 s
// to keep them "live" on the rider's map. Drivers on a trip are left alone.
function keepDemoDriversMoving(db) {
  const users = db.collection("users");
  const timer = setInterval(async () => {
    for (let i = 1; i <= 6; i++) {
      const email = `driver${i}@jatrify.test`;
      const u = await users.findOne({ email });
      if (!u || !u.loc || !u.online) continue;
      if (await db.collection("rides").findOne({ driverEmail: email, status: { $in: ["accepted", "ongoing"] } })) continue;
      const home = placesById[START[i - 1]];
      const lat = u.loc.lat + (Math.random() - 0.5) * 0.002 + (home.lat - u.loc.lat) * 0.1;
      const lng = u.loc.lng + (Math.random() - 0.5) * 0.002 + (home.lng - u.loc.lng) * 0.1;
      await users.updateOne({ email }, { $set: { loc: { lat, lng, heading: Math.round(Math.random() * 360), at: new Date().toISOString() } } });
    }
  }, 20000);
  if (timer.unref) timer.unref();
}

module.exports = { seedDemo };
