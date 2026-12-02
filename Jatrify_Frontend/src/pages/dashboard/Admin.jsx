import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../components/Icons";
import VehicleArt from "../../components/VehicleArt";
import { Avatar, Empty, FormError, Modal, PageLoading, RouteMini, Spinner, Stars, Stat, Status, useToast } from "../../components/ui";
import { useAuth } from "../../auth/AuthProvider";
import { api, enc } from "../../lib/api";
import { dateTime, roleLabel, taka, timeAgo, plural } from "../../lib/format";
import { typesById } from "../../lib/pricing";
import useTitle from "../../hooks/useTitle";
import usePoll from "../../hooks/usePoll";
import { PageHead } from "./DashboardLayout";

function RidesTable({ rides }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>When</th><th>Trip</th><th>Rider</th><th>Driver</th><th>Type</th><th>Status</th><th>Fare</th></tr></thead>
        <tbody>{rides.map((r) => (
          <tr key={r._id}>
            <td className="small muted" style={{ whiteSpace: "nowrap" }}>{dateTime(r.createdAt)}</td>
            <td style={{ minWidth: 200 }}><RouteMini pickup={r.pickup.name} dropoff={r.dropoff.name} stops={(r.stops || []).map((s) => s.name)} /></td>
            <td className="small">{r.riderName}</td>
            <td className="small">{r.driverName || <span className="muted">—</span>}</td>
            <td className="small">{typesById[r.type]?.short}</td>
            <td><Status status={r.status === "completed" && !r.paid ? "unpaid" : r.status} /></td>
            <td style={{ whiteSpace: "nowrap" }}>
              <b>{taka(r.fare)}</b>
              {(r.surge > 1 || r.promoCode) && <div className="tiny muted">{[r.surge > 1 && `${r.surge}× surge`, r.promoCode && `${r.promoCode} −${taka(r.discount)}`].filter(Boolean).join(" · ")}</div>}
              {r.rating ? <div><Stars value={r.rating} size={11} /></div> : null}
            </td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export function AdminOverview() {
  useTitle("Admin");
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [rides, setRides] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api(`/stats/admin?admin=${enc(user.email)}`).then(setStats).catch((e) => setError(e.message));
    api(`/rides?admin=${enc(user.email)}`).then(setRides).catch(() => setRides([]));
  }, [user.email]);
  if (!stats && !error) return <PageLoading />;
  return (
    <>
      <PageHead title="Overview" sub="Everything happening on Jatrify right now." />
      <FormError error={error} />
      {stats && (
        <>
          <div className="grid four" style={{ marginBottom: 16 }}>
            <Stat label="Platform fares" value={taka(stats.revenue)} icon="wallet" accent hint={plural(stats.completed, "completed trip")} />
            <Stat label="Rides in progress" value={stats.activeRides} icon="car" hint={`${plural(stats.rides, "ride")} total`} />
            <Stat label="Drivers online" value={stats.onlineDrivers} icon="steering" hint={`${stats.drivers} drivers total`} />
            <Stat label="Vehicles to review" value={stats.pendingVehicles} icon="shield" hint={`${stats.vehicles} vehicles total`} />
          </div>
          <div className="grid three" style={{ marginBottom: 28 }}>
            <Stat label="Riders" value={stats.riders} icon="user" />
            <Stat label="Drivers" value={stats.drivers} icon="steering" />
            <Stat label="Fleet owners" value={stats.owners} icon="fleet" hint={`${plural(stats.scheduled, "scheduled ride")} · ${taka(stats.discounts)} in promo discounts`} />
          </div>
          {stats.openIncidents > 0 && (
            <Link to="/dashboard/safety" className="card row" style={{ marginBottom: 16, borderColor: "rgba(248,113,113,.45)", background: "var(--red-soft)" }}>
              <Icon name="siren" style={{ color: "var(--red)" }} size={22} />
              <div className="grow"><b>{plural(stats.openIncidents, "open safety alert")}</b><div className="small muted">A rider or driver asked for help during a trip. Review it now.</div></div>
              <Icon name="arrowRight" size={18} />
            </Link>
          )}
          {stats.pendingVehicles > 0 && (
            <Link to="/dashboard/approvals" className="card row" style={{ marginBottom: 24, borderColor: "rgba(251,191,36,.35)" }}>
              <Icon name="shield" style={{ color: "var(--amber)" }} size={22} />
              <div className="grow"><b>{stats.pendingVehicles} vehicle{stats.pendingVehicles > 1 ? "s" : ""} waiting for approval</b><div className="small muted">Review them so their owners can start finding drivers.</div></div>
              <Icon name="arrowRight" size={18} />
            </Link>
          )}
        </>
      )}
      <div className="row between" style={{ marginBottom: 12 }}><h3 style={{ fontSize: 18 }}>Latest rides</h3><Link to="/dashboard/rides" className="link small">See all</Link></div>
      {!rides ? <div className="skeleton" style={{ height: 160 }} /> : rides.length === 0 ? <Empty icon="route" title="No rides yet" /> : <RidesTable rides={rides.slice(0, 8)} />}
    </>
  );
}

function RejectModal({ vehicle, onClose, onDone }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`Reject ${vehicle.model}?`} onClose={onClose} width={460}>
      <div className="stack">
        <div className="field"><label className="label" htmlFor="rnote">Reason (shown to the owner)</label>
          <textarea id="rnote" className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Registration number could not be verified" /></div>
        <button className="btn btn-danger btn-lg" disabled={busy} onClick={async () => { setBusy(true); await onDone(note); setBusy(false); onClose(); }}>{busy ? <Spinner /> : "Reject vehicle"}</button>
      </div>
    </Modal>
  );
}

export function Approvals() {
  useTitle("Approvals");
  const { user } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState("pending");
  const [vehicles, setVehicles] = useState(null);
  const [busy, setBusy] = useState("");
  const [rejecting, setRejecting] = useState(null);
  const load = useCallback(() => {
    setVehicles(null);
    api(`/vehicles?admin=${enc(user.email)}${status === "all" ? "" : `&status=${status}`}`).then(setVehicles).catch(() => setVehicles([]));
  }, [user.email, status]);
  useEffect(() => { load(); }, [load]);

  const review = async (v, decision, note = "") => {
    setBusy(v._id);
    try { await api(`/vehicles/${v._id}/review`, { method: "PATCH", body: { admin: user.email, status: decision, note } }); toast.success(decision === "approved" ? `${v.model} approved` : `${v.model} rejected`); load(); }
    catch (err) { toast.error("Couldn't update", err.message); }
    setBusy("");
  };

  return (
    <>
      <PageHead title="Vehicle approvals" sub="Check each vehicle before it can carry riders." />
      <div className="tabs">
        {[["pending", "Pending"], ["approved", "Approved"], ["rejected", "Rejected"], ["all", "All"]].map(([k, l]) => (
          <button key={k} className={`tab ${status === k ? "active" : ""}`} onClick={() => setStatus(k)}>{l}</button>
        ))}
      </div>
      {!vehicles ? <PageLoading /> : vehicles.length === 0 ? (
        <Empty icon="shield" title={status === "pending" ? "You're all caught up" : "Nothing here"}>{status === "pending" ? "New vehicles from fleet owners will appear here." : ""}</Empty>
      ) : (
        <div className="grid three">
          {vehicles.map((v) => (
            <div key={v._id} className="vehicle-card">
              <div className="art"><VehicleArt type={v.type} /></div>
              <div className="row between top"><div><div className="bold" style={{ fontSize: 17 }}>{v.model}</div><div className="tiny muted">{typesById[v.type]?.name} · {v.color || "—"}{v.year ? ` · ${v.year}` : ""}</div></div><Status status={v.status} /></div>
              <span className="plate" style={{ alignSelf: "flex-start" }}>{v.plate}</span>
              <div>
                <div className="info-row"><span>Owner</span><span>{v.ownerName}</span></div>
                <div className="info-row"><span>Submitted</span><span>{timeAgo(v.createdAt)}</span></div>
                {v.driverName && <div className="info-row"><span>Driver</span><span>{v.driverName}</span></div>}
              </div>
              {v.status === "pending" && (
                <div className="row">
                  <button className="btn btn-gold grow" disabled={busy === v._id} onClick={() => review(v, "approved")}>{busy === v._id ? <Spinner /> : "Approve"}</button>
                  <button className="btn btn-danger" disabled={busy === v._id} onClick={() => setRejecting(v)}>Reject</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {rejecting && <RejectModal vehicle={rejecting} onClose={() => setRejecting(null)} onDone={(note) => review(rejecting, "rejected", note)} />}
    </>
  );
}

export function Users() {
  useTitle("Users");
  const { user } = useAuth();
  const [users, setUsers] = useState(null);
  const [role, setRole] = useState("all");
  const [q, setQ] = useState("");
  useEffect(() => { api(`/admin/users?admin=${enc(user.email)}`).then(setUsers).catch(() => setUsers([])); }, [user.email]);
  const shown = useMemo(() => (users || []).filter((u) => {
    const r = u.isAdmin ? "admin" : u.role;
    if (role !== "all" && r !== role) return false;
    const s = q.trim().toLowerCase();
    return !s || u.name.toLowerCase().includes(s) || u.email.includes(s) || (u.phone || "").includes(s);
  }), [users, role, q]);
  if (!users) return <PageLoading />;
  return (
    <>
      <PageHead title="Users" sub={`${users.length} accounts on Jatrify`} />
      <div className="row wrap" style={{ marginBottom: 16 }}>
        <div className="chips grow">
          {[["all", "All"], ["rider", "Riders"], ["driver", "Drivers"], ["owner", "Fleet owners"], ["admin", "Admins"]].map(([k, l]) => (
            <button key={k} className={`chip ${role === k ? "active" : ""}`} onClick={() => setRole(k)}>{l}</button>
          ))}
        </div>
        <input className="input" style={{ maxWidth: 280, height: 40 }} placeholder="Search name, email or phone" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>User</th><th>Role</th><th>Phone</th><th>City</th><th>Joined</th></tr></thead>
          <tbody>{shown.map((u) => (
            <tr key={u.email}>
              <td><div className="row" style={{ gap: 10 }}><Avatar name={u.name} photo={u.photo} size="sm" /><div><div className="bold small">{u.name}</div><div className="tiny muted">{u.email}</div></div></div></td>
              <td><span className={`badge ${u.isAdmin ? "red" : u.role === "driver" ? "gold" : u.role === "owner" ? "blue" : "gray"}`}>{roleLabel(u.isAdmin ? "admin" : u.role)}{u.role === "driver" && u.online ? " · online" : ""}</span></td>
              <td className="small">{u.phone || "—"}</td>
              <td className="small">{u.location || "—"}</td>
              <td className="small muted">{dateTime(u.createdAt)}</td>
            </tr>
          ))}</tbody>
        </table>
        {shown.length === 0 && <p className="muted center" style={{ padding: 20 }}>No users match.</p>}
      </div>
    </>
  );
}

export function AllRides() {
  useTitle("All rides");
  const { user } = useAuth();
  const [rides, setRides] = useState(null);
  const [status, setStatus] = useState("all");
  useEffect(() => { api(`/rides?admin=${enc(user.email)}`).then(setRides).catch(() => setRides([])); }, [user.email]);
  if (!rides) return <PageLoading />;
  const shown = rides.filter((r) => status === "all" || r.status === status);
  return (
    <>
      <PageHead title="All rides" sub={`${rides.length} rides · ${taka(rides.filter((r) => r.status === "completed").reduce((s, r) => s + (r.gross ?? r.fare), 0))} in completed fares`} />
      <div className="chips" style={{ marginBottom: 16 }}>
        {[["all", "All"], ["scheduled", "Scheduled"], ["requested", "Finding driver"], ["accepted", "Driver assigned"], ["ongoing", "On trip"], ["completed", "Completed"], ["cancelled", "Cancelled"]].map(([k, l]) => (
          <button key={k} className={`chip ${status === k ? "active" : ""}`} onClick={() => setStatus(k)}>{l}</button>
        ))}
      </div>
      {shown.length === 0 ? <Empty icon="route" title="No rides here" /> : <RidesTable rides={shown} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Promo codes
// ---------------------------------------------------------------------------
function NewPromo({ onClose, onDone }) {
  const { user } = useAuth();
  const [form, setForm] = useState({ code: "", kind: "percent", value: "", maxDiscount: "", minFare: "", maxUses: "", perUserOnce: true, expiresAt: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  return (
    <Modal title="New promo code" onClose={onClose} width={520}>
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError("");
        try { await api("/promos", { method: "POST", body: { admin: user.email, ...form, expiresAt: form.expiresAt || null } }); onDone(); onClose(); }
        catch (err) { setError(err.message); }
        setBusy(false);
      }}>
        <div className="field"><label className="label" htmlFor="pcode">Code</label>
          <input id="pcode" className="input mono" value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} placeholder="EID2027" maxLength={16} required /></div>
        <div className="seg">
          <button type="button" className={form.kind === "percent" ? "on" : ""} onClick={() => setForm((f) => ({ ...f, kind: "percent" }))}>% off</button>
          <button type="button" className={form.kind === "flat" ? "on" : ""} onClick={() => setForm((f) => ({ ...f, kind: "flat" }))}>৳ off</button>
        </div>
        <div className="grid two">
          <div className="field"><label className="label" htmlFor="pval">{form.kind === "percent" ? "Discount (%)" : "Discount (৳)"}</label>
            <input id="pval" className="input" type="number" min="1" max={form.kind === "percent" ? 100 : 5000} value={form.value} onChange={set("value")} required /></div>
          {form.kind === "percent" && <div className="field"><label className="label" htmlFor="pmax">Max discount (৳)</label>
            <input id="pmax" className="input" type="number" min="0" value={form.maxDiscount} onChange={set("maxDiscount")} placeholder="No limit" /></div>}
          <div className="field"><label className="label" htmlFor="pmin">Minimum fare (৳)</label>
            <input id="pmin" className="input" type="number" min="0" value={form.minFare} onChange={set("minFare")} placeholder="Any fare" /></div>
          <div className="field"><label className="label" htmlFor="puses">Total uses</label>
            <input id="puses" className="input" type="number" min="0" value={form.maxUses} onChange={set("maxUses")} placeholder="Unlimited" /></div>
          <div className="field"><label className="label" htmlFor="pexp">Expires</label>
            <input id="pexp" className="input" type="date" value={form.expiresAt} onChange={set("expiresAt")} style={{ colorScheme: "dark" }} /></div>
        </div>
        <label className="row small" style={{ gap: 10, cursor: "pointer" }}><input type="checkbox" checked={form.perUserOnce} onChange={set("perUserOnce")} style={{ accentColor: "#f5c542", width: 18, height: 18 }} />One use per rider</label>
        <FormError error={error} />
        <button className="btn btn-gold btn-lg" disabled={busy}>{busy ? <Spinner /> : "Create code"}</button>
      </form>
    </Modal>
  );
}

export function Promos() {
  useTitle("Promo codes");
  const { user } = useAuth();
  const toast = useToast();
  const [list, setList] = useState(null);
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => api(`/promos?admin=${enc(user.email)}`).then(setList).catch(() => setList([])), [user.email]);
  useEffect(() => { load(); }, [load]);
  if (!list) return <PageLoading />;
  const toggle = async (p) => {
    try { await api(`/promos/${p._id}`, { method: "PATCH", body: { admin: user.email, active: !p.active } }); toast.success(`${p.code} ${p.active ? "switched off" : "switched on"}`); load(); }
    catch (err) { toast.error("Couldn't update", err.message); }
  };
  return (
    <>
      <PageHead title="Promo codes" sub="Discounts riders can enter when they book. Jatrify covers the discount, so drivers still earn the full fare.">
        <button className="btn btn-gold" onClick={() => setAdding(true)}><Icon name="plus" />New code</button>
      </PageHead>
      {list.length === 0 ? <Empty icon="tag" title="No promo codes yet" /> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Code</th><th>Discount</th><th>Rules</th><th>Used</th><th>Status</th><th /></tr></thead>
            <tbody>{list.map((p) => {
              const expired = p.expiresAt && new Date(p.expiresAt) < new Date();
              return (
                <tr key={p._id}>
                  <td><span className="mono bold">{p.code}</span></td>
                  <td className="small">{p.description}</td>
                  <td className="tiny muted">{[p.minFare && `Fares from ${taka(p.minFare)}`, p.perUserOnce && "Once per rider", p.maxUses && `${p.maxUses} uses total`, p.expiresAt && `Until ${new Date(p.expiresAt).toLocaleDateString("en-GB")}`].filter(Boolean).join(" · ") || "No limits"}</td>
                  <td className="small">{p.usedCount || 0}</td>
                  <td>{expired ? <span className="badge gray">Expired</span> : p.active ? <span className="badge green"><span className="dot" />Active</span> : <span className="badge gray">Off</span>}</td>
                  <td><button className="btn btn-ghost btn-sm" onClick={() => toggle(p)}>{p.active ? "Switch off" : "Switch on"}</button></td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
      {adding && <NewPromo onClose={() => setAdding(false)} onDone={() => { toast.success("Promo code created"); load(); }} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Safety alerts (SOS from riders and drivers)
// ---------------------------------------------------------------------------
export function SafetyAlerts() {
  useTitle("Safety alerts");
  const { user } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState("open");
  const [list, setList] = useState(null);
  const [resolving, setResolving] = useState(null);
  const [note, setNote] = useState("");
  const load = useCallback(() => api(`/incidents?admin=${enc(user.email)}${status === "all" ? "" : `&status=${status}`}`).then(setList).catch(() => setList([])), [user.email, status]);
  usePoll(load, 10000, true, [load]);
  return (
    <>
      <PageHead title="Safety alerts" sub="SOS reports sent from the Safety button during a trip. Call the person first, then resolve." />
      <div className="tabs">
        {[["open", "Open"], ["resolved", "Resolved"], ["all", "All"]].map(([k, l]) => <button key={k} className={`tab ${status === k ? "active" : ""}`} onClick={() => { setList(null); setStatus(k); }}>{l}</button>)}
      </div>
      {!list ? <PageLoading /> : list.length === 0 ? (
        <Empty icon="shield" title={status === "open" ? "No open alerts" : "Nothing here"}>{status === "open" ? "Alerts from riders and drivers will appear here straight away." : ""}</Empty>
      ) : (
        <div className="stack">
          {list.map((i) => (
            <div key={i._id} className={`card incident ${i.status}`}>
              <div className="row between wrap" style={{ gap: 10 }}>
                <div className="row" style={{ gap: 10 }}>
                  <Icon name="siren" size={22} style={{ color: i.status === "open" ? "var(--red)" : "var(--muted)" }} />
                  <div><b>{i.byName}</b> <span className="muted small">({i.role}) · {timeAgo(i.createdAt)}</span><div className="tiny muted">{dateTime(i.createdAt)}</div></div>
                </div>
                {i.status === "open" ? <span className="badge red"><span className="dot" />Open</span> : <span className="badge gray">Resolved by {i.resolvedBy}</span>}
              </div>
              {i.note && <p className="panel small" style={{ margin: "12px 0 0" }}>“{i.note}”</p>}
              <div className="grid two" style={{ marginTop: 12, gap: 6 }}>
                <div className="info-row"><span>Trip</span><span className="small">{i.ride.pickup} → {i.ride.dropoff}</span></div>
                <div className="info-row"><span>Status then</span><span className="small">{i.ride.status}</span></div>
                <div className="info-row"><span>Rider</span><span className="small">{i.ride.riderName} {i.ride.riderPhone && <a className="link" href={`tel:${i.ride.riderPhone}`}>{i.ride.riderPhone}</a>}</span></div>
                <div className="info-row"><span>Driver</span><span className="small">{i.ride.driverName || "—"} {i.ride.driverPhone && <a className="link" href={`tel:${i.ride.driverPhone}`}>{i.ride.driverPhone}</a>}</span></div>
                {i.ride.vehicle && <div className="info-row"><span>Vehicle</span><span className="small">{i.ride.vehicle}</span></div>}
                <div className="info-row"><span>Location</span><span className="small">{i.location ? <a className="link" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${i.location.lat},${i.location.lng}`}>Open in Google Maps</a> : "Not shared"}</span></div>
              </div>
              {i.resolution && <p className="tiny muted" style={{ marginTop: 10 }}>Resolution: {i.resolution}</p>}
              {i.status === "open" && (
                resolving === i._id ? (
                  <form className="row wrap" style={{ marginTop: 12 }} onSubmit={async (e) => {
                    e.preventDefault();
                    try { await api(`/incidents/${i._id}`, { method: "PATCH", body: { admin: user.email, note } }); toast.success("Alert resolved"); setResolving(null); setNote(""); load(); }
                    catch (err) { toast.error("Couldn't resolve", err.message); }
                  }}>
                    <input className="input grow" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What happened? e.g. Called rider, all fine" aria-label="Resolution note" />
                    <button className="btn btn-gold">Mark resolved</button>
                  </form>
                ) : <button className="btn btn-outline btn-sm" style={{ marginTop: 12 }} onClick={() => setResolving(i._id)}>Resolve…</button>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
