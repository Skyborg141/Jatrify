// Database connection for Jatrify.
// - With MONGODB_URI set: connects to MongoDB (Atlas in production).
// - With USE_MEMORY_DB=1: uses a small in-memory store for local demos and tests.
//   Data in memory mode is lost when the server stops.
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");

const DB_NAME = process.env.DB_NAME || "jatrify";

async function connect() {
  const uri = process.env.MONGODB_URI;
  if (uri) {
    const client = new MongoClient(uri, {
      serverApi: { version: ServerApiVersion.v1, strict: false, deprecationErrors: true },
    });
    await client.connect();
    await client.db("admin").command({ ping: 1 });
    console.log("Pinged your deployment. You successfully connected to MongoDB!");
    return client.db(DB_NAME);
  }
  if (process.env.USE_MEMORY_DB === "1") {
    console.log("Using the in-memory database (data resets when the server stops).");
    return createMemoryDb();
  }
  throw new Error("MONGODB_URI is not set. Add it as an environment variable (or set USE_MEMORY_DB=1 for a local demo).");
}

// ---------------------------------------------------------------------------
// In-memory store that supports the subset of the MongoDB API this app uses.
// ---------------------------------------------------------------------------
const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v), reviveIds));
function reviveIds(key, value) {
  if (value && typeof value === "object" && value.$oid) return new ObjectId(value.$oid);
  return value;
}
function serialise(doc) {
  return JSON.parse(JSON.stringify(doc, (k, v) => (v instanceof ObjectId ? { $oid: v.toString() } : v)));
}
const same = (a, b) => {
  if (a instanceof ObjectId || b instanceof ObjectId) return String(a) === String(b);
  if (a instanceof Date || b instanceof Date) return new Date(a).getTime() === new Date(b).getTime();
  return a === b;
};
const getPath = (doc, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), doc);

function matches(doc, query = {}) {
  return Object.entries(query).every(([key, cond]) => {
    if (key === "$or") return cond.some((q) => matches(doc, q));
    if (key === "$and") return cond.every((q) => matches(doc, q));
    const val = getPath(doc, key);
    const isOps = cond && typeof cond === "object" && !(cond instanceof ObjectId) && !(cond instanceof Date) &&
      Object.keys(cond).length > 0 && Object.keys(cond).every((k) => k.startsWith("$"));
    if (!isOps) return Array.isArray(val) ? val.some((v) => same(v, cond)) : same(val, cond);
    return Object.entries(cond).every(([op, arg]) => {
      switch (op) {
        case "$in": return arg.some((a) => same(val, a));
        case "$nin": return !arg.some((a) => same(val, a));
        case "$ne": return !same(val, arg);
        case "$exists": return arg ? val !== undefined : val === undefined;
        case "$gte": return val >= arg;
        case "$gt": return val > arg;
        case "$lte": return val <= arg;
        case "$lt": return val < arg;
        default: throw new Error(`Memory DB does not support ${op}`);
      }
    });
  });
}

function applyUpdate(doc, update) {
  for (const [k, v] of Object.entries(update.$set || {})) doc[k] = v;
  for (const k of Object.keys(update.$unset || {})) delete doc[k];
  for (const [k, v] of Object.entries(update.$inc || {})) doc[k] = (doc[k] || 0) + v;
  for (const [k, v] of Object.entries(update.$push || {})) doc[k] = [...(doc[k] || []), v];
}

class Cursor {
  constructor(docs) { this.docs = docs; }
  sort(spec) {
    const keys = Object.entries(spec);
    this.docs.sort((a, b) => {
      for (const [k, dir] of keys) {
        const x = getPath(a, k), y = getPath(b, k);
        if (x < y) return -dir;
        if (x > y) return dir;
      }
      return 0;
    });
    return this;
  }
  limit(n) { this.docs = this.docs.slice(0, n); return this; }
  async toArray() { return this.docs.map((d) => clone(serialise(d))); }
}

function createMemoryDb() {
  const stores = {};
  const collection = (name) => {
    const rows = (stores[name] = stores[name] || []);
    return {
      async insertOne(doc) {
        const d = { ...clone(serialise(doc)), _id: doc._id || new ObjectId() };
        rows.push(d);
        return { acknowledged: true, insertedId: d._id };
      },
      async findOne(q) { const d = rows.find((r) => matches(r, q)); return d ? clone(serialise(d)) : null; },
      find(q = {}) { return new Cursor(rows.filter((r) => matches(r, q))); },
      async countDocuments(q = {}) { return rows.filter((r) => matches(r, q)).length; },
      async updateOne(q, update) {
        const d = rows.find((r) => matches(r, q));
        if (!d) return { matchedCount: 0, modifiedCount: 0 };
        applyUpdate(d, clone(serialise(update)));
        return { matchedCount: 1, modifiedCount: 1 };
      },
      async updateMany(q, update) {
        const list = rows.filter((r) => matches(r, q));
        list.forEach((d) => applyUpdate(d, clone(serialise(update))));
        return { matchedCount: list.length, modifiedCount: list.length };
      },
      async deleteMany(q) {
        let n = 0;
        for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], q)) { rows.splice(i, 1); n++; }
        return { deletedCount: n };
      },
      async deleteOne(q) {
        const i = rows.findIndex((r) => matches(r, q));
        if (i >= 0) rows.splice(i, 1);
        return { deletedCount: i >= 0 ? 1 : 0 };
      },
    };
  };
  return { collection };
}

module.exports = { connect, ObjectId };
