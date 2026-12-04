import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../components/Icons";
import VehicleArt from "../../components/VehicleArt";
import MapView from "../../components/MapView";
import { Avatar, Confirm, Empty, FormError, Modal, PageLoading, RouteMini, Spinner, Stars, Stat, Status, useToast } from "../../components/ui";
import { useAuth } from "../../auth/AuthProvider";
import { api, enc } from "../../lib/api";
import { dateTime, minutesSince, taka, timeAgo, plural } from "../../lib/format";
import { num, t } from "../../lib/i18n";
import { directionsUrl } from "../../lib/geo";
import { carState, routePath, tripPoints } from "../../lib/trip";
import { ChatButton, SafetyButton } from "../../components/TripTools";
import useDriverLocation from "../../hooks/useDriverLocation";
import { compressImage } from "../../lib/image";
import { typesById } from "../../lib/pricing";
import usePoll from "../../hooks/usePoll";
import useTitle from "../../hooks/useTitle";
import { PageHead } from "./DashboardLayout";


// ---------------------------------------------------------------------------
// Drive: go online, accept requests, run the trip
// ---------------------------------------------------------------------------
// Free waiting time at the pickup point (same rule as the server: 5 min, then ৳3/min up to ৳60)
function DriverWait({ arrivedAt }) {
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(id); }, []);
  const secs = (Date.now() - new Date(arrivedAt).getTime()) / 1000;
  const left = 300 - secs;
  const fee = Math.max(0, Math.min(60, (Math.floor(secs / 60) - 5) * 3));
  const mm = (x) => `${num(Math.floor(x / 60))}:${num(String(Math.floor(x % 60)).padStart(2, "0"))}`;
  return (
    <div className={`wait-timer ${left <= 0 ? "late" : ""}`}>
      <Icon name="timer" size={22} />
      {left > 0 ? <div><b>{mm(left)}</b> <span className="small">{t("free waiting left")}</span></div>
        : <div><b>{t("Waiting fee {fee}", { fee: taka(fee) })}</b><div className="tiny">{t("Added to the fare when you start the trip.")}</div></div>}
    </div>
  );
}
const earning = (r) => (r.gross ?? r.fare) + (r.waitFee || 0);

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
    catch (err) { toast.error(t("Couldn't update the trip"), err.message); }
    setBusy("");
  };
  // Prefer this phone's own GPS for the car on the map
  const live = gps ? { ...ride, driverLocation: { ...gps, at: new Date().toISOString() } } : ride;
  const st = carState(live);
  const map = useMemo(() => ({ points: tripPoints(ride, st.car), path: routePath(ride) }), [ride, st.car && st.car.lat, st.car && st.car.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  const first = ride.riderName.split(" ")[0];
  const navTo = ride.status === "accepted" ? directionsUrl(ride.pickup) : directionsUrl(ride.dropoff, ride.stops || []);
  const label = ride.status === "accepted" ? (ride.arrivedAt ? t("Waiting for {name}", { name: first }) : t("Heading to pickup · {n} min", { n: st.eta })) : t("On trip · {n} min left", { n: st.eta });

  return (
    <div className="grid duo">
      <div className="card stack lg">
        <div className="stack sm">
          <Status status={ride.status} label={label} />
          <h2 style={{ fontSize: 24 }}>{ride.status === "accepted" ? t("Pick up {name}", { name: first }) : t("Drop off at {place}", { place: ride.dropoff.name })}</h2>
        </div>
        <div className="driver-card">
          <Avatar name={ride.riderName} photo={ride.riderPhoto} size="lg" />
          <div className="grow"><div className="bold">{ride.riderName}</div><div className="small muted">{t("Rider")}</div></div>
          {ride.riderPhone && <a className="icon-btn" href={`tel:${ride.riderPhone}`} aria-label={t("Call rider")}><Icon name="phone" /></a>}
        </div>
        <div className="row tools-row">
          <a className="btn btn-gold grow" href={navTo} target="_blank" rel="noreferrer"><Icon name="navigation" size={18} />{t("Navigate")}</a>
          <ChatButton ride={ride} me="driver" email={user.email} block />
          <SafetyButton ride={ride} me="driver" email={user.email} block />
        </div>
        <div className="panel stack sm">
          <RouteMini pickup={ride.pickup.name} dropoff={ride.dropoff.name} stops={(ride.stops || []).map((p) => p.name)} />
          <hr className="divider" />
          <div className="row between small"><span className="muted">{ride.km} km · about {ride.minutes} min</span>
            <b>{t("You earn {amount}", { amount: taka(earning(ride)) })}</b></div>
        </div>
        {ride.status === "ongoing" && ride.paymentMethod === "cash" && (
          <div className="panel small" style={{ borderColor: "rgba(52,211,153,.35)" }}>
            <b>Collect {taka(ride.fare)} in cash</b> when you arrive, then complete the trip.
            {ride.discount > 0 && <div className="tiny muted" style={{ marginTop: 4 }}>{t("The rider used promo {code}. Jatrify adds the {amount} discount to your earnings.", { code: ride.promoCode, amount: taka(ride.discount) })}</div>}
          </div>
        )}
        {ride.status === "accepted" && !ride.arrivedAt ? (
          <div className="row">
            <button className="btn btn-gold btn-lg grow" disabled={!!busy} onClick={() => step("arrived", t("The rider has been told you're here."))}>{busy === "arrived" ? <Spinner /> : <><Icon name="flag" size={18} />{t("I've arrived")}</>}</button>
            <button className="btn btn-danger btn-lg" disabled={!!busy} onClick={() => setConfirm(true)}>{t("Cancel")}</button>
          </div>
        ) : ride.status === "accepted" ? (
          <div className="stack sm">
            <DriverWait arrivedAt={ride.arrivedAt} />
            <button className="btn btn-gold btn-lg" disabled={!!busy} onClick={() => step("start", t("Trip started"))}>{busy === "start" ? <Spinner /> : t("Rider is in, start trip")}</button>
            {minutesSince(ride.arrivedAt) >= 5 ? (
              <button className="btn btn-outline" disabled={!!busy} onClick={async () => {
                setBusy("noshow");
                try { await api(`/rides/${ride._id}/no-show`, { method: "PATCH", body: { driverEmail: user.email } }); toast.info(t("Marked as no-show"), t("You'll get the ৳50 no-show fee.")); onChange(null); }
                catch (err) { toast.error(t("Couldn't update"), err.message); }
                setBusy("");
              }}>{t("Rider didn't show up")}</button>
            ) : <span className="tiny muted center">{t("If the rider doesn't come, you can cancel with a no-show fee after 5 minutes.")}</span>}
          </div>
        ) : (
          <button className="btn btn-success btn-lg" disabled={!!busy} onClick={() => step("complete", ride.paymentMethod === "cash" ? "Trip complete. Cash collected." : "Trip complete. The rider will pay with bKash.")}>
            {busy === "complete" ? <Spinner /> : "Complete trip"}
          </button>
        )}
      </div>
      <div className="card" style={{ padding: 0, overflow: "hidden", minHeight: 380 }}>
        <MapView points={map.points} path={map.path} progress={st.progress} approach={ride.status === "accepted" && !ride.arrivedAt} padding={70} interactive />
      </div>
      {confirm && (
        <Confirm title={t("Cancel this trip?")} danger confirmLabel={t("Cancel trip")} onClose={() => setConfirm(false)}
          message={t("The request goes back to other nearby drivers. Cancelling often lowers your reliability.")}
          onConfirm={async () => {
            try { await api(`/rides/${ride._id}/cancel`, { method: "PATCH", body: { email: user.email } }); toast.info(t("Trip cancelled"), t("The request was sent to other drivers.")); onChange(null); }
            catch (err) { toast.error(t("Couldn't cancel"), err.message); }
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
    try { const ride = await api(`/rides/${r._id}/accept`, { method: "PATCH", body: { driverEmail: user.email } }); toast.success(t("Ride accepted"), `Head to ${ride.pickup.name}.`); onAccepted(ride); }
    catch (err) { toast.error(t("Couldn't accept"), err.message); setList((l) => l && l.filter((x) => x._id !== r._id)); }
    setBusy("");
  };

  if (!list) return <div className="skeleton" style={{ height: 120 }} />;
  if (!list.length) {
    return (
      <Empty icon="route" title={t("Waiting for ride requests")}>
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
            <span className="small muted">{r.pickupKm != null ? <><b className="text-2">{num(r.pickupKm)} {t("km")}</b> {t("to pickup")} · </> : null}{t("{n} km trip", { n: r.km })}</span>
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
    catch (err) { toast.error(t("Couldn't save rating"), err.message); onDone(); }
    setBusy(false);
  };
  return (
    <div className="card stack fade-in" style={{ borderColor: "rgba(245,197,66,.35)" }}>
      <div className="row between wrap">
        <div><b style={{ fontSize: 18 }}>{t("How was {name}?", { name: first })}</b><div className="small muted">{ride.pickup.name} → {ride.dropoff.name} · {taka(earning(ride))}{ride.tip ? ` + ${taka(ride.tip)} ${t("tip")}` : ""}</div></div>
        <Stars value={rating} onChange={setRating} />
      </div>
      <div className="row">
        <button className="btn btn-gold grow" onClick={send} disabled={busy}>{busy ? <Spinner /> : "Rate rider"}</button>
        <button className="btn btn-ghost" onClick={onDone}>{t("Skip")}</button>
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
  useTitle(t("Drive"));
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
    catch (err) { toast.error(t("Couldn't change status"), err.message); }
    setToggling(false);
  };
  const toRate = state.rateRider && state.rateRider._id !== skipRate ? state.rateRider : null;
  const [gTone, gText] = GPS_TEXT[gps.status] || [];

  return (
    <>
      <PageHead title={`Hi, ${profile.name.split(" ")[0]}`} sub={state.vehicle ? `${state.vehicle.model} · ${state.vehicle.plate}` : "Let's get you on the road."} />
      {!state.vehicle ? (
        <Empty icon="car" title={t("You need a vehicle to start driving")} action={<Link to="/dashboard/vehicle" className="btn btn-gold">{t("Find a vehicle to drive")}</Link>}>
          Apply to drive an approved vehicle from a fleet owner. Once they accept, you can go online here.
        </Empty>
      ) : (
        <div className="stack lg">
          <div className="grid four">
            <Stat label={t("Today")} value={taka(stats?.todayEarnings || 0)} icon="wallet" accent hint={plural(stats?.todayTrips || 0, "trip")} />
            <Stat label={t("All-time earnings")} value={taka(stats?.earnings || 0)} icon="chart" hint={stats?.tips ? `incl. ${taka(stats.tips)} tips` : undefined} />
            <Stat label={t("Trips")} value={stats?.trips ?? "—"} icon="route" />
            <Stat label={t("Rating")} value={stats?.rating ? `${stats.rating} ★` : "New"} icon="star" hint={stats?.ratingCount ? plural(stats.ratingCount, "rating") : undefined} />
          </div>
          {toRate && !state.activeRide && <RateRider ride={toRate} onDone={() => { setSkipRate(toRate._id); load(); }} />}
          {state.activeRide ? (
            <ActiveTrip ride={state.activeRide} gps={gps.position} onChange={(r, done) => { setState((s) => ({ ...s, activeRide: r })); if (done && done.status === "completed") load(); }} />
          ) : (
            <>
              <div className={`online-card ${state.online ? "on" : ""}`}>
                <button className={`switch ${state.online ? "on" : ""}`} onClick={toggle} disabled={toggling} aria-pressed={state.online} aria-label={t("Online status")} />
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
    <Modal title={t("Apply to drive the {model}", { model: vehicle.model })} onClose={onClose}>
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError("");
        try { await api("/applications", { method: "POST", body: { driverEmail: user.email, vehicleId: vehicle._id, ...form } }); onDone(); onClose(); }
        catch (err) { setError(err.message); }
        setBusy(false);
      }}>
        <div className="panel row"><span className="plate">{vehicle.plate}</span><span className="small muted">{t("Owned by {name}", { name: vehicle.ownerName })}</span></div>
        <div className="field"><label className="label" htmlFor="lic">{t("Driving licence number")}</label>
          <input id="lic" className="input mono" value={form.licenseNo} onChange={set("licenseNo")} placeholder={t("e.g. DK0123456L00001")} required /></div>
        <div className="field"><label className="label" htmlFor="exp">{t("Years of driving experience")}</label>
          <input id="exp" className="input" type="number" min="0" max="50" value={form.experienceYears} onChange={set("experienceYears")} required /></div>
        <div className="field"><label className="label" htmlFor="note">{t("Message to the owner")} <span className="muted">{t("(optional)")}</span></label>
          <textarea id="note" className="textarea" value={form.note} onChange={set("note")} placeholder={t("Areas you know well, availability…")} /></div>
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
      try { await api("/reports", { method: "POST", body: { driverEmail: user.email, ...form } }); toast.success(t("Report sent to the owner")); setForm({ condition: "good", fuel: 70, odometer: "", note: "" }); onSent(); }
      catch (err) { setError(err.message); }
      setBusy(false);
    }}>
      <b className="card-title">{t("Send a vehicle report")}</b>
      <p className="small muted" style={{ marginTop: -6 }}>{t("Keep the owner updated after your shift.")}</p>
      <div className="chips">
        {[["good", "All good"], ["service", "Needs service"], ["damaged", "Damaged"]].map(([k, l]) => (
          <button type="button" key={k} className={`chip ${form.condition === k ? "active" : ""}`} onClick={() => setForm((f) => ({ ...f, condition: k }))}>{l}</button>
        ))}
      </div>
      <div className="field"><label className="label" htmlFor="fuel">Fuel / gas level: {form.fuel}%</label>
        <input id="fuel" type="range" min="0" max="100" step="5" value={form.fuel} onChange={(e) => setForm((f) => ({ ...f, fuel: Number(e.target.value) }))} style={{ accentColor: "#f5c542" }} /></div>
      <div className="field"><label className="label" htmlFor="odo">{t("Odometer (km)")}</label>
        <input id="odo" className="input" type="number" min="0" value={form.odometer} onChange={(e) => setForm((f) => ({ ...f, odometer: e.target.value }))} /></div>
      <div className="field"><label className="label" htmlFor="rnote">{t("Notes")}</label>
        <textarea id="rnote" className="textarea" value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder={t("Tyres, AC, lights, anything the owner should know")} /></div>
      <FormError error={error} />
      <button className="btn btn-gold" disabled={busy}>{busy ? <Spinner /> : "Send report"}</button>
    </form>
  );
}

export const conditionBadge = (c) => <Status status={c === "good" ? "approved" : c === "service" ? "pending" : "rejected"} label={c === "good" ? "All good" : c === "service" ? "Needs service" : "Damaged"} />;

// A photo of a document, loaded only when someone asks to see it
export function DocPhoto({ id, label = "View photo" }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const show = async () => {
    setOpen(true);
    if (!data) { try { setData((await api(`/documents/${id}`)).data); } catch (err) { setError(err.message); } }
  };
  return (
    <>
      <button type="button" className="link-btn" onClick={show}><Icon name="eye" size={15} />{t(label)}</button>
      {open && (
        <Modal title={t(label)} onClose={() => setOpen(false)} width={640}>
          {error ? <FormError error={error} /> : data ? <img src={data} alt="" style={{ width: "100%", borderRadius: 12 }} /> : <div className="center" style={{ padding: 40 }}><Spinner /></div>}
        </Modal>
      )}
    </>
  );
}

// Upload button that shrinks the photo and sends it to /documents
export function DocUpload({ kind, onDone, label, className = "btn btn-outline" }) {
  const toast = useToast();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const pickFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const data = await compressImage(file);
      const doc = await api("/documents", { method: "POST", body: { email: user.email, kind, data } });
      toast.success(t("Photo uploaded"));
      onDone(doc);
    } catch (err) { toast.error(t("Upload failed"), err.message); }
    setBusy(false);
  };
  return (
    <label className={className} style={{ cursor: "pointer" }}>
      <input type="file" accept="image/*" capture="environment" onChange={pickFile} hidden />
      {busy ? <Spinner /> : <><Icon name="upload" size={16} />{label}</>}
    </label>
  );
}

function LicenceCard({ docId, onUploaded }) {
  return (
    <div className="card row wrap" style={{ marginBottom: 22, gap: 14, borderColor: docId ? "var(--line)" : "rgba(251,191,36,.4)" }}>
      <Icon name="card" size={24} style={{ color: docId ? "var(--green)" : "var(--amber)" }} />
      <div className="grow">
        <b>{t("Your driving licence")}</b>
        <div className="small muted">{docId ? t("Uploaded. Owners you apply to can see it.") : t("Upload a clear photo of your licence before applying. Owners check it before approving you.")}</div>
      </div>
      {docId && <DocPhoto id={docId} label={t("View licence")} />}
      <DocUpload kind="licence" label={docId ? t("Replace photo") : t("Upload licence photo")} className={docId ? "btn btn-ghost btn-sm" : "btn btn-gold"} onDone={onUploaded} />
    </div>
  );
}

export function DriverVehicle() {
  useTitle(t("My vehicle"));
  const { user, profile, refreshProfile } = useAuth();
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
        <PageHead title={t("My vehicle")} sub={t("You're the assigned driver for this vehicle.")} />
        <div className="grid two" style={{ alignItems: "start" }}>
          <div className="stack lg">
            <div className="vehicle-card">
              <div className="art"><VehicleArt type={v.type} /></div>
              <div className="row between"><div><div className="bold" style={{ fontSize: 18 }}>{v.model}</div><div className="small muted">{v.color} · {typesById[v.type]?.name} · {v.seats} seats</div></div><span className="plate">{v.plate}</span></div>
              <div className="info-row"><span>{t("Owner")}</span><span>{v.ownerName}</span></div>
              <div className="info-row"><span>{t("Assigned")}</span><span>{dateTime(v.assignedAt)}</span></div>
            </div>
            <div className="card stack">
              <b className="card-title">{t("Recent reports")}</b>
              {reports.length === 0 ? <p className="small muted">{t("No reports sent yet.")}</p> : reports.slice(0, 6).map((r) => (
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
      <PageHead title={t("Find a vehicle")} sub={t("Apply to drive an approved vehicle. Its owner reviews your application.")} />
      <LicenceCard docId={profile?.licenceDocId} onUploaded={() => refreshProfile()} />
      {apps.length > 0 && (
        <div className="card stack" style={{ marginBottom: 22 }}>
          <b className="card-title">{t("My applications")}</b>
          {apps.map((a) => (
            <div key={a._id} className="row between wrap" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
              <div><div className="bold">{a.vehicle.model} <span className="muted small">· {typesById[a.vehicle.type]?.short}</span></div><div className="tiny muted">{a.vehicle.plate} · applied {timeAgo(a.createdAt)}{a.note && a.status !== "pending" ? ` · ${a.note}` : ""}</div></div>
              <div className="row">
                <Status status={a.status} />
                {a.status === "pending" && <button className="btn btn-ghost btn-sm" onClick={async () => {
                  try { await api(`/applications/${a._id}?driver=${enc(user.email)}`, { method: "DELETE" }); toast.info(t("Application withdrawn")); load(); } catch (err) { toast.error(t("Couldn't withdraw"), err.message); }
                }}>{t("Withdraw")}</button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {available.length === 0 ? (
        <Empty icon="car" title={t("No vehicles need a driver right now")}>{t("Check back soon. Fleet owners add new vehicles regularly.")}</Empty>
      ) : (
        <div className="grid three">
          {available.map((v) => (
            <div key={v._id} className="vehicle-card">
              <div className="art"><VehicleArt type={v.type} /></div>
              <div className="row between"><div><div className="bold">{v.model}</div><div className="tiny muted">{v.color} · {typesById[v.type]?.name}</div></div></div>
              <span className="plate" style={{ alignSelf: "flex-start" }}>{v.plate}</span>
              <div className="small muted">Owner: {v.ownerName}</div>
              {pendingFor.has(String(v._id)) ? <span className="badge amber"><span className="dot" />{t("Application sent")}</span>
                : <button className="btn btn-gold" disabled={!profile?.licenceDocId} title={profile?.licenceDocId ? "" : t("Upload your licence photo first")} onClick={() => setApplyTo(v)}>{t("Apply to drive")}</button>}
            </div>
          ))}
        </div>
      )}
      {applyTo && <ApplyModal vehicle={applyTo} onClose={() => setApplyTo(null)} onDone={() => { toast.success(t("Application sent"), t("The owner will review it soon.")); load(); }} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Earnings
// ---------------------------------------------------------------------------
function Payouts() {
  const { user } = useAuth();
  const [list, setList] = useState(null);
  useEffect(() => { api(`/payouts?driver=${enc(user.email)}`).then(setList).catch(() => setList([])); }, [user.email]);
  if (!list || list.length === 0) return null;
  return (
    <div className="stack sm" style={{ marginTop: 12 }}>
      <b className="small">{t("Payout history")}</b>
      {list.map((p) => <div key={p._id || p.createdAt} className="info-row"><span>{dateTime(p.createdAt)}{p.note ? ` · ${p.note}` : ""}</span><b>{taka(p.amount)}</b></div>)}
    </div>
  );
}

export function Earnings() {
  useTitle(t("Earnings"));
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
      <PageHead title={t("Earnings")} sub={t("Fares, waiting time, fees and tips from your trips.")} />
      <div className="grid four" style={{ marginBottom: 16 }}>
        <Stat label={t("Today")} value={taka(stats?.todayEarnings || 0)} icon="wallet" accent hint={plural(stats?.todayTrips || 0, "trip")} />
        <Stat label={t("All time")} value={taka(stats?.earnings || 0)} icon="chart" hint={stats?.tips ? t("incl. {tips} tips", { tips: taka(stats.tips) }) : undefined} />
        <Stat label={t("Completed trips")} value={num(stats?.trips ?? 0)} icon="route" />
        <Stat label={t("Average rating")} value={stats?.rating ? `${num(stats.rating)} ★` : "—"} icon="star" />
      </div>
      {stats && stats.net != null && (
        <div className="card" style={{ marginBottom: 24 }}>
          <b>{t("Your payout")}</b>
          <div className="grid four" style={{ marginTop: 12, gap: 10 }}>
            <div><div className="tiny muted">{t("Fares and fees")}</div><b>{taka(stats.earnings - stats.tips)}</b></div>
            <div><div className="tiny muted">{t("Jatrify commission ({pct}%)", { pct: stats.commissionPct })}</div><b style={{ color: "var(--red)" }}>−{taka(stats.commission)}</b></div>
            <div><div className="tiny muted">{t("Already paid to you")}</div><b>{taka(stats.paidOut)}</b></div>
            <div><div className="tiny muted">{t("Still to be paid")}</div><b style={{ color: "var(--gold)", fontSize: 20 }}>{taka(stats.balance)}</b></div>
          </div>
          <p className="tiny muted" style={{ marginTop: 10 }}>{t("Tips are never commissioned. Cash you collected from riders counts as already in your hands; Jatrify settles the rest in payouts.")}</p>
          <Payouts />
        </div>
      )}
      {done.length === 0 ? <Empty icon="wallet" title={t("No completed trips yet")}>{t("Go online from the Drive page to start earning.")}</Empty> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t("Completed")}</th><th>{t("Trip")}</th><th>{t("Rider")}</th><th>{t("Payment")}</th><th>{t("Rating")}</th><th>{t("Fare")}</th></tr></thead>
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
