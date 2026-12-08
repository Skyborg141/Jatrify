import { useCallback, useEffect, useState } from "react";
import Icon from "../../components/Icons";
import VehicleArt from "../../components/VehicleArt";
import { Avatar, Confirm, Empty, FormError, Modal, PageLoading, RouteMini, Spinner, Stars, Stat, Status, useToast } from "../../components/ui";
import { useAuth } from "../../auth/AuthProvider";
import { api, enc } from "../../lib/api";
import { dateTime, taka, timeAgo, plural } from "../../lib/format";
import { rideTypes, typesById } from "../../lib/pricing";
import useTitle from "../../hooks/useTitle";
import { PageHead } from "./DashboardLayout";
import { conditionBadge, DocPhoto, DocUpload, ExpiryNote } from "./Driver";
import { t } from "../../lib/i18n";

// ---------------------------------------------------------------------------
// Fleet: vehicles
// ---------------------------------------------------------------------------
function AddVehicle({ onClose, onDone }) {
  const { user } = useAuth();
  const [form, setForm] = useState({ type: "go", model: "", plate: "", color: "", year: "" });
  const [regDoc, setRegDoc] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <Modal title={t("Add a vehicle")} onClose={onClose} width={600}>
      <form className="stack lg" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError("");
        try { await api("/vehicles", { method: "POST", body: { ownerEmail: user.email, ...form, registrationDocId: regDoc ? regDoc._id : undefined } }); onDone(); onClose(); }
        catch (err) { setError(err.message); }
        setBusy(false);
      }}>
        <div className="stack sm">
          <span className="label">{t("Vehicle type")}</span>
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(92px, 1fr))", gap: 8 }}>
            {rideTypes.map((rt) => (
              <button type="button" key={rt.id} className={`role-card ${form.type === rt.id ? "selected" : ""}`} style={{ padding: "10px 6px" }} onClick={() => setForm((f) => ({ ...f, type: rt.id }))}>
                <div className="vart"><VehicleArt type={rt.id} /></div><b>{t(rt.short)}</b>
              </button>
            ))}
          </div>
        </div>
        <div className="grid two">
          <div className="field"><label className="label" htmlFor="vmodel">{t("Make & model")}</label>
            <input id="vmodel" className="input" value={form.model} onChange={set("model")} placeholder={t("Toyota Axio")} required /></div>
          <div className="field"><label className="label" htmlFor="vplate">{t("Registration (BRTA) number")}</label>
            <input id="vplate" className="input mono" value={form.plate} onChange={set("plate")} placeholder={t("DHAKA METRO-GA 12-3456")} required /></div>
        </div>
        <div className="grid two">
          <div className="field"><label className="label" htmlFor="vcolor">{t("Colour")}</label>
            <input id="vcolor" className="input" value={form.color} onChange={set("color")} placeholder={t("White")} /></div>
          <div className="field"><label className="label" htmlFor="vyear">{t("Year")}</label>
            <input id="vyear" className="input" type="number" min="1990" max="2030" value={form.year} onChange={set("year")} placeholder="2019" /></div>
        </div>
        <div className="row wrap" style={{ gap: 10 }}>
          <DocUpload kind="registration" label={regDoc ? t("Replace registration photo") : t("Add registration paper photo")} className="btn btn-outline btn-sm" onDone={setRegDoc} />
          {regDoc ? <span className="small" style={{ color: "var(--green)" }}><Icon name="checkCircle" size={15} style={{ verticalAlign: "-3px" }} /> Photo added · valid until {regDoc.expiresAt}</span> : <span className="tiny muted">{t("Optional, but it speeds up approval.")}</span>}
        </div>
        <div className="panel small text-2"><Icon name="info" size={16} style={{ color: "var(--gold)", verticalAlign: "-3px", marginRight: 6 }} />{t("The Jatrify team reviews every vehicle. Once approved, drivers can apply to drive it.")}</div>
        <FormError error={error} />
        <button className="btn btn-gold btn-lg" disabled={busy}>{busy ? <Spinner /> : t("Submit for approval")}</button>
      </form>
    </Modal>
  );
}

export function Fleet() {
  useTitle(t("Fleet"));
  const { user } = useAuth();
  const toast = useToast();
  const [vehicles, setVehicles] = useState(null);
  const [stats, setStats] = useState(null);
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [v, s] = await Promise.all([api(`/vehicles?owner=${enc(user.email)}`), api(`/stats/owner/${enc(user.email)}`)]);
      setVehicles(v); setStats(s);
    } catch (err) { setError(err.message); }
  }, [user.email]);
  useEffect(() => { load(); }, [load]);

  if (!vehicles && !error) return <PageLoading />;
  const shown = (vehicles || []).filter((v) => filter === "all" || v.status === filter || (filter === "nodriver" && v.status === "approved" && !v.driverEmail));

  return (
    <>
      <PageHead title={t("Your fleet")} sub={t("Add vehicles, track approvals and see who's driving.")}>
        <button className="btn btn-gold" onClick={() => setAdding(true)}><Icon name="plus" />{t("Add vehicle")}</button>
      </PageHead>
      <FormError error={error} />
      {stats && (
        <div className="grid four" style={{ marginBottom: 24 }}>
          <Stat label={t("Fleet earnings")} value={taka(stats.earnings)} icon="wallet" accent hint={plural(stats.trips, "completed trip")} />
          <Stat label={t("Vehicles")} value={stats.vehicles} icon="car" hint={`${stats.approved} approved · ${stats.pending} pending`} />
          <Stat label={t("Active drivers")} value={stats.drivers} icon="users" />
          <Stat label={t("Applications to review")} value={stats.pendingApplications} icon="inbox" />
        </div>
      )}
      <div className="chips" style={{ marginBottom: 16 }}>
        {[["all", t("All")], ["approved", t("Approved")], ["pending", t("Pending review")], ["nodriver", t("Needs a driver")], ["rejected", t("Rejected")]].map(([k, l]) => (
          <button key={k} className={`chip ${filter === k ? "active" : ""}`} onClick={() => setFilter(k)}>{l}</button>
        ))}
      </div>
      {vehicles.length === 0 ? (
        <Empty icon="car" title={t("Add your first vehicle")} action={<button className="btn btn-gold" onClick={() => setAdding(true)}><Icon name="plus" />{t("Add vehicle")}</button>}>
          List a car, CNG, bike or van. After approval, drivers can apply to drive it.
        </Empty>
      ) : shown.length === 0 ? <p className="muted">{t("No vehicles match this filter.")}</p> : (
        <div className="grid three">
          {shown.map((v) => (
            <div key={v._id} className="vehicle-card">
              <div className="art"><VehicleArt type={v.type} /></div>
              <div className="row between top">
                <div><div className="bold" style={{ fontSize: 17 }}>{v.model}</div><div className="tiny muted">{typesById[v.type]?.name} · {v.color || "—"}{v.year ? ` · ${v.year}` : ""}</div></div>
                <Status status={v.status} />
              </div>
              <span className="plate" style={{ alignSelf: "flex-start" }}>{v.plate}</span>
              <div className="row between wrap" style={{ gap: 8 }}>
                <span className="tiny muted row" style={{ gap: 6 }}>Registration: {v.registrationExpiry ? <ExpiryNote date={v.registrationExpiry} /> : <span style={{ color: "var(--amber)" }}>{t("no papers uploaded")}</span>}</span>
                <DocUpload kind="registration" label={v.registrationExpiry ? t("Renew papers") : t("Upload papers")} className="link-btn"
                  onDone={async (doc) => {
                    try { await api(`/vehicles/${v._id}/registration`, { method: "PATCH", body: { ownerEmail: user.email, registrationDocId: doc._id } }); toast.success(t("Registration updated")); load(); }
                    catch (err) { toast.error(t("Couldn't update"), err.message); }
                  }} />
              </div>
              {v.status === "rejected" && v.reviewNote && <p className="small" style={{ color: "var(--red)" }}>{v.reviewNote}</p>}
              {v.driverEmail ? (
                <div className="panel row" style={{ padding: "10px 12px" }}>
                  <Avatar name={v.driverName} photo={v.driverPhoto} size="sm" />
                  <div className="grow"><div className="small bold">{v.driverName}</div><div className="tiny muted">{v.driverPhone || v.driverEmail}</div></div>
                  <button className="btn btn-ghost btn-sm" onClick={() => setConfirm({ kind: "unassign", v })}>{t("Remove")}</button>
                </div>
              ) : v.status === "approved" ? (
                <div className="small muted row" style={{ gap: 6 }}><Icon name="users" size={16} />{t("No driver yet. Applications appear under Drivers.")}</div>
              ) : v.status === "pending" ? (
                <div className="small muted row" style={{ gap: 6 }}><Icon name="clock" size={16} />{t("Waiting for Jatrify to approve.")}</div>
              ) : null}
              <button className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start", color: "var(--muted)" }} onClick={() => setConfirm({ kind: "delete", v })}><Icon name="trash" />{t("Delete vehicle")}</button>
            </div>
          ))}
        </div>
      )}
      {adding && <AddVehicle onClose={() => setAdding(false)} onDone={() => { toast.success(t("Vehicle submitted"), t("We'll review it shortly.")); load(); }} />}
      {confirm && (
        <Confirm danger
          title={confirm.kind === "delete" ? `Delete ${confirm.v.model}?` : t("Remove {name} from this vehicle?", { name: confirm.v.driverName })}
          message={confirm.kind === "delete" ? t("The vehicle is removed from your fleet and its driver is unassigned. Past trips stay in your history.") : t("They'll go offline and can no longer take rides in this vehicle.")}
          confirmLabel={confirm.kind === "delete" ? t("Delete") : t("Remove driver")}
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            try {
              if (confirm.kind === "delete") await api(`/vehicles/${confirm.v._id}?owner=${enc(user.email)}`, { method: "DELETE" });
              else await api(`/vehicles/${confirm.v._id}/unassign`, { method: "PATCH", body: { ownerEmail: user.email } });
              toast.success(confirm.kind === "delete" ? t("Vehicle deleted") : t("Driver removed")); load();
            } catch (err) { toast.error(t("Couldn't do that"), err.message); }
          }} />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Drivers: applications
// ---------------------------------------------------------------------------
export function FleetDrivers() {
  useTitle(t("Drivers"));
  const { user } = useAuth();
  const toast = useToast();
  const [apps, setApps] = useState(null);
  const [busy, setBusy] = useState("");
  const load = useCallback(() => api(`/applications?owner=${enc(user.email)}`).then(setApps).catch(() => setApps([])), [user.email]);
  useEffect(() => { load(); }, [load]);
  if (!apps) return <PageLoading />;

  const answer = async (a, status) => {
    setBusy(a._id + status);
    try { await api(`/applications/${a._id}`, { method: "PATCH", body: { ownerEmail: user.email, status } }); toast.success(status === "approved" ? t("{name} can now drive the {model}", { name: a.driverName, model: a.vehicle.model }) : t("Application declined")); load(); }
    catch (err) { toast.error(t("Couldn't update"), err.message); }
    setBusy("");
  };
  const pending = apps.filter((a) => a.status === "pending");
  const past = apps.filter((a) => a.status !== "pending");

  return (
    <>
      <PageHead title={t("Drivers")} sub={t("Choose who drives your vehicles.")} />
      <h3 style={{ fontSize: 18, marginBottom: 12 }}>Waiting for you ({pending.length})</h3>
      {pending.length === 0 ? <Empty icon="inbox" title={t("No new applications")}>{t("When drivers apply to drive one of your approved vehicles, they'll appear here.")}</Empty> : (
        <div className="grid two">
          {pending.map((a) => (
            <div key={a._id} className="card stack">
              <div className="driver-card">
                <Avatar name={a.driverName} photo={a.driverPhoto} size="lg" />
                <div className="grow"><div className="bold" style={{ fontSize: 17 }}>{a.driverName}</div><div className="small muted">{a.driverPhone || a.driverEmail}</div></div>
                <span className="tiny muted">{timeAgo(a.createdAt)}</span>
              </div>
              <div>
                <div className="info-row"><span>{t("Wants to drive")}</span><span>{a.vehicle.model} · <span className="mono small">{a.vehicle.plate}</span></span></div>
                <div className="info-row"><span>{t("Licence")}</span><span className="row" style={{ gap: 10 }}><span className="mono">{a.licenseNo}</span>{a.licenceDocId && <DocPhoto id={a.licenceDocId} label={t("View licence")} />}</span></div>
                <div className="info-row"><span>{t("Licence check")}</span><span>{a.licenceStatus === "verified" ? <span className="badge green">{t("Verified by Jatrify")}</span> : a.licenceStatus === "rejected" ? <span className="badge red">{t("Not accepted")}</span> : <span className="badge amber">{t("Jatrify is checking")}</span>}</span></div>
                <div className="info-row"><span>{t("Experience")}</span><span>{a.experienceYears} year{a.experienceYears === 1 ? "" : "s"}</span></div>
              </div>
              {a.note && <p className="small text-2 panel">“{a.note}”</p>}
              <div className="row">
                <button className="btn btn-gold grow" disabled={!!busy || a.licenceStatus !== "verified"} title={a.licenceStatus !== "verified" ? t("Jatrify is still checking this driver's licence") : ""} onClick={() => answer(a, "approved")}>{busy === a._id + "approved" ? <Spinner /> : t("Approve")}</button>
                <button className="btn btn-danger" disabled={!!busy} onClick={() => answer(a, "rejected")}>{t("Decline")}</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {past.length > 0 && (
        <>
          <h3 style={{ fontSize: 18, margin: "28px 0 12px" }}>{t("History")}</h3>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t("Driver")}</th><th>{t("Vehicle")}</th><th>{t("Applied")}</th><th>{t("Status")}</th></tr></thead>
              <tbody>{past.map((a) => (
                <tr key={a._id}>
                  <td><div className="row" style={{ gap: 8 }}><Avatar name={a.driverName} photo={a.driverPhoto} size="sm" />{a.driverName}</div></td>
                  <td className="small">{a.vehicle.model} <span className="muted mono">{a.vehicle.plate}</span></td>
                  <td className="small muted">{dateTime(a.createdAt)}</td>
                  <td><Status status={a.status} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Reports & trips
// ---------------------------------------------------------------------------
export function FleetReports() {
  useTitle(t("Vehicle reports"));
  const { user } = useAuth();
  const [reports, setReports] = useState(null);
  useEffect(() => { api(`/reports?owner=${enc(user.email)}`).then(setReports).catch(() => setReports([])); }, [user.email]);
  if (!reports) return <PageLoading />;
  return (
    <>
      <PageHead title={t("Vehicle reports")} sub={t("Condition updates your drivers send after their shifts.")} />
      {reports.length === 0 ? <Empty icon="clipboard" title={t("No reports yet")}>{t("Drivers can send a report from their “My vehicle” page.")}</Empty> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t("When")}</th><th>{t("Vehicle")}</th><th>{t("Driver")}</th><th>{t("Condition")}</th><th>{t("Fuel")}</th><th>{t("Odometer")}</th><th>{t("Notes")}</th></tr></thead>
            <tbody>{reports.map((r) => (
              <tr key={r._id}>
                <td className="small muted" style={{ whiteSpace: "nowrap" }}>{dateTime(r.createdAt)}</td>
                <td className="small">{r.vehicle.model}<div className="tiny muted mono">{r.vehicle.plate}</div></td>
                <td className="small">{r.driverName}</td>
                <td>{conditionBadge(r.condition)}</td>
                <td style={{ minWidth: 110 }}><div className="progress" style={{ height: 6 }}><div style={{ width: `${r.fuel}%` }} /></div><div className="tiny muted" style={{ marginTop: 4 }}>{r.fuel}%</div></td>
                <td className="small">{r.odometer ? `${r.odometer.toLocaleString()} km` : "—"}</td>
                <td className="small text-2" style={{ maxWidth: 260 }}>{r.note || "—"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function FleetTrips() {
  useTitle(t("Trips & earnings"));
  const { user } = useAuth();
  const [rides, setRides] = useState(null);
  useEffect(() => { api(`/rides?owner=${enc(user.email)}`).then(setRides).catch(() => setRides([])); }, [user.email]);
  if (!rides) return <PageLoading />;
  const done = rides.filter((r) => r.status === "completed");
  const byVehicle = {};
  for (const r of done) { const k = r.vehicle?.plate || "—"; byVehicle[k] = byVehicle[k] || { model: r.vehicle?.model, type: r.type, trips: 0, total: 0 }; byVehicle[k].trips += 1; byVehicle[k].total += r.gross ?? r.fare; }
  return (
    <>
      <PageHead title={t("Trips & earnings")} sub={t("Every trip your vehicles have taken.")} />
      <div className="grid three" style={{ marginBottom: 24 }}>
        <Stat label={t("Total fares")} value={taka(done.reduce((s, r) => s + (r.gross ?? r.fare), 0))} icon="wallet" accent />
        <Stat label={t("Completed trips")} value={done.length} icon="route" />
        <Stat label={t("Trips in progress")} value={rides.filter((r) => ["accepted", "ongoing"].includes(r.status)).length} icon="car" />
      </div>
      {Object.keys(byVehicle).length > 0 && (
        <div className="grid four" style={{ marginBottom: 24 }}>
          {Object.entries(byVehicle).map(([plate, v]) => (
            <div key={plate} className="card tight stack sm">
              <div className="row between"><b className="small">{v.model}</b><span className="tiny muted">{typesById[v.type]?.short}</span></div>
              <div className="tiny muted mono">{plate}</div>
              <div className="row between"><span className="bold" style={{ fontSize: 20 }}>{taka(v.total)}</span><span className="tiny muted">{plural(v.trips, "trip")}</span></div>
            </div>
          ))}
        </div>
      )}
      {rides.length === 0 ? <Empty icon="route" title={t("No trips yet")}>{t("Once your drivers start accepting rides, they'll show up here.")}</Empty> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t("When")}</th><th>{t("Trip")}</th><th>{t("Vehicle")}</th><th>{t("Driver")}</th><th>{t("Status")}</th><th>{t("Rating")}</th><th>{t("Fare")}</th></tr></thead>
            <tbody>{rides.map((r) => (
              <tr key={r._id}>
                <td className="small muted" style={{ whiteSpace: "nowrap" }}>{dateTime(r.createdAt)}</td>
                <td style={{ minWidth: 200 }}><RouteMini pickup={r.pickup.name} dropoff={r.dropoff.name} stops={(r.stops || []).map((p) => p.name)} /></td>
                <td className="small">{r.vehicle?.model}<div className="tiny muted mono">{r.vehicle?.plate}</div></td>
                <td className="small">{r.driverName}</td>
                <td><Status status={r.status} /></td>
                <td>{r.rating ? <Stars value={r.rating} size={13} /> : <span className="muted small">—</span>}</td>
                <td><b>{taka(r.gross ?? r.fare)}</b></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}
