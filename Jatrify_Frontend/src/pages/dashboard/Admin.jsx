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
import { DocPhoto, ExpiryNote } from "./Driver";
import MapView from "../../components/MapView";
import { t } from "../../lib/i18n";

function RidesTable({ rides }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>{t("When")}</th><th>{t("Trip")}</th><th>{t("Rider")}</th><th>{t("Driver")}</th><th>{t("Type")}</th><th>{t("Status")}</th><th>{t("Fare")}</th></tr></thead>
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

// Small bar chart for the last two weeks (no chart library needed)
function MiniBars({ data, field, color = "var(--gold)", format = (v) => v, title }) {
  const max = Math.max(1, ...data.map((d) => d[field]));
  const total = data.reduce((s, d) => s + d[field], 0);
  const W = 280, H = 90, gap = 3, bw = (W - gap * (data.length - 1)) / data.length;
  return (
    <div className="card tight stack sm">
      <div className="row between"><span className="small muted">{title}</span><b>{format(total)}</b></div>
      <svg viewBox={`0 0 ${W} ${H + 16}`} className="mini-bars" role="img" aria-label={`${title}: ${format(total)} over ${data.length} days`}>
        {data.map((d, i) => {
          const h = Math.max(d[field] ? 3 : 1, (d[field] / max) * H);
          return (
            <g key={d.date}>
              <rect x={i * (bw + gap)} y={H - h} width={bw} height={h} rx={2} fill={d[field] ? color : "var(--line)"}><title>{`${d.date}: ${format(d[field])}`}</title></rect>
              {(i === 0 || i === data.length - 1) && <text x={i * (bw + gap) + bw / 2} y={H + 13} textAnchor="middle" className="mini-label">{d.date.slice(5).replace("-", "/")}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function Charts() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  useEffect(() => { api(`/admin/charts?admin=${enc(user.email)}&days=14`).then(setData).catch(() => setData([])); }, [user.email]);
  if (!data) return <div className="skeleton" style={{ height: 140, marginBottom: 24 }} />;
  if (!data.length) return null;
  return (
    <>
      <div className="row between" style={{ marginBottom: 12 }}><h3 style={{ fontSize: 18 }}>{t("Last 14 days")}</h3></div>
      <div className="grid four" style={{ marginBottom: 28 }}>
        <MiniBars data={data} field="trips" title={t("Completed trips")} />
        <MiniBars data={data} field="revenue" title={t("Fares")} format={taka} color="var(--green)" />
        <MiniBars data={data} field="signups" title={t("New sign-ups")} color="var(--blue)" />
        <MiniBars data={data} field="cancelled" title={t("Cancelled")} color="var(--red)" />
      </div>
    </>
  );
}

export function AdminOverview() {
  useTitle(t("Admin"));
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
      <PageHead title={t("Overview")} sub={t("Everything happening on Jatrify right now.")} />
      <FormError error={error} />
      {stats && (
        <>
          <div className="grid four" style={{ marginBottom: 16 }}>
            <Stat label={t("Platform fares")} value={taka(stats.revenue)} icon="wallet" accent hint={plural(stats.completed, "completed trip")} />
            <Stat label={t("Rides in progress")} value={stats.activeRides} icon="car" hint={t("{n} rides total", { n: stats.rides })} />
            <Stat label={t("Drivers online")} value={stats.onlineDrivers} icon="steering" hint={t("{n} drivers total", { n: stats.drivers })} />
            <Stat label={t("Vehicles to review")} value={stats.pendingVehicles} icon="shield" hint={t("{n} vehicles total", { n: stats.vehicles })} />
          </div>
          <div className="grid three" style={{ marginBottom: 28 }}>
            <Stat label={t("Riders")} value={stats.riders} icon="user" />
            <Stat label={t("Drivers")} value={stats.drivers} icon="steering" />
            <Stat label={t("Fleet owners")} value={stats.owners} icon="fleet" hint={t("{n} scheduled · {amount} in discounts", { n: stats.scheduled, amount: taka(stats.discounts) })} />
          </div>
          <div className="grid three" style={{ marginBottom: 28 }}>
            <Stat label={t("Jatrify commission ({pct}%)", { pct: stats.commissionPct })} value={taka(stats.commission || 0)} icon="chart" hint={t("From completed trips, tips excluded")} />
            <Link to="/dashboard/support" style={{ display: "block" }}><Stat label={t("Open support requests")} value={stats.openTickets || 0} icon="lifebuoy" hint={t("Tap to answer")} /></Link>
            <Stat label={t("Suspended accounts")} value={stats.suspended || 0} icon="ban" />
          </div>
          <div className="grid three" style={{ marginBottom: 28 }}>
            <Stat label={t("Jatrify Plus members")} value={stats.plusMembers || 0} icon="gem" hint={t("{amount} in memberships", { amount: taka(stats.plusRevenue || 0) })} />
            <Link to="/dashboard/licences" style={{ display: "block" }}><Stat label={t("Licences to check")} value={stats.pendingLicences || 0} icon="card" hint={t("Tap to review")} /></Link>
            <Stat label={t("Discounts paid by Jatrify")} value={taka(stats.discounts || 0)} icon="tag" hint={t("Promos, credit and Plus")} />
          </div>
          <Charts />
          <CancelReasons />
          {stats.openIncidents > 0 && (
            <Link to="/dashboard/safety" className="card row" style={{ marginBottom: 16, borderColor: "rgba(248,113,113,.45)", background: "var(--red-soft)" }}>
              <Icon name="siren" style={{ color: "var(--red)" }} size={22} />
              <div className="grow"><b>{plural(stats.openIncidents, "open safety alert")}</b><div className="small muted">{t("A rider or driver asked for help during a trip. Review it now.")}</div></div>
              <Icon name="arrowRight" size={18} />
            </Link>
          )}
          {stats.pendingVehicles > 0 && (
            <Link to="/dashboard/approvals" className="card row" style={{ marginBottom: 24, borderColor: "rgba(251,191,36,.35)" }}>
              <Icon name="shield" style={{ color: "var(--amber)" }} size={22} />
              <div className="grow"><b>{t("Vehicles waiting for approval: {n}", { n: stats.pendingVehicles })}</b><div className="small muted">{t("Review them so their owners can start finding drivers.")}</div></div>
              <Icon name="arrowRight" size={18} />
            </Link>
          )}
        </>
      )}
      <div className="row between" style={{ marginBottom: 12 }}><h3 style={{ fontSize: 18 }}>{t("Latest rides")}</h3><Link to="/dashboard/rides" className="link small">{t("See all")}</Link></div>
      {!rides ? <div className="skeleton" style={{ height: 160 }} /> : rides.length === 0 ? <Empty icon="route" title={t("No rides yet")} /> : <RidesTable rides={rides.slice(0, 8)} />}
    </>
  );
}

function RejectModal({ vehicle, onClose, onDone }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`Reject ${vehicle.model}?`} onClose={onClose} width={460}>
      <div className="stack">
        <div className="field"><label className="label" htmlFor="rnote">{t("Reason (shown to the owner)")}</label>
          <textarea id="rnote" className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("e.g. Registration number could not be verified")} /></div>
        <button className="btn btn-danger btn-lg" disabled={busy} onClick={async () => { setBusy(true); await onDone(note); setBusy(false); onClose(); }}>{busy ? <Spinner /> : t("Reject vehicle")}</button>
      </div>
    </Modal>
  );
}

export function Approvals() {
  useTitle(t("Approvals"));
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
    catch (err) { toast.error(t("Couldn't update"), err.message); }
    setBusy("");
  };

  return (
    <>
      <PageHead title={t("Vehicle approvals")} sub={t("Check each vehicle before it can carry riders.")} />
      <div className="tabs">
        {[["pending", t("Pending")], ["approved", t("Approved")], ["rejected", t("Rejected")], ["all", t("All")]].map(([k, l]) => (
          <button key={k} className={`tab ${status === k ? "active" : ""}`} onClick={() => setStatus(k)}>{l}</button>
        ))}
      </div>
      {!vehicles ? <PageLoading /> : vehicles.length === 0 ? (
        <Empty icon="shield" title={status === "pending" ? t("You're all caught up") : t("Nothing here")}>{status === "pending" ? t("New vehicles from fleet owners will appear here.") : ""}</Empty>
      ) : (
        <div className="grid three">
          {vehicles.map((v) => (
            <div key={v._id} className="vehicle-card">
              <div className="art"><VehicleArt type={v.type} /></div>
              <div className="row between top"><div><div className="bold" style={{ fontSize: 17 }}>{v.model}</div><div className="tiny muted">{typesById[v.type]?.name} · {v.color || "—"}{v.year ? ` · ${v.year}` : ""}</div></div><Status status={v.status} /></div>
              <span className="plate" style={{ alignSelf: "flex-start" }}>{v.plate}</span>
              <div>
                <div className="info-row"><span>{t("Owner")}</span><span>{v.ownerName}</span></div>
                <div className="info-row"><span>{t("Submitted")}</span><span>{timeAgo(v.createdAt)}</span></div>
                {v.driverName && <div className="info-row"><span>{t("Driver")}</span><span>{v.driverName}</span></div>}
                <div className="info-row"><span>{t("Registration paper")}</span><span className="row" style={{ gap: 8 }}>{v.registrationDocId ? <><DocPhoto id={v.registrationDocId} label={t("View registration")} />{v.registrationExpiry && <ExpiryNote date={v.registrationExpiry} />}</> : <span className="muted small">{t("Not uploaded")}</span>}</span></div>
              </div>
              {v.status === "pending" && (
                <div className="row">
                  <button className="btn btn-gold grow" disabled={busy === v._id} onClick={() => review(v, "approved")}>{busy === v._id ? <Spinner /> : t("Approve")}</button>
                  <button className="btn btn-danger" disabled={busy === v._id} onClick={() => setRejecting(v)}>{t("Reject")}</button>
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

function SuspendModal({ target, onClose, onDone }) {
  const { user } = useAuth();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lift = target.suspended;
  const go = async (e) => {
    e.preventDefault(); setBusy(true); setError("");
    try { onDone(await api(`/admin/users/${enc(target.email)}/suspend`, { method: "PATCH", body: { admin: user.email, suspended: !lift, reason } })); onClose(); }
    catch (err) { setError(err.message); }
    setBusy(false);
  };
  return (
    <Modal title={lift ? `Restore ${target.name}?` : `Suspend ${target.name}?`} onClose={onClose} width={460}>
      <form className="stack" onSubmit={go}>
        <p className="small text-2">{lift ? t("They'll be able to book, drive and manage vehicles again.") : t("They can still log in, see their history and contact support, but can't book rides, go online or change anything. Drivers are taken offline.")}</p>
        {!lift && <textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("Reason (shown to the user)")} maxLength={200} required aria-label={t("Reason")} />}
        <FormError error={error} />
        <button className={`btn btn-lg ${lift ? "btn-gold" : "btn-danger"}`} disabled={busy || (!lift && reason.trim().length < 3)}>{busy ? <Spinner /> : lift ? t("Restore account") : t("Suspend account")}</button>
      </form>
    </Modal>
  );
}

export function Users() {
  useTitle(t("Users"));
  const { user } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState(null);
  const [acting, setActing] = useState(null);
  const [role, setRole] = useState("all");
  const [q, setQ] = useState("");
  useEffect(() => { api(`/admin/users?admin=${enc(user.email)}`).then(setUsers).catch(() => setUsers([])); }, [user.email]);
  const shown = useMemo(() => (users || []).filter((u) => {
    const r = u.isAdmin ? "admin" : u.role;
    if (role === "suspended" ? !u.suspended : role !== "all" && r !== role) return false;
    const s = q.trim().toLowerCase();
    return !s || u.name.toLowerCase().includes(s) || u.email.includes(s) || (u.phone || "").includes(s);
  }), [users, role, q]);
  if (!users) return <PageLoading />;
  return (
    <>
      <PageHead title={t("Users")} sub={t("{n} accounts on Jatrify", { n: users.length })} />
      <div className="row wrap" style={{ marginBottom: 16 }}>
        <div className="chips grow">
          {[["all", t("All")], ["rider", t("Riders")], ["driver", t("Drivers")], ["owner", t("Fleet owners")], ["admin", t("Admins")], ["suspended", t("Suspended")]].map(([k, l]) => (
            <button key={k} className={`chip ${role === k ? "active" : ""}`} onClick={() => setRole(k)}>{l}</button>
          ))}
        </div>
        <input className="input" style={{ maxWidth: 280, height: 40 }} placeholder={t("Search name, email or phone")} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>{t("User")}</th><th>{t("Role")}</th><th>{t("Phone")}</th><th>{t("City")}</th><th>{t("Joined")}</th><th /></tr></thead>
          <tbody>{shown.map((u) => (
            <tr key={u.email}>
              <td><div className="row" style={{ gap: 10 }}><Avatar name={u.name} photo={u.photo} size="sm" /><div><div className="bold small">{u.name}</div><div className="tiny muted">{u.email}</div></div></div></td>
              <td><span className={`badge ${u.isAdmin ? "red" : u.role === "driver" ? "gold" : u.role === "owner" ? "blue" : "gray"}`}>{roleLabel(u.isAdmin ? "admin" : u.role)}{u.role === "driver" && u.online ? " · online" : ""}</span></td>
              <td className="small">{u.phone || "—"}</td>
              <td className="small">{u.location || "—"}</td>
              <td className="small muted">{dateTime(u.createdAt)}</td>
              <td>{u.isAdmin || u.email === user.email ? null : u.suspended
                ? <div className="row" style={{ gap: 8 }}><span className="badge red" title={u.suspendReason}>{t("Suspended")}</span><button className="btn btn-ghost btn-sm" onClick={() => setActing(u)}>{t("Restore")}</button></div>
                : <button className="btn btn-ghost btn-sm" onClick={() => setActing(u)}><Icon name="ban" size={15} />{t("Suspend")}</button>}</td>
            </tr>
          ))}</tbody>
        </table>
        {shown.length === 0 && <p className="muted center" style={{ padding: 20 }}>{t("No users match.")}</p>}
      </div>
      {acting && <SuspendModal target={acting} onClose={() => setActing(null)} onDone={(u) => {
        setUsers((l) => l.map((x) => (x.email === u.email ? { ...x, ...u } : x)));
        toast.info(u.suspended ? `${u.name} suspended` : `${u.name} restored`);
      }} />}
    </>
  );
}

export function AllRides() {
  useTitle(t("All rides"));
  const { user } = useAuth();
  const [rides, setRides] = useState(null);
  const [status, setStatus] = useState("all");
  useEffect(() => { api(`/rides?admin=${enc(user.email)}`).then(setRides).catch(() => setRides([])); }, [user.email]);
  if (!rides) return <PageLoading />;
  const shown = rides.filter((r) => status === "all" || r.status === status);
  return (
    <>
      <PageHead title={t("All rides")} sub={t("{n} rides · {amount} in completed fares", { n: rides.length, amount: taka(rides.filter((r) => r.status === "completed").reduce((s, r) => s + (r.gross ?? r.fare), 0)) })} />
      <div className="chips" style={{ marginBottom: 16 }}>
        {[["all", t("All")], ["scheduled", t("Scheduled")], ["requested", t("Finding driver")], ["accepted", t("Driver assigned")], ["ongoing", t("On trip")], ["completed", t("Completed")], ["cancelled", t("Cancelled")]].map(([k, l]) => (
          <button key={k} className={`chip ${status === k ? "active" : ""}`} onClick={() => setStatus(k)}>{l}</button>
        ))}
      </div>
      {shown.length === 0 ? <Empty icon="route" title={t("No rides here")} /> : <RidesTable rides={shown} />}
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
    <Modal title={t("New promo code")} onClose={onClose} width={520}>
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError("");
        try { await api("/promos", { method: "POST", body: { admin: user.email, ...form, expiresAt: form.expiresAt || null } }); onDone(); onClose(); }
        catch (err) { setError(err.message); }
        setBusy(false);
      }}>
        <div className="field"><label className="label" htmlFor="pcode">{t("Code")}</label>
          <input id="pcode" className="input mono" value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} placeholder={t("EID2027")} maxLength={16} required /></div>
        <div className="seg">
          <button type="button" className={form.kind === "percent" ? "on" : ""} onClick={() => setForm((f) => ({ ...f, kind: "percent" }))}>{t("% off")}</button>
          <button type="button" className={form.kind === "flat" ? "on" : ""} onClick={() => setForm((f) => ({ ...f, kind: "flat" }))}>{t("৳ off")}</button>
        </div>
        <div className="grid two">
          <div className="field"><label className="label" htmlFor="pval">{form.kind === "percent" ? t("Discount (%)") : t("Discount (৳)")}</label>
            <input id="pval" className="input" type="number" min="1" max={form.kind === "percent" ? 100 : 5000} value={form.value} onChange={set("value")} required /></div>
          {form.kind === "percent" && <div className="field"><label className="label" htmlFor="pmax">{t("Max discount (৳)")}</label>
            <input id="pmax" className="input" type="number" min="0" value={form.maxDiscount} onChange={set("maxDiscount")} placeholder={t("No limit")} /></div>}
          <div className="field"><label className="label" htmlFor="pmin">{t("Minimum fare (৳)")}</label>
            <input id="pmin" className="input" type="number" min="0" value={form.minFare} onChange={set("minFare")} placeholder={t("Any fare")} /></div>
          <div className="field"><label className="label" htmlFor="puses">{t("Total uses")}</label>
            <input id="puses" className="input" type="number" min="0" value={form.maxUses} onChange={set("maxUses")} placeholder={t("Unlimited")} /></div>
          <div className="field"><label className="label" htmlFor="pexp">{t("Expires")}</label>
            <input id="pexp" className="input" type="date" value={form.expiresAt} onChange={set("expiresAt")} style={{ colorScheme: "dark" }} /></div>
        </div>
        <label className="row small" style={{ gap: 10, cursor: "pointer" }}><input type="checkbox" checked={form.perUserOnce} onChange={set("perUserOnce")} style={{ accentColor: "#f5c542", width: 18, height: 18 }} />{t("One use per rider")}</label>
        <FormError error={error} />
        <button className="btn btn-gold btn-lg" disabled={busy}>{busy ? <Spinner /> : t("Create code")}</button>
      </form>
    </Modal>
  );
}

export function Promos() {
  useTitle(t("Promo codes"));
  const { user } = useAuth();
  const toast = useToast();
  const [list, setList] = useState(null);
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => api(`/promos?admin=${enc(user.email)}`).then(setList).catch(() => setList([])), [user.email]);
  useEffect(() => { load(); }, [load]);
  if (!list) return <PageLoading />;
  const toggle = async (p) => {
    try { await api(`/promos/${p._id}`, { method: "PATCH", body: { admin: user.email, active: !p.active } }); toast.success(p.active ? t("{code} switched off", { code: p.code }) : t("{code} switched on", { code: p.code })); load(); }
    catch (err) { toast.error(t("Couldn't update"), err.message); }
  };
  return (
    <>
      <PageHead title={t("Promo codes")} sub={t("Discounts riders can enter when they book. Jatrify covers the discount, so drivers still earn the full fare.")}>
        <button className="btn btn-gold" onClick={() => setAdding(true)}><Icon name="plus" />{t("New code")}</button>
      </PageHead>
      {list.length === 0 ? <Empty icon="tag" title={t("No promo codes yet")} /> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t("Code")}</th><th>{t("Discount")}</th><th>{t("Rules")}</th><th>{t("Used")}</th><th>{t("Status")}</th><th /></tr></thead>
            <tbody>{list.map((p) => {
              const expired = p.expiresAt && new Date(p.expiresAt) < new Date();
              return (
                <tr key={p._id}>
                  <td><span className="mono bold">{p.code}</span></td>
                  <td className="small">{p.description}</td>
                  <td className="tiny muted">{[p.minFare && t("Fares from {amount}", { amount: taka(p.minFare) }), p.perUserOnce && t("Once per rider"), p.maxUses && t("{n} uses total", { n: p.maxUses }), p.expiresAt && t("Until {date}", { date: p.expiresAt.slice(0, 10) })].filter(Boolean).join(" · ") || t("No limits")}</td>
                  <td className="small">{p.usedCount || 0}</td>
                  <td>{expired ? <span className="badge gray">{t("Expired")}</span> : p.active ? <span className="badge green"><span className="dot" />{t("Active")}</span> : <span className="badge gray">{t("Off")}</span>}</td>
                  <td><button className="btn btn-ghost btn-sm" onClick={() => toggle(p)}>{p.active ? t("Switch off") : t("Switch on")}</button></td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
      {adding && <NewPromo onClose={() => setAdding(false)} onDone={() => { toast.success(t("Promo code created")); load(); }} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Safety alerts (SOS from riders and drivers)
// ---------------------------------------------------------------------------
export function SafetyAlerts() {
  useTitle(t("Safety alerts"));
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
      <PageHead title={t("Safety alerts")} sub={t("SOS reports sent from the Safety button during a trip. Call the person first, then resolve.")} />
      <div className="tabs">
        {[["open", t("Open")], ["resolved", t("Resolved")], ["all", t("All")]].map(([k, l]) => <button key={k} className={`tab ${status === k ? "active" : ""}`} onClick={() => { setList(null); setStatus(k); }}>{l}</button>)}
      </div>
      {!list ? <PageLoading /> : list.length === 0 ? (
        <Empty icon="shield" title={status === "open" ? t("No open alerts") : t("Nothing here")}>{status === "open" ? t("Alerts from riders and drivers will appear here straight away.") : ""}</Empty>
      ) : (
        <div className="stack">
          {list.map((i) => (
            <div key={i._id} className={`card incident ${i.status}`}>
              <div className="row between wrap" style={{ gap: 10 }}>
                <div className="row" style={{ gap: 10 }}>
                  <Icon name="siren" size={22} style={{ color: i.status === "open" ? "var(--red)" : "var(--muted)" }} />
                  <div><b>{i.byName}</b> <span className="muted small">({i.role}) · {timeAgo(i.createdAt)}</span><div className="tiny muted">{dateTime(i.createdAt)}</div></div>
                </div>
                {i.status === "open" ? <span className="badge red"><span className="dot" />{t("Open")}</span> : <span className="badge gray">Resolved by {i.resolvedBy}</span>}
              </div>
              {i.note && <p className="panel small" style={{ margin: "12px 0 0" }}>“{i.note}”</p>}
              <div className="grid two" style={{ marginTop: 12, gap: 6 }}>
                <div className="info-row"><span>{t("Trip")}</span><span className="small">{i.ride.pickup} → {i.ride.dropoff}</span></div>
                <div className="info-row"><span>{t("Status then")}</span><span className="small">{i.ride.status}</span></div>
                <div className="info-row"><span>{t("Rider")}</span><span className="small">{i.ride.riderName} {i.ride.riderPhone && <a className="link" href={`tel:${i.ride.riderPhone}`}>{i.ride.riderPhone}</a>}</span></div>
                <div className="info-row"><span>{t("Driver")}</span><span className="small">{i.ride.driverName || "—"} {i.ride.driverPhone && <a className="link" href={`tel:${i.ride.driverPhone}`}>{i.ride.driverPhone}</a>}</span></div>
                {i.ride.vehicle && <div className="info-row"><span>{t("Vehicle")}</span><span className="small">{i.ride.vehicle}</span></div>}
                <div className="info-row"><span>{t("Location")}</span><span className="small">{i.location ? <a className="link" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${i.location.lat},${i.location.lng}`}>{t("Open in Google Maps")}</a> : t("Not shared")}</span></div>
              </div>
              {i.resolution && <p className="tiny muted" style={{ marginTop: 10 }}>Resolution: {i.resolution}</p>}
              {i.status === "open" && (
                resolving === i._id ? (
                  <form className="row wrap" style={{ marginTop: 12 }} onSubmit={async (e) => {
                    e.preventDefault();
                    try { await api(`/incidents/${i._id}`, { method: "PATCH", body: { admin: user.email, note } }); toast.success(t("Alert resolved")); setResolving(null); setNote(""); load(); }
                    catch (err) { toast.error(t("Couldn't resolve"), err.message); }
                  }}>
                    <input className="input grow" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("What happened? e.g. Called rider, all fine")} aria-label={t("Resolution note")} />
                    <button className="btn btn-gold">{t("Mark resolved")}</button>
                  </form>
                ) : <button className="btn btn-outline btn-sm" style={{ marginTop: 12 }} onClick={() => setResolving(i._id)}>{t("Resolve…")}</button>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// Driver payouts: what each driver has earned after commission, and what's been paid
function PayModal({ row, onClose, onDone }) {
  const { user } = useAuth();
  const [amount, setAmount] = useState(String(Math.max(0, row.balance)));
  const [note, setNote] = useState("bKash payout");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal title={`Pay ${row.name}`} onClose={onClose} width={440}>
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError("");
        try { await api("/admin/payouts", { method: "POST", body: { admin: user.email, payee: row.email, amount: Number(amount), note } }); onDone(); onClose(); }
        catch (err) { setError(err.message); }
        setBusy(false);
      }}>
        <div className="panel small"><div className="info-row"><span>{t("Still owed")}</span><b>{taka(row.balance)}</b></div><div className="info-row"><span>{t("Phone")}</span><span>{row.phone || "—"}</span></div></div>
        <p className="tiny muted">{t("Send the money yourself (bKash, bank), then record it here. The driver gets a notification.")}</p>
        <div className="field"><label className="label" htmlFor="p-amt">{t("Amount paid (৳)")}</label><input id="p-amt" className="input" type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} required /></div>
        <div className="field"><label className="label" htmlFor="p-note">{t("Note")}</label><input id="p-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} /></div>
        <FormError error={error} />
        <button className="btn btn-gold btn-lg" disabled={busy || !(Number(amount) > 0)}>{busy ? <Spinner /> : t("Record payout")}</button>
      </form>
    </Modal>
  );
}

export function Payouts() {
  useTitle(t("Payouts"));
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [paying, setPaying] = useState(null);
  const load = useCallback(() => api(`/admin/payouts?admin=${enc(user.email)}`).then(setData).catch(() => setData({ rows: [] })), [user.email]);
  useEffect(() => { load(); }, [load]);
  if (!data) return <PageLoading />;
  const owed = data.rows.reduce((s, r) => s + Math.max(0, r.balance), 0);
  return (
    <>
      <PageHead title={t("Driver payouts")} sub={t("Drivers keep fares minus {pct}% Jatrify commission. Tips are never commissioned. Set COMMISSION_PCT on the server to change it.", { pct: data.commissionPct })} />
      <div className="grid three" style={{ marginBottom: 20 }}>
        <Stat label={t("Owed to drivers")} value={taka(owed)} icon="wallet" accent />
        <Stat label={t("Commission earned")} value={taka(data.rows.reduce((s, r) => s + r.commission, 0))} icon="chart" />
        <Stat label={t("Paid out so far")} value={taka(data.rows.reduce((s, r) => s + r.paidOut, 0))} icon="checkCircle" />
      </div>
      {data.rows.length === 0 ? <Empty icon="wallet" title={t("No drivers yet")} /> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t("Driver")}</th><th>{t("Trips")}</th><th>{t("Fares + fees")}</th><th>{t("Commission")}</th><th>{t("Tips")}</th><th>{t("Paid")}</th><th>{t("Owed")}</th><th /></tr></thead>
            <tbody>{data.rows.map((r) => (
              <tr key={r.email}>
                <td><div className="bold small">{r.name}</div><div className="tiny muted">{r.email}</div></td>
                <td className="small">{r.trips}</td>
                <td className="small">{taka(r.fares)}</td>
                <td className="small" style={{ color: r.commission ? "var(--red)" : undefined }}>{r.commission ? `−${taka(r.commission)}` : taka(0)}</td>
                <td className="small">{taka(r.tips)}</td>
                <td className="small">{taka(r.paidOut)}{r.lastPayoutAt && <div className="tiny muted">{timeAgo(r.lastPayoutAt)}</div>}</td>
                <td><b style={{ color: r.balance > 0 ? "var(--gold)" : "inherit" }}>{taka(r.balance)}</b></td>
                <td>{r.balance > 0 && <button className="btn btn-gold btn-sm" onClick={() => setPaying(r)}>{t("Pay")}</button>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {paying && <PayModal row={paying} onClose={() => setPaying(null)} onDone={() => { toast.success(t("Payout recorded"), t("{name} has been notified.", { name: paying.name })); load(); }} />}
    </>
  );
}

// Live city map: every online driver and every trip in progress
export function LiveMap() {
  useTitle(t("Live map"));
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState("all");
  usePoll(async () => { try { setData(await api(`/admin/live?admin=${enc(user.email)}`)); } catch { /* keep last */ } }, 8000, true, [user.email]);
  // Trip pickups are drawn as dots; drivers are drawn as cars and also used to fit the map (kind "car" isn't drawn twice)
  const pts = useMemo(() => (data ? [
    ...data.rides.filter((r) => filter === "all" || r.status === filter).map((r) => ({ ...r.pickup, kind: "dot" })),
    ...data.drivers.map((d) => ({ lat: d.lat, lng: d.lng, kind: "car" })),
  ] : []), [data, filter]);
  if (!data) return <PageLoading />;
  const free = data.drivers.filter((d) => !d.busy).length;
  const alerts = data.rides.filter((r) => r.check);
  return (
    <>
      <PageHead title={t("Live map")} sub={t("Online drivers and trips in progress across Dhaka. Updates every few seconds.")} />
      <div className="grid four" style={{ marginBottom: 16 }}>
        <Stat label={t("Drivers online")} value={data.drivers.length} icon="car" accent hint={`${free} free · ${data.drivers.length - free} on a trip`} />
        <Stat label={t("Waiting for a driver")} value={data.rides.filter((r) => r.status === "requested").length} icon="clock" />
        <Stat label={t("Trips in progress")} value={data.rides.filter((r) => r.status !== "requested").length} icon="route" />
        <Stat label={t("RideCheck alerts")} value={alerts.length} icon="siren" />
      </div>
      <div className="grid aside">
        <div className="card" style={{ padding: 0, overflow: "hidden", height: 520 }}>
          <MapView points={pts.length ? pts : [{ lat: 23.7808, lng: 90.4074, kind: "dot" }]} cars={data.drivers} maxZoom={14} padding={50} interactive />
        </div>
        <div className="stack">
          <div className="tabs" style={{ marginBottom: 0 }}>
            {[["all", t("All")], ["requested", t("Waiting")], ["accepted", t("On the way")], ["ongoing", t("On trip")]].map(([k, l]) => <button key={k} className={`tab ${filter === k ? "active" : ""}`} onClick={() => setFilter(k)}>{l}</button>)}
          </div>
          {data.rides.filter((r) => filter === "all" || r.status === filter).slice(0, 30).map((r) => (
            <div key={r._id} className="card tight stack sm" style={r.check ? { borderColor: "var(--red)" } : undefined}>
              <div className="row between"><Status status={r.status} /><b className="small">{taka(r.fare)}</b></div>
              <RouteMini pickup={r.pickup.name} dropoff={r.mode === "rental" ? t("Hourly rental") : r.dropoff.name} />
              <div className="tiny muted">{r.riderName}{r.driverName ? ` · ${r.driverName}` : ""} · {r.typeName}{r.mode && r.mode !== "ride" ? ` · ${r.mode}` : ""}</div>
              {r.check && <div className="tiny" style={{ color: "var(--red)" }}>RideCheck: {r.check === "stopped" ? "car stopped for a long time" : "car off the planned route"}</div>}
            </div>
          ))}
          {data.rides.length === 0 && <p className="small muted">{t("No trips right now.")}</p>}
        </div>
      </div>
    </>
  );
}

// Why trips get cancelled (last 30 days)
function CancelReasons() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  useEffect(() => { api(`/admin/cancellations?admin=${enc(user.email)}&days=30`).then(setData).catch(() => {}); }, [user.email]);
  if (!data || (!data.riderTotal && !data.driverTotal)) return null;
  const Bars = ({ list, total, color }) => (
    <div className="stack sm">
      {list.map((x) => (
        <div key={x.code}>
          <div className="row between small"><span>{t(x.label)}</span><b>{x.count}</b></div>
          <div className="progress thin"><div style={{ width: `${Math.round((x.count / total) * 100)}%`, background: color }} /></div>
        </div>
      ))}
    </div>
  );
  return (
    <>
      <h3 style={{ fontSize: 18, marginBottom: 12 }}>{t("Why trips were cancelled (30 days)")}</h3>
      <div className="grid duo" style={{ marginBottom: 28 }}>
        <div className="card stack sm"><b>{t("Riders")} · {data.riderTotal}</b>{data.riderTotal ? <Bars list={data.rider} total={data.riderTotal} color="var(--red)" /> : <p className="small muted">{t("None")}</p>}</div>
        <div className="card stack sm"><b>{t("Drivers")} · {data.driverTotal}</b>{data.driverTotal ? <Bars list={data.driver} total={data.driverTotal} color="var(--amber)" /> : <p className="small muted">{t("None")}</p>}</div>
      </div>
    </>
  );
}

// Check drivers' licence photos
export function Licences() {
  useTitle(t("Licences"));
  const { user } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState("pending");
  const [list, setList] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [reason, setReason] = useState("");
  const load = useCallback(() => api(`/admin/licences?admin=${enc(user.email)}&status=${status}`).then(setList).catch(() => setList([])), [user.email, status]);
  useEffect(() => { setList(null); load(); }, [load]);
  const decide = async (d, st, why) => {
    try { await api(`/admin/licences/${enc(d.email)}`, { method: "PATCH", body: { admin: user.email, status: st, reason: why } }); toast.success(st === "verified" ? t("{name}'s licence verified", { name: d.name }) : t("{name} has been told what to fix", { name: d.name })); setRejecting(null); setReason(""); load(); }
    catch (err) { toast.error(t("Couldn't update"), err.message); }
  };
  return (
    <>
      <PageHead title={t("Driver licences")} sub={t("Check each driver's licence photo before fleet owners can approve them.")} />
      <div className="tabs">
        {[["pending", t("To check")], ["verified", t("Verified")], ["rejected", t("Not accepted")]].map(([k, l]) => <button key={k} className={`tab ${status === k ? "active" : ""}`} onClick={() => setStatus(k)}>{l}</button>)}
      </div>
      {!list ? <PageLoading /> : list.length === 0 ? <Empty icon="card" title={t("Nothing here")}>{status === "pending" ? t("New licence uploads appear here, and you'll get a notification.") : ""}</Empty> : (
        <div className="grid duo">
          {list.map((d) => (
            <div key={d.email} className="card stack sm">
              <div className="row" style={{ gap: 10 }}><Avatar name={d.name} photo={d.photo} /><div className="grow"><b>{d.name}</b><div className="tiny muted">{d.email} · {d.phone}</div></div></div>
              <div className="info-row"><span>{t("Licence photo")}</span><span className="row" style={{ gap: 8 }}><DocPhoto id={d.licenceDocId} label={t("View licence")} />{d.licenceExpiry && <ExpiryNote date={d.licenceExpiry} />}</span></div>
              {d.licenceReason && <div className="tiny" style={{ color: "var(--red)" }}>{d.licenceReason}</div>}
              {status !== "verified" && <div className="row">
                <button className="btn btn-gold grow" onClick={() => decide(d, "verified")}>{t("Verify")}</button>
                {status === "pending" && <button className="btn btn-ghost" onClick={() => setRejecting(d)}>{t("Not accepted")}</button>}
              </div>}
            </div>
          ))}
        </div>
      )}
      {rejecting && (
        <Modal title={t("What's wrong with {name}'s licence?", { name: rejecting.name })} onClose={() => setRejecting(null)} width={440}>
          <div className="stack">
            <div className="chips">{[t("The photo is blurry"), t("The licence has expired"), t("Name doesn't match the account"), t("Not a driving licence")].map((r) => <button key={r} type="button" className={`chip ${reason === r ? "active" : ""}`} onClick={() => setReason(r)}>{r}</button>)}</div>
            <textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("Reason shown to the driver")} maxLength={200} aria-label={t("Reason")} />
            <button className="btn btn-danger btn-lg" disabled={reason.trim().length < 3} onClick={() => decide(rejecting, "rejected", reason)}>{t("Send to driver")}</button>
          </div>
        </Modal>
      )}
    </>
  );
}

// Driver bonuses (quests)
export function Bonuses() {
  useTitle(t("Driver bonuses"));
  const { user } = useAuth();
  const toast = useToast();
  const [list, setList] = useState(null);
  const [form, setForm] = useState({ title: "", target: 10, reward: 300, days: 7, types: [] });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api(`/admin/quests?admin=${enc(user.email)}`).then(setList).catch(() => setList([])), [user.email]);
  useEffect(() => { load(); }, [load]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const create = async (e) => {
    e.preventDefault(); setBusy(true); setError("");
    try { await api("/admin/quests", { method: "POST", body: { admin: user.email, ...form, target: Number(form.target), reward: Number(form.reward), days: Number(form.days) } }); toast.success(t("Bonus created"), t("All drivers have been notified.")); setForm({ title: "", target: 10, reward: 300, days: 7, types: [] }); load(); }
    catch (err) { setError(err.message); }
    setBusy(false);
  };
  if (!list) return <PageLoading />;
  const active = (q) => q.active && new Date(q.endsAt).getTime() > Date.now();
  return (
    <>
      <PageHead title={t("Driver bonuses")} sub={t("Reward drivers for finishing a number of trips in a time window. Bonuses are added to their payout.")} />
      <div className="grid aside">
        <div className="stack">
          {list.length === 0 && <Empty icon="trophy" title={t("No bonuses yet")}>{t("Create one to get more drivers on the road at busy times.")}</Empty>}
          {list.map((q) => (
            <div key={q._id} className="card stack sm">
              <div className="row between wrap" style={{ gap: 8 }}><b>{q.title}</b><span className={`badge ${active(q) ? "green" : "gray"}`}>{active(q) ? t("Running") : t("Ended")}</span></div>
              <div className="small muted">{t("{target} trips in {days} days → {reward}", { target: q.target, days: q.days, reward: taka(q.reward) })}{q.types?.length ? ` · ${q.types.map((x) => typesById[x]?.name).join(", ")}` : ""}</div>
              <div className="row between small"><span>{t("{n} drivers earned it · {amount} paid", { n: q.winners, amount: taka(q.paid) })}</span>
                {active(q) && <button className="btn btn-ghost btn-sm" onClick={async () => { await api(`/admin/quests/${q._id}`, { method: "PATCH", body: { admin: user.email } }); load(); }}>{t("End now")}</button>}</div>
            </div>
          ))}
        </div>
        <form className="card stack" onSubmit={create}>
          <b>{t("New bonus")}</b>
          <input className="input" value={form.title} onChange={set("title")} placeholder={t("Title, e.g. Eid rush")} aria-label={t("Title")} maxLength={80} required />
          <div className="row" style={{ gap: 8 }}>
            <label className="field grow"><span className="label">{t("Trips")}</span><input className="input" type="number" min="1" value={form.target} onChange={set("target")} /></label>
            <label className="field grow"><span className="label">{t("Reward ৳")}</span><input className="input" type="number" min="10" value={form.reward} onChange={set("reward")} /></label>
            <label className="field grow"><span className="label">{t("Days")}</span><input className="input" type="number" min="1" max="31" value={form.days} onChange={set("days")} /></label>
          </div>
          <div className="chips">{Object.values(typesById).map((rt) => (
            <button key={rt.id} type="button" className={`chip ${form.types.includes(rt.id) ? "active" : ""}`} onClick={() => setForm((f) => ({ ...f, types: f.types.includes(rt.id) ? f.types.filter((x) => x !== rt.id) : [...f.types, rt.id] }))}>{rt.name}</button>
          ))}</div>
          <span className="tiny muted">{t("Leave ride types empty to count every trip.")}</span>
          <FormError error={error} />
          <button className="btn btn-gold btn-lg" disabled={busy}>{busy ? <Spinner /> : t("Create bonus")}</button>
        </form>
      </div>
    </>
  );
}

// Gift cards: codes that add Jatrify credit
export function GiftCards() {
  useTitle(t("Gift cards"));
  const { user } = useAuth();
  const toast = useToast();
  const [list, setList] = useState(null);
  const [form, setForm] = useState({ amount: 200, maxUses: 1, days: 90, note: "", code: "" });
  const [error, setError] = useState("");
  const load = useCallback(() => api(`/admin/gifts?admin=${enc(user.email)}`).then(setList).catch(() => setList([])), [user.email]);
  useEffect(() => { load(); }, [load]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const create = async (e) => {
    e.preventDefault(); setError("");
    try { const g = await api("/admin/gifts", { method: "POST", body: { admin: user.email, ...form, amount: Number(form.amount), maxUses: Number(form.maxUses), days: Number(form.days) } }); toast.success(t("Gift card {code} created", { code: g.code })); setForm((f) => ({ ...f, code: "", note: "" })); load(); }
    catch (err) { setError(err.message); }
  };
  if (!list) return <PageLoading />;
  return (
    <>
      <PageHead title={t("Gift cards")} sub={t("Codes riders redeem in their wallet for Jatrify credit. Give them away or sell them yourself.")} />
      <div className="grid aside">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t("Code")}</th><th>{t("Value")}</th><th>{t("Used")}</th><th>{t("Expires")}</th><th /></tr></thead>
            <tbody>{list.map((g) => {
              const live = g.active && new Date(g.expiresAt).getTime() > Date.now() && g.uses < g.maxUses;
              return (
                <tr key={g._id}>
                  <td><b className="mono">{g.code}</b>{g.note && <div className="tiny muted">{g.note}</div>}</td>
                  <td>{taka(g.amount)}</td>
                  <td className="small">{g.uses} / {g.maxUses}</td>
                  <td className="small">{g.expiresAt.slice(0, 10)}{!live && <div><span className="badge gray">{t("Not usable")}</span></div>}</td>
                  <td>{g.active && <button className="btn btn-ghost btn-sm" onClick={async () => { await api(`/admin/gifts/${g._id}`, { method: "PATCH", body: { admin: user.email } }); load(); }}>{t("Switch off")}</button>}</td>
                </tr>
              );
            })}</tbody>
          </table>
          {list.length === 0 && <p className="muted center" style={{ padding: 20 }}>{t("No gift cards yet.")}</p>}
        </div>
        <form className="card stack" onSubmit={create}>
          <b>{t("New gift card")}</b>
          <div className="row" style={{ gap: 8 }}>
            <label className="field grow"><span className="label">{t("Value ৳")}</span><input className="input" type="number" min="10" max="5000" value={form.amount} onChange={set("amount")} /></label>
            <label className="field grow"><span className="label">{t("Uses")}</span><input className="input" type="number" min="1" max="1000" value={form.maxUses} onChange={set("maxUses")} /></label>
            <label className="field grow"><span className="label">{t("Days")}</span><input className="input" type="number" min="1" max="365" value={form.days} onChange={set("days")} /></label>
          </div>
          <input className="input mono" value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} placeholder={t("Code (optional, e.g. EID2026)")} aria-label={t("Code")} maxLength={20} />
          <input className="input" value={form.note} onChange={set("note")} placeholder={t("Note, e.g. Eid campaign")} aria-label={t("Note")} maxLength={100} />
          <FormError error={error} />
          <button className="btn btn-gold btn-lg">{t("Create gift card")}</button>
        </form>
      </div>
    </>
  );
}
