import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../components/Icons";
import VehicleArt from "../../components/VehicleArt";
import MapView from "../../components/MapView";
import { Avatar, Confirm, Empty, FormError, Modal, PageLoading, RouteMini, Spinner, Stars, Stat, Status, useToast } from "../../components/ui";
import { useAuth } from "../../auth/AuthProvider";
import { api, enc } from "../../lib/api";
import { dateTime, locale, minutesSince, taka, timeAgo, plural } from "../../lib/format";
import { num, t } from "../../lib/i18n";
import { directionsUrl } from "../../lib/geo";
import { carState, routePath, tripPoints } from "../../lib/trip";
import { ChatButton, SafetyButton } from "../../components/TripTools";
import { CallButton } from "../../components/Call";
import { Badges, CancelDialog, ModeBadge, PrefChips, TripExtras, destLabel } from "../../components/TripBits";
import PlaceInput from "../../components/PlaceInput";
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
const earning = (r) => (r.gross ?? r.fare) + (r.waitFee || 0) + (r.overtimeFee || 0);
const payLabel = (r) => (r.group ? (r.group.type === "family" ? t("Family account") : t("Business: {name}", { name: r.group.name })) : r.paymentMethod === "bkash" ? "bKash" : t("Cash"));
const hm = (mins) => { const m = Math.floor(mins); return m >= 60 ? t("{h} h {m} min", { h: Math.floor(m / 60), m: m % 60 }) : t("{m} min", { m }); };

// Time used on an hourly rental
function RentalClock({ ride }) {
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 15000); return () => clearInterval(id); }, []);
  const used = minutesSince(ride.startedAt);
  const over = used - ride.hours * 60;
  return (
    <div className={`wait-timer ${over > 0 ? "late" : ""}`}>
      <Icon name="hourglass" size={22} />
      <div><b>{t("{used} of {n} hours", { used: hm(used), n: ride.hours })}</b>
        <div className="tiny">{over > 0 ? t("Extra time: {m} min, charged at {rate} a minute.", { m: Math.ceil(over), rate: taka(Math.round((ride.perHour / 60) * 1.25)) }) : t("{m} left", { m: hm(ride.hours * 60 - used) })}</div></div>
    </div>
  );
}

// The rider tells the driver their 4-digit PIN before the trip starts
function PinModal({ ride, onClose, onStarted }) {
  const { user } = useAuth();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const who = ride.passenger ? ride.passenger.name.split(" ")[0] : ride.riderName.split(" ")[0];
  const go = async (e) => {
    e.preventDefault(); setBusy(true); setError("");
    try { onStarted(await api(`/rides/${ride._id}/start`, { method: "PATCH", body: { driverEmail: user.email, pin } })); }
    catch (err) { setError(err.message); setPin(""); }
    setBusy(false);
  };
  return (
    <Modal title={t("Enter the trip PIN")} onClose={onClose} width={380}>
      <form className="stack" onSubmit={go}>
        <p className="small text-2">{ride.mode === "parcel" ? t("Ask the sender for the 4-digit PIN in their Jatrify app. It confirms you're collecting the right parcel.") : t("Ask {name} for the 4-digit PIN in their Jatrify app. It confirms they're in the right car.", { name: who })}</p>
        <input className="input pin-input mono" inputMode="numeric" autoComplete="off" maxLength={4} value={pin} autoFocus aria-label={t("Trip PIN")}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="• • • •" />
        <FormError error={error} />
        <button className="btn btn-gold btn-lg" disabled={busy || pin.length !== 4}>{busy ? <Spinner /> : ride.mode === "parcel" ? t("Start delivery") : ride.mode === "rental" ? t("Start rental") : t("Start trip")}</button>
      </form>
    </Modal>
  );
}

function ActiveTrip({ ride, onChange, gps }) {
  const { user } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [askPin, setAskPin] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 3000); return () => clearInterval(id); }, []);

  const step = async (action, msg) => {
    setBusy(action);
    try { const r = await api(`/rides/${ride._id}/${action}`, { method: "PATCH", body: { driverEmail: user.email } }); toast.success(msg); onChange(r.status === "completed" ? null : r, r); }
    catch (err) { toast.error(t("Couldn't update the trip"), err.message); }
    setBusy("");
  };
  // Prefer this phone's own GPS for the car on the map
  const live = gps ? { ...ride, driverLocation: { ...gps, at: new Date().toISOString() } } : ride;
  const st = carState(live);
  const map = useMemo(() => ({ points: tripPoints(ride.mode === "rental" ? { pickup: ride.pickup } : ride, st.car), path: ride.mode === "rental" ? null : routePath(ride) }), [ride, st.car && st.car.lat, st.car && st.car.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  const first = (ride.passenger ? ride.passenger.name : ride.riderName).split(" ")[0];
  const phone = ride.passenger ? ride.passenger.phone : ride.riderPhone;
  const parcel = ride.mode === "parcel";
  const rental = ride.mode === "rental";
  const navTo = ride.status === "accepted" ? directionsUrl(ride.pickup) : directionsUrl(ride.dropoff, ride.stops || []);
  const label = ride.status === "accepted" ? (ride.arrivedAt ? t("Waiting for {name}", { name: first }) : t("Heading to pickup · {n} min", { n: st.eta }))
    : rental ? t("Rental in progress") : t("On trip · {n} min left", { n: st.eta });
  const title = ride.status === "accepted" ? (parcel ? t("Collect the parcel from {name}", { name: first }) : t("Pick up {name}", { name: first }))
    : parcel ? t("Deliver to {name}", { name: ride.parcel.recipientName }) : rental ? t("Rental with {name}", { name: first }) : t("Drop off at {place}", { place: ride.dropoff.name });
  const doneMsg = ride.paymentMethod === "cash" ? t("Trip complete. Cash collected.") : t("Trip complete. The rider will pay with bKash.");

  return (
    <div className="grid duo">
      <div className="card stack lg">
        <div className="stack sm">
          <div className="row wrap" style={{ gap: 8 }}><Status status={ride.status} label={label} /><ModeBadge ride={ride} /></div>
          <h2 style={{ fontSize: 24 }}>{title}</h2>
        </div>
        <div className="driver-card">
          <Avatar name={ride.riderName} photo={ride.riderPhoto} size="lg" />
          <div className="grow"><div className="bold">{ride.riderName}</div><div className="small muted">{parcel ? t("Sender") : ride.passenger ? t("Booked for {name}", { name: ride.passenger.name }) : t("Rider")}</div></div>
          {phone && <a className="icon-btn" href={`tel:${phone}`} aria-label={t("Call rider")}><Icon name="phone" /></a>}
        </div>
        <div className="row tools-row">
          {!rental && <a className="btn btn-gold grow" href={navTo} target="_blank" rel="noreferrer"><Icon name="navigation" size={18} />{t("Navigate")}</a>}
          <CallButton ride={ride} me="driver" email={user.email} block />
          <ChatButton ride={ride} me="driver" email={user.email} block />
          <SafetyButton ride={ride} me="driver" email={user.email} block />
        </div>
        <TripExtras ride={ride} viewer="driver" />
        <div className="panel stack sm">
          <RouteMini pickup={ride.pickup.name} dropoff={rental ? t("Wherever the rider asks") : ride.dropoff.name} stops={(ride.stops || []).map((p) => p.name)} />
          <hr className="divider" />
          <div className="row between small"><span className="muted">{rental ? t("{n} hours booked", { n: ride.hours }) : t("{km} km · about {n} min", { km: num(ride.km), n: ride.minutes })}</span>
            <b>{t("You earn {amount}", { amount: taka(earning(ride)) })}</b></div>
        </div>
        {rental && ride.status === "ongoing" && <RentalClock ride={ride} />}
        {ride.group && <div className="panel small row" style={{ gap: 8 }}><Icon name={ride.group.type === "family" ? "users" : "building"} size={16} style={{ color: "var(--gold)" }} />{t("Paid by {name}. Nothing to collect from the rider.", { name: ride.group.name })}</div>}
        {ride.toll > 0 && <div className="tiny muted">{t("The {fee} expressway toll is included in the fare.", { fee: taka(ride.toll) })}</div>}
        {ride.status === "ongoing" && ride.paymentMethod === "cash" && (
          <div className="panel small" style={{ borderColor: "rgba(52,211,153,.35)" }}>
            <b>{t("Collect {amount} in cash", { amount: taka(ride.fare) })}</b> {rental ? t("when the rental ends (plus any extra time), then end it here.") : t("when you arrive, then complete the trip.")}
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
            <button className="btn btn-gold btn-lg" disabled={!!busy} onClick={() => setAskPin(true)}><Icon name="key" size={18} />{parcel ? t("Parcel collected, enter PIN") : t("Rider is in, enter PIN")}</button>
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
          <button className="btn btn-success btn-lg" disabled={!!busy} onClick={() => step("complete", doneMsg)}>
            {busy === "complete" ? <Spinner /> : parcel ? t("Parcel delivered") : rental ? t("End rental") : t("Complete trip")}
          </button>
        )}
      </div>
      <div className="card" style={{ padding: 0, overflow: "hidden", minHeight: 380 }}>
        <MapView points={map.points} path={map.path} progress={rental ? null : st.progress} approach={ride.status === "accepted" && !ride.arrivedAt} padding={70} interactive />
      </div>
      {askPin && <PinModal ride={ride} onClose={() => setAskPin(false)} onStarted={(r) => { setAskPin(false); toast.success(parcel ? t("Delivery started") : t("Trip started")); onChange(r, r); }} />}
      {confirm && (
        <CancelDialog role="driver" onClose={() => setConfirm(false)} note={t("The request goes back to other nearby drivers. Cancelling often lowers your reliability.")}
          onConfirm={async (reason) => {
            try { await api(`/rides/${ride._id}/cancel`, { method: "PATCH", body: { email: user.email, reason } }); toast.info(t("Trip cancelled"), t("The request was sent to other drivers.")); onChange(null); }
            catch (err) { toast.error(t("Couldn't cancel"), err.message); }
          }} />
      )}
    </div>
  );
}

// A trip accepted while finishing the current one
function NextTrip({ ride, onCancelled }) {
  const { user } = useAuth();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="card stack sm next-trip">
      <div className="row between wrap" style={{ gap: 8 }}>
        <b className="row" style={{ gap: 8 }}><Icon name="clock" size={18} style={{ color: "var(--gold)" }} />{t("Next trip, right after this one")}</b>
        <span className="row" style={{ gap: 8 }}><ModeBadge ride={ride} /><b>{taka(earning(ride))}</b></span>
      </div>
      <RouteMini pickup={ride.pickup.name} dropoff={ride.dropoff.name} />
      <div className="row between small">
        <span className="muted">{ride.riderName} · {t("{name} has been told you're finishing a nearby trip.", { name: ride.riderName.split(" ")[0] })}</span>
        <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(true)}>{t("Cancel")}</button>
      </div>
      {confirm && (
        <CancelDialog role="driver" title={t("Cancel your next trip?")} onClose={() => setConfirm(false)} note={t("The request goes back to other nearby drivers.")}
          onConfirm={async (reason) => {
            try { await api(`/rides/${ride._id}/cancel`, { method: "PATCH", body: { email: user.email, reason } }); toast.info(t("Trip cancelled")); onCancelled(); }
            catch (err) { toast.error(t("Couldn't cancel"), err.message); }
          }} />
      )}
    </div>
  );
}

function Requests({ onAccepted, queue }) {
  const { user } = useAuth();
  const toast = useToast();
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState("");
  usePoll(async () => { try { setList(await api(`/driver/${enc(user.email)}/requests`)); } catch { /* keep old list */ } }, 4000, true, [user.email]);

  const accept = async (r) => {
    setBusy(r._id);
    try {
      const ride = await api(`/rides/${r._id}/accept`, { method: "PATCH", body: { driverEmail: user.email } });
      toast.success(t("Ride accepted"), ride.queued ? t("It starts as soon as you finish this trip.") : t("Head to {place}.", { place: ride.pickup.name }));
      onAccepted(ride);
    } catch (err) { toast.error(t("Couldn't accept"), err.message); setList((l) => l && l.filter((x) => x._id !== r._id)); }
    setBusy("");
  };

  if (!list) return queue ? null : <div className="skeleton" style={{ height: 120 }} />;
  if (!list.length) {
    if (queue) return null;
    return (
      <Empty icon="route" title={t("Waiting for ride requests")}>
        {t("New requests for your vehicle type appear here automatically, closest first. Keep this page open.")}
      </Empty>
    );
  }
  return (
    <div className="stack">
      {queue && <b>{t("Requests near your drop-off")}</b>}
      {list.map((r, i) => (
        <div key={r._id} className={`request ${i === 0 ? "new" : ""}`}>
          <div className="row between">
            <div className="row" style={{ gap: 10 }}>
              <Avatar name={r.riderName} photo={r.riderPhoto} size="sm" />
              <div>
                <div className="bold small">{r.passenger ? `${r.passenger.name} (${t("booked by {name}", { name: r.riderName.split(" ")[0] })})` : r.riderName}</div>
                <div className="tiny muted row" style={{ gap: 4 }}>
                  {r.riderRating ? <><Icon name="star" fill="currentColor" size={11} style={{ color: "var(--gold)" }} />{num(r.riderRating.rating)}</> : t("New rider")}
                  <span>· {timeAgo(r.requestedAt || r.createdAt)}</span>
                </div>
              </div>
            </div>
            <div className="center">
              <div className="bold" style={{ fontSize: 20 }}>{taka(earning(r))}</div>
              <div className="tiny muted">{r.surge > 1 ? <span className="surge"><Icon name="bolt" size={10} />{num(r.surge)}×</span> : null} {payLabel(r)}</div>
            </div>
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            <ModeBadge ride={r} />
            {r.queue && <span className="badge gray"><Icon name="clock" size={12} />{t("After this trip")}</span>}
            {r.parcel && <span className="tiny muted">{r.parcel.item} · {r.parcel.size === "medium" ? t("Medium") : t("Small")}</span>}
          </div>
          <RouteMini pickup={r.pickup.name} dropoff={r.mode === "rental" ? t("Wherever the rider asks") : r.dropoff.name} stops={(r.stops || []).map((p) => p.name)} />
          <PrefChips prefs={r.prefs} />
          <div className="row between">
            <span className="small muted">{r.pickupKm != null ? <><b className="text-2">{num(r.pickupKm)} {t("km")}</b> {t("to pickup")} · </> : null}{r.mode === "rental" ? t("{n} hours", { n: r.hours }) : t("{n} km trip", { n: r.km })}</span>
            <button className="btn btn-gold" disabled={!!busy} onClick={() => accept(r)}>{busy === r._id ? <Spinner /> : t("Accept ride")}</button>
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
    try { await api(`/rides/${ride._id}/rate-rider`, { method: "PATCH", body: { driverEmail: user.email, rating } }); toast.success(t("Thanks! You rated {name}.", { name: first })); onDone(); }
    catch (err) { toast.error(t("Couldn't save rating"), err.message); onDone(); }
    setBusy(false);
  };
  return (
    <div className="card stack fade-in" style={{ borderColor: "rgba(245,197,66,.35)" }}>
      <div className="row between wrap">
        <div><b style={{ fontSize: 18 }}>{t("How was {name}?", { name: first })}</b><div className="small muted">{ride.pickup.name} → {destLabel(ride)} · {taka(earning(ride))}{ride.tip ? ` + ${taka(ride.tip)} ${t("tip")}` : ""}</div></div>
        <Stars value={rating} onChange={setRating} />
      </div>
      <div className="row">
        <button className="btn btn-gold grow" onClick={send} disabled={busy}>{busy ? <Spinner /> : t("Rate rider")}</button>
        <button className="btn btn-ghost" onClick={onDone}>{t("Skip")}</button>
      </div>
    </div>
  );
}

// Heading somewhere? Only see trips that take you closer.
function DestinationFilter({ value, onChange }) {
  const { user } = useAuth();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const save = async (place) => {
    try { const r = await api(`/driver/${enc(user.email)}/destination`, { method: "PATCH", body: { place } }); onChange(r.destFilter); setEditing(false); toast.info(place ? t("Showing trips toward {place}", { place: place.name }) : t("Showing all trips")); }
    catch (err) { toast.error(t("Couldn't update"), err.message); }
  };
  return (
    <div className="card tight stack sm">
      <div className="row between wrap" style={{ gap: 8 }}>
        <b className="row" style={{ gap: 8 }}><Icon name="navigation" size={17} style={{ color: "var(--gold)" }} />{t("Heading somewhere?")}</b>
        {value ? <button className="link-btn" onClick={() => save(null)}><Icon name="close" size={15} />{t("Turn off")}</button>
          : !editing && <button className="link-btn" onClick={() => setEditing(true)}><Icon name="plus" size={15} />{t("Set destination")}</button>}
      </div>
      {value ? <p className="small">{t("Only showing trips that take you toward {place}.", { place: value.name })}</p>
        : editing ? <PlaceInput kind="to" value={null} onChange={(p) => p && save(p)} placeholder={t("Where are you heading?")} autoFocus />
          : <p className="tiny muted">Going home or to another area? Set it and you'll only see trips in that direction.</p>}
    </div>
  );
}

// Busy areas in the last hour
function DemandMap({ me }) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  usePoll(async () => { try { setData(await api(`/drivers/heatmap?driver=${enc(user.email)}`)); } catch { /* keep old */ } }, 30000, true, [user.email]);
  const pts = useMemo(() => (me ? [{ ...me, kind: "pickup" }] : []), [me && me.lat, me && me.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  const surge = data && data.myType ? data.surge[data.myType] : 1;
  return (
    <div className="card stack sm" style={{ padding: 0, overflow: "hidden" }}>
      <div className="row between wrap" style={{ padding: "14px 16px 0", gap: 8 }}>
        <b className="row" style={{ gap: 8 }}><Icon name="flame" size={17} style={{ color: "#f97316" }} />{t("Busy areas")}</b>
        {surge > 1 ? <span className="surge"><Icon name="bolt" size={11} />{t("Busy-time prices {x}× for your type", { x: num(surge) })}</span> : <span className="tiny muted">{t("Requests in the last hour")}</span>}
      </div>
      <div style={{ height: 300 }}>
        <MapView points={pts.length ? pts : (data && data.cells.length ? [{ ...data.cells[0], kind: "dot" }] : [])} heat={data ? data.cells : null} maxZoom={13} padding={40} interactive />
      </div>
      <div className="tiny muted row" style={{ gap: 14, padding: "0 16px 12px" }}>
        <span className="row" style={{ gap: 6 }}><span className="heat-key open" />{t("Riders waiting now")}</span>
        <span className="row" style={{ gap: 6 }}><span className="heat-key" />{t("Recent requests")}</span>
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
  const [showMap, setShowMap] = useState(false);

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
    try {
      const r = await api(`/driver/${enc(user.email)}/online`, { method: "PATCH", body: { online: !state.online } });
      setState((s) => ({ ...s, online: r.online, onlineMinutes: r.onlineMinutes ?? s.onlineMinutes }));
      toast.info(r.online ? t("You're online") : t("You're offline"), r.online ? t("Ride requests will appear below.") : t("You won't receive new requests."));
    } catch (err) { toast.error(t("Couldn't change status"), err.message); }
    setToggling(false);
  };
  const toRate = state.rateRider && state.rateRider._id !== skipRate ? state.rateRider : null;
  const [gTone, gText] = GPS_TEXT[gps.status] || [];
  const mins = state.onlineMinutes || 0;
  const maxM = state.maxOnlineMinutes || 720;
  const nearLimit = mins >= maxM - 60;
  const me = gps.position || state.location;

  return (
    <>
      <PageHead title={t("Hi, {name}", { name: profile.name.split(" ")[0] })} sub={state.vehicle ? `${state.vehicle.model} · ${state.vehicle.plate}` : t("Let's get you on the road.")} />
      {!state.vehicle ? (
        <Empty icon="car" title={t("You need a vehicle to start driving")} action={<Link to="/dashboard/vehicle" className="btn btn-gold">{t("Find a vehicle to drive")}</Link>}>
          {t("Apply to drive an approved vehicle from a fleet owner. Once they accept, you can go online here.")}
        </Empty>
      ) : (
        <div className="stack lg">
          <div className="grid four">
            <Stat label={t("Today")} value={taka(stats?.todayEarnings || 0)} icon="wallet" accent hint={plural(stats?.todayTrips || 0, "trip")} />
            <Stat label={t("All-time earnings")} value={taka(stats?.earnings || 0)} icon="chart" hint={stats?.tips ? t("incl. {tips} tips", { tips: taka(stats.tips) }) : undefined} />
            <Stat label={t("Trips")} value={num(stats?.trips ?? 0)} icon="route" />
            <Stat label={t("Rating")} value={stats?.rating ? `${num(stats.rating)} ★` : t("New")} icon="star" hint={stats?.ratingCount ? plural(stats.ratingCount, "rating") : undefined} />
          </div>
          {toRate && !state.activeRide && <RateRider ride={toRate} onDone={() => { setSkipRate(toRate._id); load(); }} />}
          {state.activeRide ? (
            <>
              <ActiveTrip ride={state.activeRide} gps={gps.position} onChange={(r, done) => { setState((s) => ({ ...s, activeRide: r })); if (!r || (done && done.status === "completed")) load(); }} />
              {state.nextRide ? <NextTrip ride={state.nextRide} onCancelled={load} />
                : state.activeRide.status === "ongoing" && state.activeRide.mode !== "rental" && <Requests queue onAccepted={() => load()} />}
            </>
          ) : (
            <>
              <div className={`online-card ${state.online ? "on" : ""}`}>
                <button className={`switch ${state.online ? "on" : ""}`} onClick={toggle} disabled={toggling} aria-pressed={state.online} aria-label={t("Online status")} />
                <div className="grow">
                  <div className="bold" style={{ fontSize: 18 }}>{state.online ? t("You're online") : t("You're offline")}</div>
                  <div className="small muted">{state.online ? t("Receiving {type} requests across Dhaka", { type: typesById[state.vehicle.type]?.name }) : t("Go online to start receiving ride requests")}</div>
                  {state.online && gText && <div className="tiny row" style={{ gap: 6, marginTop: 6, color: `var(--${gTone})` }}>{gps.status === "on" ? <span className="live-dot" /> : <Icon name="locate" size={13} />}{t(gText)}</div>}
                  <div className={`tiny row hours-meter ${nearLimit ? "warn" : ""}`} style={{ gap: 6, marginTop: 6 }}>
                    <Icon name="clock" size={13} />{t("Online today: {used} of {max} hours", { used: hm(mins), max: Math.round(maxM / 60) })}
                  </div>
                </div>
                <div className="hide-sm" style={{ width: 110 }}><VehicleArt type={state.vehicle.type} /></div>
              </div>
              {state.online && (
                <div className="grid duo">
                  <DestinationFilter value={state.destFilter} onChange={(d) => setState((s) => ({ ...s, destFilter: d }))} />
                  <div className="card tight row between" style={{ gap: 10 }}>
                    <div><b className="row" style={{ gap: 8 }}><Icon name="flame" size={17} style={{ color: "#f97316" }} />{t("Where are riders?")}</b><div className="tiny muted">{t("See busy areas from the last hour.")}</div></div>
                    <button className="btn btn-outline btn-sm" onClick={() => setShowMap((x) => !x)}>{showMap ? t("Hide map") : t("Show map")}</button>
                  </div>
                </div>
              )}
              {state.online && showMap && <DemandMap me={me} />}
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
        <button className="btn btn-gold btn-lg" disabled={busy}>{busy ? <Spinner /> : t("Send application")}</button>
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
        {[["good", t("All good")], ["service", t("Needs service")], ["damaged", t("Damaged")]].map(([k, l]) => (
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
      <button className="btn btn-gold" disabled={busy}>{busy ? <Spinner /> : t("Send report")}</button>
    </form>
  );
}

export const conditionBadge = (c) => <Status status={c === "good" ? "approved" : c === "service" ? "pending" : "rejected"} label={c === "good" ? t("All good") : c === "service" ? t("Needs service") : t("Damaged")} />;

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

// Upload a document photo with its expiry date. The photo is shrunk before sending.
export function DocUpload({ kind, onDone, label, className = "btn btn-outline" }) {
  const toast = useToast();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [expiry, setExpiry] = useState("");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const today = new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
  const send = async (e) => {
    // This form can sit inside another one (e.g. "Add vehicle"), so don't let the submit reach it
    e.preventDefault(); e.stopPropagation(); setBusy(true); setError("");
    try {
      const data = await compressImage(file);
      const doc = await api("/documents", { method: "POST", body: { email: user.email, kind, data, expiresAt: expiry } });
      toast.success(t("Photo uploaded"));
      setOpen(false); setFile(null); setExpiry("");
      onDone(doc);
    } catch (err) { setError(err.message); }
    setBusy(false);
  };
  return (
    <>
      <button type="button" className={className} onClick={(e) => { e.stopPropagation(); setOpen(true); }}><Icon name="upload" size={16} />{label}</button>
      {open && (
        <Modal title={kind === "licence" ? t("Upload your driving licence") : t("Upload the registration papers")} onClose={() => setOpen(false)} width={440}>
          <form className="stack" onSubmit={send}>
            <label className="file-pick">
              <input type="file" accept="image/*" capture="environment" onChange={(e) => setFile(e.target.files && e.target.files[0])} />
              <Icon name="upload" size={18} /><span className="grow ellipsis">{file ? file.name : t("Choose or take a photo")}</span>
            </label>
            <div className="field">
              <label className="label" htmlFor={`exp-${kind}`}>{t("Expiry date")}</label>
              <input id={`exp-${kind}`} className="input" type="date" min={today} value={expiry} onChange={(e) => setExpiry(e.target.value)} required />
              <span className="hint">{t("As printed on the document. We'll remind you a month before it expires.")}</span>
            </div>
            <FormError error={error} />
            <button className="btn btn-gold btn-lg" disabled={busy || !file || !expiry}>{busy ? <Spinner /> : t("Upload")}</button>
          </form>
        </Modal>
      )}
    </>
  );
}

const daysUntil = (date) => Math.ceil((new Date(`${date}T23:59:59+06:00`).getTime() - Date.now()) / 864e5);
export function ExpiryNote({ date }) {
  if (!date) return null;
  const d = daysUntil(date);
  if (d < 0) return <span className="badge red">{t("Expired {date}", { date })}</span>;
  if (d <= 30) return <span className="badge amber">{t("Expires in {n} days", { n: d })}</span>;
  return <span className="tiny muted">{t("Valid until {date}", { date })}</span>;
}

function LicenceCard({ docId, expiry, status, reason, onUploaded }) {
  const bad = !docId || status === "rejected" || (expiry && daysUntil(expiry) <= 30);
  return (
    <div className="card row wrap" style={{ marginBottom: 22, gap: 14, borderColor: bad ? "rgba(251,191,36,.4)" : "var(--line)" }}>
      <Icon name="card" size={24} style={{ color: bad ? "var(--amber)" : "var(--green)" }} />
      <div className="grow">
        <b>{t("Your driving licence")}</b>
        <div className="small muted">{docId ? t("Uploaded. Owners you apply to can see it.") : t("Upload a clear photo of your licence before applying. Owners check it before approving you.")}</div>
        {docId && <div className="row wrap" style={{ marginTop: 4, gap: 8 }}>
          {status === "verified" ? <span className="badge green"><Icon name="checkCircle" size={12} />{t("Verified by Jatrify")}</span>
            : status === "rejected" ? <span className="badge red">{t("Not accepted: {reason}", { reason })}</span>
              : <span className="badge amber">{t("Waiting for Jatrify to check")}</span>}
          {expiry ? <ExpiryNote date={expiry} /> : <span className="tiny" style={{ color: "var(--amber)" }}>{t("Add the expiry date by uploading the licence again.")}</span>}
        </div>}
      </div>
      {docId && <DocPhoto id={docId} label={t("View licence")} />}
      <DocUpload kind="licence" label={docId ? t("Replace photo") : t("Upload licence photo")} className={docId && !bad ? "btn btn-ghost btn-sm" : "btn btn-gold"} onDone={onUploaded} />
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
      <LicenceCard docId={profile?.licenceDocId} expiry={profile?.licenceExpiry} status={profile?.licenceStatus} reason={profile?.licenceReason} onUploaded={() => refreshProfile()} />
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

// Bonus challenges set by Jatrify, with progress
function Quests() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  useEffect(() => { api(`/quests?driver=${enc(user.email)}`).then(setData).catch(() => {}); }, [user.email]);
  if (!data || (!data.quests.length && !data.bonuses.length)) return null;
  const left = (end) => Math.max(0, Math.ceil((new Date(end).getTime() - Date.now()) / 864e5));
  return (
    <div className="card stack sm" style={{ marginBottom: 16 }}>
      <b className="row" style={{ gap: 8 }}><Icon name="trophy" size={18} style={{ color: "var(--gold)" }} />{t("Bonuses")}</b>
      {data.quests.map((q) => (
        <div key={q._id} className={`quest ${q.earned ? "done" : ""}`}>
          <div className="row between wrap" style={{ gap: 8 }}><b className="small">{q.title}</b><b style={{ color: q.earned ? "var(--green)" : "var(--gold)" }}>{taka(q.reward)}</b></div>
          <div className="progress"><div style={{ width: `${Math.round((q.done / q.target) * 100)}%` }} /></div>
          <div className="row between tiny muted"><span>{q.earned ? t("Done! Added to your earnings.") : t("{done} of {target} trips", { done: q.done, target: q.target })}{q.types.length ? ` · ${q.types.map((x) => typesById[x]?.name).join(", ")}` : ""}</span><span>{t("{n} days left", { n: left(q.endsAt) })}</span></div>
        </div>
      ))}
      {data.bonuses.length > 0 && <div className="tiny muted">{t("Earned so far: {list}", { list: data.bonuses.map((b) => `${b.title} (${taka(b.amount)})`).join(", ") })}</div>}
    </div>
  );
}

// Last 7 days, plus how reliably the driver finishes accepted trips
function WeekCard({ stats }) {
  const max = Math.max(1, ...stats.week.map((d) => d.earnings));
  const day = (date) => new Date(`${date}T12:00:00+06:00`).toLocaleDateString(locale(), { weekday: "short" });
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="row between wrap" style={{ gap: 8 }}>
        <b>{t("This week")}</b>
        <span className="small muted">{t("{amount} from {n} trips", { amount: taka(stats.weekEarnings), n: stats.weekTrips })}</span>
      </div>
      <div className="week-bars" role="img" aria-label={t("Earnings for the last 7 days")}>
        {stats.week.map((d) => (
          <div key={d.date} className="wb">
            <span className="tiny">{d.earnings ? taka(d.earnings) : ""}</span>
            <div className="bar"><div style={{ height: `${Math.max(d.earnings ? 6 : 2, (d.earnings / max) * 100)}%` }} /></div>
            <span className="tiny muted">{day(d.date)}</span>
          </div>
        ))}
      </div>
      <div className="grid three" style={{ gap: 10, marginTop: 10 }}>
        <div><div className="tiny muted">{t("Trips accepted")}</div><b>{num(stats.accepts || 0)}</b></div>
        <div><div className="tiny muted">{t("Cancelled by you")}</div><b style={{ color: stats.cancelRate > 10 ? "var(--red)" : undefined }}>{stats.cancelRate == null ? "—" : `${num(stats.cancelRate)}%`}</b></div>
        <div><div className="tiny muted">{t("Online today")}</div><b>{hm(stats.onlineMinutes || 0)}</b></div>
      </div>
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
      <Quests />
      {stats && stats.badges && stats.badges.length > 0 && (
        <div className="card stack sm" style={{ marginBottom: 16 }}><b>{t("What riders say about you")}</b><Badges badges={stats.badges} /></div>
      )}
      {stats && stats.week && <WeekCard stats={stats} />}
      {stats && stats.net != null && (
        <div className="card" style={{ marginBottom: 24 }}>
          <b>{t("Your payout")}</b>
          <div className="grid four" style={{ marginTop: 12, gap: 10 }}>
            <div><div className="tiny muted">{t("Fares and fees")}</div><b>{taka(stats.earnings - stats.tips)}</b></div>
            <div><div className="tiny muted">{t("Jatrify commission ({pct}%)", { pct: stats.commissionPct })}</div><b style={{ color: "var(--red)" }}>−{taka(stats.commission)}</b></div>
            <div><div className="tiny muted">{t("Bonuses")}</div><b style={{ color: stats.bonuses ? "var(--green)" : undefined }}>+{taka(stats.bonuses || 0)}</b></div>
            <div><div className="tiny muted">{t("Already paid to you")}</div><b>{taka(stats.paidOut)}</b></div>
            <div><div className="tiny muted">{t("Still to be paid")}</div><b style={{ color: "var(--gold)", fontSize: 20 }}>{taka(stats.balance)}</b></div>
          </div>
          {stats.tolls > 0 && <p className="tiny muted" style={{ marginTop: 10 }}>{t("Includes {amount} in expressway tolls you paid at the plaza; no commission on tolls.", { amount: taka(stats.tolls) })}</p>}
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
                  <td>{r.paid ? <Status status="paid" label={payLabel(r)} /> : <Status status="unpaid" />}</td>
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
