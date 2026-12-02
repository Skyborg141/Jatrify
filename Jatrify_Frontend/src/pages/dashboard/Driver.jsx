import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../components/Icons";
import VehicleArt from "../../components/VehicleArt";
import MapView from "../../components/MapView";
import { Avatar, Confirm, Empty, FormError, Modal, PageLoading, RouteMini, Spinner, Stars, Stat, Status, useToast } from "../../components/ui";
import { useAuth } from "../../auth/AuthProvider";
import { api, enc } from "../../lib/api";
import { dateTime, taka, timeAgo, plural } from "../../lib/format";
import { directionsUrl } from "../../lib/geo";
import { carState, routePath, tripPoints } from "../../lib/trip";
import { ChatButton, SafetyButton } from "../../components/TripTools";
import useDriverLocation from "../../hooks/useDriverLocation";
import { typesById } from "../../lib/pricing";
import usePoll from "../../hooks/usePoll";
import useTitle from "../../hooks/useTitle";
import { PageHead } from "./DashboardLayout";


// ---------------------------------------------------------------------------
// Drive: go online, accept requests, run the trip
// ---------------------------------------------------------------------------
const earning = (r) => r.gross ?? r.fare;

function ActiveTrip({ ride, onChange, gps }) {
  const { user } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((t) => t + 1), 3000); return () => clearInterval(id); }, []);

  const step = async (action, msg) => {
    setBusy(action);
    try { const r = await api(`/rides/${ride._id}/${action}`, { method: "PATCH", body: { driverEmail: user.email } }); toast.success(msg); onChange(r.status === "completed" ? null : r, r); }
    catch (err) { toast.error("Couldn't update the trip", err.message); }
    setBusy("");
  };
  // Prefer this phone's own GPS for the car on the map
  const live = gps ? { ...ride, driverLocation: { ...gps, at: new Date().toISOString() } } : ride;
  const st = carState(live);
  const map = useMemo(() => ({ points: tripPoints(ride, st.car), path: routePath(ride) }), [ride, st.car && st.car.lat, st.car && st.car.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  const first = ride.riderName.split(" ")[0];
  const navTo = ride.status === "accepted" ? directionsUrl(ride.pickup) : directionsUrl(ride.dropoff, ride.stops || []);

  return (
    <div className="grid duo">
      <div className="card stack lg">
        <div className="stack sm">
          <Status status={ride.status} label={ride.status === "accepted" ? `Heading to pickup · ${st.eta} min` : `On trip · ${st.eta} min left`} />
          <h2 style={{ fontSize: 24 }}>{ride.status === "accepted" ? `Pick up ${first}` : `Drop off at ${ride.dropoff.name}`}</h2>
        </div>
        <div className="driver-card">
          <Avatar name={ride.riderName} photo={ride.riderPhoto} size="lg" />
          <div className="grow"><div className="bold">{ride.riderName}</div><div className="small muted">Rider</div></div>
          {ride.riderPhone && <a className="icon-btn" href={`tel:${ride.riderPhone}`} aria-label="Call rider"><Icon name="phone" /></a>}
        </div>
        <div className="row tools-row">
          <a className="btn btn-gold grow" href={navTo} target="_blank" rel="noreferrer"><Icon name="navigation" size={18} />Navigate</a>
          <ChatButton ride={ride} me="driver" email={user.email} block />
          <SafetyButton ride={ride} me="driver" email={user.email} block />
        </div>
        <div className="panel stack sm">
          <RouteMini pickup={ride.pickup.name} dropoff={ride.dropoff.name} stops={(ride.stops || []).map((p) => p.name)} />
          <hr className="divider" />
          <div className="row between small"><span className="muted">{ride.km} km · about {ride.minutes} min</span>
            <b>You earn {taka(earning(ride))}</b></div>
        </div>
        {ride.status === "ongoing" && ride.paymentMethod === "cash" && (
          <div className="panel small" style={{ borderColor: "rgba(52,211,153,.35)" }}>
            <b>Collect {taka(ride.fare)} in cash</b> when you arrive, then complete the trip.
            {ride.discount > 0 && <div className="tiny muted" style={{ marginTop: 4 }}>The rider used promo {ride.promoCode}. Jatrify adds the {taka(ride.discount)} discount to your earnings.</div>}
          </div>
        )}
        {ride.status === "accepted" ? (
          <div className="row">
            <button className="btn btn-gold btn-lg grow" disabled={!!busy} onClick={() => step("start", "Trip started")}>{busy === "start" ? <Spinner /> : "Rider is in, start trip"}</button>
            <button className="btn btn-danger btn-lg" disabled={!!busy} onClick={() => setConfirm(true)}>Cancel</button>
          </div>
        ) : (
          <button className="btn btn-success btn-lg" disabled={!!busy} onClick={() => step("complete", ride.paymentMethod === "cash" ? "Trip complete. Cash collected." : "Trip complete. The rider will pay with bKash.")}>
            {busy === "complete" ? <Spinner /> : "Complete trip"}
          </button>
        )}
      </div>
      <div className="card" style={{ padding: 0, overflow: "hidden", minHeight: 380 }}>
        <MapView points={map.points} path={map.path} progress={st.progress} approach={ride.status === "accepted"} padding={70} />
      </div>
      {confirm && (
        <Confirm title="Cancel this trip?" danger confirmLabel="Cancel trip" onClose={() => setConfirm(false)}
          message="The request goes back to other nearby drivers. Cancelling often lowers your reliability."
          onConfirm={async () => {
            try { await api(`/rides/${ride._id}/cancel`, { method: "PATCH", body: { email: user.email } }); toast.info("Trip cancelled", "The request was sent to other drivers."); onChange(null); }
            catch (err) { toast.error("Couldn't cancel", err.message); }
          }} />
      )}
    </div>
  );
}

function Requests({ onAccepted }) {
  const { user } = useAuth();
  const toast = useToast();
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState("");
  usePoll(async () => { try { setList(await api(`/driver/${enc(user.email)}/requests`)); } catch { /* keep old list */ } }, 4000, true, [user.email]);

  const accept = async (r) => {
    setBusy(r._id);
    try { const ride = await api(`/rides/${r._id}/accept`, { method: "PATCH", body: { driverEmail: user.email } }); toast.success("Ride accepted", `Head to ${ride.pickup.name}.`); onAccepted(ride); }
    catch (err) { toast.error("Couldn't accept", err.message); setList((l) => l && l.filter((x) => x._id !== r._id)); }
    setBusy("");
  };

  if (!list) return <div className="skeleton" style={{ height: 120 }} />;
  if (!list.length) {
    return (
      <Empty icon="route" title="Waiting for ride requests">
        New requests for your vehicle type appear here automatically, closest first. Keep this page open.
      </Empty>
    );
  }
  return (
    <div className="stack">
      {list.map((r, i) => (
        <div key={r._id} className={`request ${i === 0 ? "new" : ""}`}>
          <div className="row between">
            <div className="row" style={{ gap: 10 }}>
              <Avatar name={r.riderName} photo={r.riderPhoto} size="sm" />
              <div>
                <div className="bold small">{r.riderName}</div>
                <div className="tiny muted row" style={{ gap: 4 }}>
                  {r.riderRating ? <><Icon name="star" fill="currentColor" size={11} style={{ color: "var(--gold)" }} />{r.riderRating.rating}</> : "New rider"}
                  <span>· {timeAgo(r.requestedAt || r.createdAt)}</span>
                </div>
              </div>
            </div>
            <div className="center">
              <div className="bold" style={{ fontSize: 20 }}>{taka(earning(r))}</div>
              <div className="tiny muted">{r.surge > 1 ? <span className="surge"><Icon name="bolt" size={10} />{r.surge}×</span> : null} {r.paymentMethod === "bkash" ? "bKash" : "Cash"}</div>
            </div>
          </div>
          <RouteMini pickup={r.pickup.name} dropoff={r.dropoff.name} stops={(r.stops || []).map((p) => p.name)} />
          <div className="row between">
            <span className="small muted">{r.pickupKm != null ? <><b className="text-2">{r.pickupKm} km</b> to pickup · </> : null}{r.km} km trip</span>
            <button className="btn btn-gold" disabled={!!busy} onClick={() => accept(r)}>{busy === r._id ? <Spinner /> : "Accept ride"}</button>
          </div>
        </div>
      ))}
    </div>
  );
}

function RateRider({ ride, onDone }) {
  const { user } = useAuth();
  const toast = useToast();
  const [rating, setRating] = useState(5);
  const [busy, setBusy] = useState(false);
  const first = ride.riderName.split(" ")[0];
  const send = async () => {
    setBusy(true);
    try { await api(`/rides/${ride._id}/rate-rider`, { method: "PATCH", body: { driverEmail: user.email, rating } }); toast.success(`Thanks! You rated ${first}.`); onDone(); }
    catch (err) { toast.error("Couldn't save rating", err.message); onDone(); }
    setBusy(false);
  };
  return (
    <div className="card stack fade-in" style={{ borderColor: "rgba(245,197,66,.35)" }}>
      <div className="row between wrap">
        <div><b style={{ fontSize: 18 }}>How was {first}?</b><div className="small muted">{ride.pickup.name} → {ride.dropoff.name} · {taka(earning(ride))}{ride.tip ? ` + ${taka(ride.tip)} tip` : ""}</div></div>
        <Stars value={rating} onChange={setRating} />
      </div>
      <div className="row">
        <button className="btn btn-gold grow" onClick={send} disabled={busy}>{busy ? <Spinner /> : "Rate rider"}</button>
        <button className="btn btn-ghost" onClick={onDone}>Skip</button>
      </div>
    </div>
  );
}

const GPS_TEXT = {
  on: ["green", "Sharing your location with riders"],
  asking: ["amber", "Waiting for your phone's location…"],
  denied: ["red", "Location is blocked. Allow it in your browser so riders can see you coming."],
  unsupported: ["red", "This browser can't share location."],
};

export function Drive() {
  useTitle("Drive");
  const { user, profile } = useAuth();
  const toast = useToast();
  const [state, setState] = useState(null);
  const [error, setError] = useState("");
  const [toggling, setToggling] = useState(false);
  const [stats, setStats] = useState(null);
  const [skipRate, setSkipRate] = useState(null);

  const load = useCallback(async () => {
    try { setState(await api(`/driver/${enc(user.email)}`)); setError(""); } catch (err) { setError(err.message); }
  }, [user.email]);
  usePoll(load, 6000, true, [user.email]);
  useEffect(() => { api(`/stats/driver/${enc(user.email)}`).then(setStats).catch(() => {}); }, [user.email, state?.activeRide?._id, state?.rateRider?._id]);
  const gps = useDriverLocation(user.email, !!state && (state.online || !!state.activeRide));

  if (!state && !error) return <PageLoading />;
  if (!state) return <FormError error={error} />;

  const toggle = async () => {
    setToggling(true);
    try { const r = await api(`/driver/${enc(user.email)}/online`, { method: "PATCH", body: { online: !state.online } }); setState((s) => ({ ...s, online: r.online })); toast.info(r.online ? "You're online" : "You're offline", r.online ? "Ride requests will appear below." : "You won't receive new requests."); }
    catch (err) { toast.error("Couldn't change status", err.message); }
    setToggling(false);
  };
  const toRate = state.rateRider && state.rateRider._id !== skipRate ? state.rateRider : null;
  const [gTone, gText] = GPS_TEXT[gps.status] || [];

  return (
    <>
      <PageHead title={`Hi, ${profile.name.split(" ")[0]}`} sub={state.vehicle ? `${state.vehicle.model} · ${state.vehicle.plate}` : "Let's get you on the road."} />
      {!state.vehicle ? (
        <Empty icon="car" title="You need a vehicle to start driving" action={<Link to="/dashboard/vehicle" className="btn btn-gold">Find a vehicle to drive</Link>}>
          Apply to drive an approved vehicle from a fleet owner. Once they accept, you can go online here.
        </Empty>
      ) : (
        <div className="stack lg">
          <div className="grid four">
            <Stat label="Today" value={taka(stats?.todayEarnings || 0)} icon="wallet" accent hint={plural(stats?.todayTrips || 0, "trip")} />
            <Stat label="All-time earnings" value={taka(stats?.earnings || 0)} icon="chart" hint={stats?.tips ? `incl. ${taka(stats.tips)} tips` : undefined} />
            <Stat label="Trips" value={stats?.trips ?? "—"} icon="route" />
            <Stat label="Rating" value={stats?.rating ? `${stats.rating} ★` : "New"} icon="star" hint={stats?.ratingCount ? plural(stats.ratingCount, "rating") : undefined} />
          </div>
          {toRate && !state.activeRide && <RateRider ride={toRate} onDone={() => { setSkipRate(toRate._id); load(); }} />}
          {state.activeRide ? (
            <ActiveTrip ride={state.activeRide} gps={gps.position} onChange={(r, done) => { setState((s) => ({ ...s, activeRide: r })); if (done && done.status === "completed") load(); }} />
          ) : (
            <>
              <div className={`online-card ${state.online ? "on" : ""}`}>
                <button className={`switch ${state.online ? "on" : ""}`} onClick={toggle} disabled={toggling} aria-pressed={state.online} aria-label="Online status" />
                <div className="grow">
                  <div className="bold" style={{ fontSize: 18 }}>{state.online ? "You're online" : "You're offline"}</div>
                  <div className="small muted">{state.online ? `Receiving ${typesById[state.vehicle.type]?.name} requests across Dhaka` : "Go online to start receiving ride requests"}</div>
                  {state.online && gText && <div className="tiny row" style={{ gap: 6, marginTop: 6, color: `var(--${gTone})` }}>{gps.status === "on" ? <span className="live-dot" /> : <Icon name="locate" size={13} />}{gText}</div>}
                </div>
                <div className="hide-sm" style={{ width: 110 }}><VehicleArt type={state.vehicle.type} /></div>
              </div>
              {state.online && <Requests onAccepted={(ride) => setState((s) => ({ ...s, activeRide: ride }))} />}
            </>
          )}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// My vehicle: apply for one, or send condition reports for the assigned one
// ---------------------------------------------------------------------------
function ApplyModal({ vehicle, onClose, onDone }) {
  const { user } = useAuth();
  const [form, setForm] = useState({ licenseNo: "", experienceYears: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <Modal title={`Apply to drive the ${vehicle.model}`} onClose={onClose}>
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError("");
        try { await api("/applications", { method: "POST", body: { driverEmail: user.email, vehicleId: vehicle._id, ...form } }); onDone(); onClose(); }
        catch (err) { setError(err.message); }
        setBusy(false);
      }}>
        <div className="panel row"><span className="plate">{vehicle.plate}</span><span className="small muted">Owned by {vehicle.ownerName}</span></div>
        <div className="field"><label className="label" htmlFor="lic">Driving licence number</label>
          <input id="lic" className="input mono" value={form.licenseNo} onChange={set("licenseNo")} placeholder="e.g. DK0123456L00001" required /></div>
        <div className="field"><label className="label" htmlFor="exp">Years of driving experience</label>
          <input id="exp" className="input" type="number" min="0" max="50" value={form.experienceYears} onChange={set("experienceYears")} required /></div>
        <div className="field"><label className="label" htmlFor="note">Message to the owner <span className="muted">(optional)</span></label>
          <textarea id="note" className="textarea" value={form.note} onChange={set("note")} placeholder="Areas you know well, availability…" /></div>
        <FormError error={error} />
        <button className="btn btn-gold btn-lg" disabled={busy}>{busy ? <Spinner /> : "Send application"}</button>
      </form>
    </Modal>
  );
}

function ReportForm({ onSent }) {
  const { user } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({ condition: "good", fuel: 70, odometer: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form className="card stack" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError("");
      try { await api("/reports", { method: "POST", body: { driverEmail: user.email, ...form } }); toast.success("Report sent to the owner"); setForm({ condition: "good", fuel: 70, odometer: "", note: "" }); onSent(); }
      catch (err) { setError(err.message); }
      setBusy(false);
    }}>
      <b className="card-title">Send a vehicle report</b>
      <p className="small muted" style={{ marginTop: -6 }}>Keep the owner updated after your shift.</p>
      <div className="chips">
        {[["good", "All good"], ["service", "Needs service"], ["damaged", "Damaged"]].map(([k, l]) => (
          <button type="button" key={k} className={`chip ${form.condition === k ? "active" : ""}`} onClick={() => setForm((f) => ({ ...f, condition: k }))}>{l}</button>
        ))}
      </div>
      <div className="field"><label className="label" htmlFor="fuel">Fuel / gas level: {form.fuel}%</label>
        <input id="fuel" type="range" min="0" max="100" step="5" value={form.fuel} onChange={(e) => setForm((f) => ({ ...f, fuel: Number(e.target.value) }))} style={{ accentColor: "#f5c542" }} /></div>
      <div className="field"><label className="label" htmlFor="odo">Odometer (km)</label>
        <input id="odo" className="input" type="number" min="0" value={form.odometer} onChange={(e) => setForm((f) => ({ ...f, odometer: e.target.value }))} /></div>
      <div className="field"><label className="label" htmlFor="rnote">Notes</label>
        <textarea id="rnote" className="textarea" value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="Tyres, AC, lights, anything the owner should know" /></div>
      <FormError error={error} />
      <button className="btn btn-gold" disabled={busy}>{busy ? <Spinner /> : "Send report"}</button>
    </form>
  );
}

export const conditionBadge = (c) => <Status status={c === "good" ? "approved" : c === "service" ? "pending" : "rejected"} label={c === "good" ? "All good" : c === "service" ? "Needs service" : "Damaged"} />;

export function DriverVehicle() {
  useTitle("My vehicle");
  const { user } = useAuth();
  const toast = useToast();
  const [state, setState] = useState(null);
  const [available, setAvailable] = useState([]);
  const [apps, setApps] = useState([]);
  const [reports, setReports] = useState([]);
  const [applyTo, setApplyTo] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [s, av, ap, rep] = await Promise.all([
        api(`/driver/${enc(user.email)}`), api("/vehicles?available=1"),
        api(`/applications?driver=${enc(user.email)}`), api(`/reports?driver=${enc(user.email)}`),
      ]);
      setState(s); setAvailable(av); setApps(ap); setReports(rep);
    } catch (err) { setError(err.message); }
  }, [user.email]);
  useEffect(() => { load(); }, [load]);

  if (!state && !error) return <PageLoading />;
  if (!state) return <FormError error={error} />;
  const pendingFor = new Set(apps.filter((a) => a.status === "pending").map((a) => a.vehicleId));

  if (state.vehicle) {
    const v = state.vehicle;
    return (
      <>
        <PageHead title="My vehicle" sub="You're the assigned driver for this vehicle." />
        <div className="grid two" style={{ alignItems: "start" }}>
          <div className="stack lg">
            <div className="vehicle-card">
              <div className="art"><VehicleArt type={v.type} /></div>
              <div className="row between"><div><div className="bold" style={{ fontSize: 18 }}>{v.model}</div><div className="small muted">{v.color} · {typesById[v.type]?.name} · {v.seats} seats</div></div><span className="plate">{v.plate}</span></div>
              <div className="info-row"><span>Owner</span><span>{v.ownerName}</span></div>
              <div className="info-row"><span>Assigned</span><span>{dateTime(v.assignedAt)}</span></div>
            </div>
            <div className="card stack">
              <b className="card-title">Recent reports</b>
              {reports.length === 0 ? <p className="small muted">No reports sent yet.</p> : reports.slice(0, 6).map((r) => (
                <div key={r._id} className="info-row"><span>{dateTime(r.createdAt)}</span><span className="row" style={{ gap: 8 }}>{conditionBadge(r.condition)}<span className="small">{r.fuel}% fuel</span></span></div>
              ))}
            </div>
          </div>
          <ReportForm onSent={load} />
        </div>
      </>
    );
  }

  return (
    <>
      <PageHead title="Find a vehicle" sub="Apply to drive an approved vehicle. Its owner reviews your application." />
      {apps.length > 0 && (
        <div className="card stack" style={{ marginBottom: 22 }}>
          <b className="card-title">My applications</b>
          {apps.map((a) => (
            <div key={a._id} className="row between wrap" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
              <div><div className="bold">{a.vehicle.model} <span className="muted small">· {typesById[a.vehicle.type]?.short}</span></div><div className="tiny muted">{a.vehicle.plate} · applied {timeAgo(a.createdAt)}{a.note && a.status !== "pending" ? ` · ${a.note}` : ""}</div></div>
              <div className="row">
                <Status status={a.status} />
                {a.status === "pending" && <button className="btn btn-ghost btn-sm" onClick={async () => {
                  try { await api(`/applications/${a._id}?driver=${enc(user.email)}`, { method: "DELETE" }); toast.info("Application withdrawn"); load(); } catch (err) { toast.error("Couldn't withdraw", err.message); }
                }}>Withdraw</button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {available.length === 0 ? (
        <Empty icon="car" title="No vehicles need a driver right now">Check back soon. Fleet owners add new vehicles regularly.</Empty>
      ) : (
        <div className="grid three">
          {available.map((v) => (
            <div key={v._id} className="vehicle-card">
              <div className="art"><VehicleArt type={v.type} /></div>
              <div className="row between"><div><div className="bold">{v.model}</div><div className="tiny muted">{v.color} · {typesById[v.type]?.name}</div></div></div>
              <span className="plate" style={{ alignSelf: "flex-start" }}>{v.plate}</span>
              <div className="small muted">Owner: {v.ownerName}</div>
              {pendingFor.has(String(v._id)) ? <span className="badge amber"><span className="dot" />Application sent</span>
                : <button className="btn btn-gold" onClick={() => setApplyTo(v)}>Apply to drive</button>}
            </div>
          ))}
        </div>
      )}
      {applyTo && <ApplyModal vehicle={applyTo} onClose={() => setApplyTo(null)} onDone={() => { toast.success("Application sent", "The owner will review it soon."); load(); }} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Earnings
// ---------------------------------------------------------------------------
export function Earnings() {
  useTitle("Earnings");
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [rides, setRides] = useState(null);
  useEffect(() => {
    api(`/stats/driver/${enc(user.email)}`).then(setStats).catch(() => {});
    api(`/rides?driver=${enc(user.email)}`).then(setRides).catch(() => setRides([]));
  }, [user.email]);
  if (!rides) return <PageLoading />;
  const done = rides.filter((r) => r.status === "completed");
  return (
    <>
      <PageHead title="Earnings" sub="Fares from the trips you've completed." />
      <div className="grid four" style={{ marginBottom: 24 }}>
        <Stat label="Today" value={taka(stats?.todayEarnings || 0)} icon="wallet" accent hint={plural(stats?.todayTrips || 0, "trip")} />
        <Stat label="All time" value={taka(stats?.earnings || 0)} icon="chart" />
        <Stat label="Completed trips" value={stats?.trips ?? 0} icon="route" />
        <Stat label="Average rating" value={stats?.rating ? `${stats.rating} ★` : "—"} icon="star" />
      </div>
      {done.length === 0 ? <Empty icon="wallet" title="No completed trips yet">Go online from the Drive page to start earning.</Empty> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Completed</th><th>Trip</th><th>Rider</th><th>Payment</th><th>Rating</th><th>Fare</th></tr></thead>
            <tbody>
              {done.map((r) => (
                <tr key={r._id}>
                  <td className="small muted" style={{ whiteSpace: "nowrap" }}>{dateTime(r.completedAt)}</td>
                  <td style={{ minWidth: 220 }}><RouteMini pickup={r.pickup.name} dropoff={r.dropoff.name} /></td>
                  <td className="small">{r.riderName}</td>
                  <td>{r.paid ? <Status status="paid" label={r.paymentMethod === "bkash" ? "bKash" : "Cash"} /> : <Status status="unpaid" />}</td>
                  <td>{r.rating ? <Stars value={r.rating} size={13} /> : <span className="muted small">—</span>}</td>
                  <td><b>{taka(earning(r) + (r.tip || 0))}</b>{r.tip ? <div className="tiny muted">incl. {taka(r.tip)} tip</div> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
