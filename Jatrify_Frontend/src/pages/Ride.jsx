import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import Icon from "../components/Icons";
import VehicleArt from "../components/VehicleArt";
import MapView from "../components/MapView";
import PlaceInput from "../components/PlaceInput";
import { ChatButton, SafetyButton, ShareButton } from "../components/TripTools";
import { Avatar, FormError, Modal, RouteMini, Spinner, Stars, useToast } from "../components/ui";
import { rideTypes } from "../lib/pricing";
import { decodePlace, encodePlace, samePlace } from "../lib/geo";
import { carState, routePath, tripPoints } from "../lib/trip";
import { minutesSince, plural, taka } from "../lib/format";
import { api, enc } from "../lib/api";
import { useAuth } from "../auth/AuthProvider";
import usePoll from "../hooks/usePoll";
import useTitle from "../hooks/useTitle";

function useTick(ms, on) {
  const [, setT] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const id = setInterval(() => setT((t) => t + 1), ms);
    return () => clearInterval(id);
  }, [ms, on]);
}

const pad = (n) => String(n).padStart(2, "0");
const toLocalInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const whenLabel = (iso) => new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
function defaultSchedule() {
  const d = new Date(Date.now() + 45 * 60000);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
  return toLocalInput(d);
}

// ---------------------------------------------------------------------------
// Fare breakdown (used on the receipt and in trip history)
// ---------------------------------------------------------------------------
export function FareBreakdown({ ride, showTip = true }) {
  const base = ride.baseFare ?? ride.gross ?? ride.fare;
  const surgeAmt = ride.surge > 1 ? Math.round(base * ride.surge) - base : 0;
  return (
    <div className="card tight">
      <div className="receipt-row"><span>{ride.typeName} · {ride.km} km</span><span>{taka(base)}</span></div>
      {surgeAmt > 0 && <div className="receipt-row"><span>Busy-time price ({ride.surge}×)</span><span>+{taka(surgeAmt)}</span></div>}
      {ride.stopFee > 0 && <div className="receipt-row"><span>{plural(ride.stops.length, "extra stop")}</span><span>+{taka(ride.stopFee)}</span></div>}
      {ride.discount > 0 && <div className="receipt-row" style={{ color: "var(--green)" }}><span>Promo {ride.promoCode}</span><span>−{taka(ride.discount)}</span></div>}
      <div className="receipt-row total"><span>Total</span><span>{taka(ride.fare)}</span></div>
      {showTip && ride.tip > 0 && <div className="receipt-row"><span>Tip for {ride.driverName?.split(" ")[0]}</span><span>{taka(ride.tip)}</span></div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Saving a place as Home / Work / …
// ---------------------------------------------------------------------------
function SavePlace({ place, onClose }) {
  const { user, profile, updateSavedPlaces } = useAuth();
  const toast = useToast();
  const taken = (profile?.savedPlaces || []).map((p) => p.label.toLowerCase());
  const [label, setLabel] = useState(!taken.includes("home") ? "Home" : !taken.includes("work") ? "Work" : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const rest = (profile.savedPlaces || []).filter((p) => p.label.toLowerCase() !== label.trim().toLowerCase());
      await updateSavedPlaces([...rest, { ...place, label: label.trim() }]);
      toast.success(`Saved as ${label.trim()}`, "It'll show first when you search."); onClose();
    } catch (err) { setError(err.message); }
    setBusy(false);
  };
  if (!user) return null;
  return (
    <Modal title="Save this place" onClose={onClose} width={420}>
      <form className="stack" onSubmit={save}>
        <div className="panel small"><b>{place.name}</b><div className="tiny muted">{place.area}</div></div>
        <div className="chips">{["Home", "Work", "Gym", "University"].map((l) => <button type="button" key={l} className={`chip ${label === l ? "active" : ""}`} onClick={() => setLabel(l)}>{l}</button>)}</div>
        <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Name, e.g. Mum's house" maxLength={24} required aria-label="Place name" />
        <FormError error={error} />
        <button className="btn btn-gold btn-lg" disabled={busy || !label.trim()}>{busy ? <Spinner /> : "Save place"}</button>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Planning: places, stops, time, ride type, payment, promo
// ---------------------------------------------------------------------------
function Planner({ trip, setTrip, when, setWhen, quote, quoteState, refreshQuote, onBooked }) {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [type, setType] = useState("go");
  const [pay, setPay] = useState("cash");
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoCode, setPromoCode] = useState("");
  const [promo, setPromo] = useState(null);
  const [promoError, setPromoError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(null);
  const [upcoming, setUpcoming] = useState(0);
  const saved = profile?.savedPlaces || [];
  const { pickup, dropoff, stops } = trip;
  const options = quote?.options || null;
  const selected = options?.find((o) => o.type === type);

  useEffect(() => {
    if (!user || !profile) return;
    api(`/rides?rider=${enc(user.email)}&status=scheduled`).then((l) => setUpcoming(l.length)).catch(() => {});
  }, [user, profile]);

  // Re-check the promo whenever the fare it applies to changes
  useEffect(() => {
    if (!promo || !selected) return undefined;
    let alive = true;
    api(`/promos/check?code=${enc(promo.code)}&rider=${enc(user?.email || "")}&fare=${selected.fare}`)
      .then((p) => alive && setPromo(p))
      .catch((err) => { if (alive) { setPromo(null); setPromoError(err.message); setPromoOpen(true); } });
    return () => { alive = false; };
  }, [selected?.fare]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyPromo = async (e) => {
    e.preventDefault(); setPromoError("");
    if (!selected) return;
    try { setPromo(await api(`/promos/check?code=${enc(promoCode)}&rider=${enc(user?.email || "")}&fare=${selected.fare}`)); setPromoOpen(false); }
    catch (err) { setPromoError(err.message); }
  };

  const request = async () => {
    const next = `/ride?from=${enc(encodePlace(pickup))}&to=${enc(encodePlace(dropoff))}`;
    if (!user) { navigate(`/login?next=${enc(next)}`); return; }
    if (!profile) { navigate("/welcome"); return; }
    setBusy(true); setError("");
    try {
      const ride = await api("/rides", { method: "POST", body: {
        riderEmail: user.email, pickup, dropoff, stops, type, paymentMethod: pay,
        promoCode: promo?.code, expectedFare: selected.fare, scheduledFor: when ? new Date(when).toISOString() : undefined,
      } });
      if (ride.status === "scheduled") toast.success("Ride scheduled", whenLabel(ride.scheduledFor));
      else toast.success("Ride requested", "We're finding you a driver.");
      onBooked(ride);
    } catch (err) {
      if (err.code === "price_changed") { toast.info("Prices just changed", "Check the new fare, then request again."); refreshQuote(); }
      else setError(err.message);
    }
    setBusy(false);
  };

  const setStop = (i, p) => setTrip((t) => ({ ...t, stops: t.stops.map((s, j) => (j === i ? p : s)) }));
  const isSaved = (p) => saved.some((s) => samePlace(s, p));
  const total = selected ? selected.fare - (promo?.discount || 0) : 0;

  return (
    <>
      <div>
        <h1>Where to?</h1>
        <p className="muted" style={{ marginTop: 4 }}>Fixed prices across Dhaka. No bargaining.</p>
      </div>
      {upcoming > 0 && (
        <Link to="/dashboard/trips" className="panel row small" style={{ padding: "10px 14px" }}>
          <Icon name="calendar" size={18} style={{ color: "var(--gold)" }} /><span className="grow">You have {plural(upcoming, "upcoming ride")}</span><Icon name="arrowRight" size={16} />
        </Link>
      )}

      <div className="trip-inputs">
        <PlaceInput kind="from" value={pickup} onChange={(p) => setTrip((t) => ({ ...t, pickup: p }))} placeholder="Pickup location" exclude={dropoff} saved={saved} locate />
        {stops.map((s, i) => (
          <PlaceInput key={i} kind="stop" label={i + 1} value={s} onChange={(p) => setStop(i, p)} placeholder={`Stop ${i + 1}`} saved={saved}
            onRemove={() => setTrip((t) => ({ ...t, stops: t.stops.filter((_, j) => j !== i) }))} />
        ))}
        <PlaceInput kind="to" value={dropoff} onChange={(p) => setTrip((t) => ({ ...t, dropoff: p }))} placeholder="Where to?" exclude={pickup} saved={saved} />
      </div>
      <div className="row between wrap" style={{ marginTop: -8 }}>
        {stops.length < 2 ? (
          <button type="button" className="link-btn" onClick={() => setTrip((t) => ({ ...t, stops: [...t.stops, null] }))}><Icon name="plus" size={16} />Add a stop</button>
        ) : <span className="tiny muted">Up to 2 stops</span>}
        {user && profile && dropoff && !isSaved(dropoff) && (
          <button type="button" className="link-btn" onClick={() => setSaving(dropoff)}><Icon name="star" size={15} />Save destination</button>
        )}
      </div>

      <div className="stack sm">
        <div className="seg" role="tablist">
          <button type="button" className={!when ? "on" : ""} onClick={() => setWhen(null)}><Icon name="bolt" size={16} />Now</button>
          <button type="button" className={when ? "on" : ""} onClick={() => setWhen(when || defaultSchedule())}><Icon name="calendar" size={16} />Schedule</button>
        </div>
        {when && (
          <div className="field">
            <input className="input" type="datetime-local" value={when} aria-label="Pickup time"
              min={toLocalInput(new Date(Date.now() + 20 * 60000))} max={toLocalInput(new Date(Date.now() + 7 * 864e5))}
              onChange={(e) => setWhen(e.target.value)} />
            <span className="tiny muted">We'll look for a driver 10 minutes before. Cancel free until then.</span>
          </div>
        )}
      </div>

      {quoteState.error && <FormError error={quoteState.error} />}
      {!options && !quoteState.error && (
        quoteState.loading ? <div className="stack sm">{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 66 }} />)}</div> : (
          <div className="panel stack sm">
            <div className="row"><Icon name="info" size={18} style={{ color: "var(--gold)" }} /><b>Choose where you're going</b></div>
            <p className="small muted">Search any address, landmark or area in Dhaka. Prices are fixed before you ride.</p>
          </div>
        )
      )}

      {options && (
        <>
          <div className="row between">
            <b>Choose a ride</b>
            <span className="small muted">{quote.km} km{quote.route.source === "road" ? " by road" : ""}{stops.length ? ` · ${plural(stops.length, "stop")}` : ""}</span>
          </div>
          <div className={`stack sm ${quoteState.loading ? "dim" : ""}`}>
            {options.map((o) => {
              const t = rideTypes.find((r) => r.id === o.type);
              const none = o.available === 0;
              return (
                <button key={o.type} type="button" className={`option ${type === o.type ? "selected" : ""} ${none ? "unavailable" : ""}`} onClick={() => setType(o.type)}>
                  <div className="art"><VehicleArt type={o.type} /></div>
                  <div className="grow">
                    <div className="row" style={{ gap: 8 }}><b>{t.short}</b><span className="tiny muted row" style={{ gap: 3 }}><Icon name="user" size={12} />{o.seats}</span>
                      {o.surge > 1 && <span className="surge"><Icon name="bolt" size={11} />{o.surge}×</span>}</div>
                    <div className="tiny muted">
                      {o.minutes} min trip · {o.available == null ? t.blurb : none ? "No drivers nearby right now" : `${o.available} driver${o.available > 1 ? "s" : ""} nearby`}
                    </div>
                  </div>
                  <div className="price">{taka(o.fare)}</div>
                </button>
              );
            })}
          </div>
          {selected?.surge > 1 && (
            <div className="panel tiny text-2 row" style={{ gap: 8, padding: "10px 12px" }}>
              <Icon name="bolt" size={16} style={{ color: "var(--amber)", flexShrink: 0 }} />
              <span><b>{selected.surgeReason}.</b> {selected.name} fares are {selected.surge}× right now to bring more drivers out. The price you see is the price you pay.</span>
            </div>
          )}

          <div className="stack sm">
            <b>Payment</b>
            <div className="pay-toggle">
              <button type="button" className={`pay-opt ${pay === "cash" ? "selected" : ""}`} onClick={() => setPay("cash")}>
                <span className="logo" style={{ background: "#1f3d2b", color: "#34d399" }}><Icon name="cash" size={18} /></span>Cash
              </button>
              <button type="button" className={`pay-opt ${pay === "bkash" ? "selected" : ""}`} onClick={() => setPay("bkash")}>
                <span className="logo" style={{ background: "#e2136e", color: "#fff" }}>b</span>bKash
              </button>
            </div>
          </div>

          {promo ? (
            <div className="promo-applied">
              <Icon name="tag" size={18} />
              <div className="grow"><b>{promo.code}</b> <span className="tiny muted">· {promo.description}</span></div>
              <b style={{ color: "var(--green)" }}>−{taka(promo.discount)}</b>
              <button type="button" className="icon-btn sm" aria-label="Remove promo" onClick={() => { setPromo(null); setPromoCode(""); }}><Icon name="close" size={16} /></button>
            </div>
          ) : promoOpen ? (
            <form className="stack sm" onSubmit={applyPromo}>
              <div className="row">
                <input className="input mono grow" value={promoCode} onChange={(e) => setPromoCode(e.target.value.toUpperCase())} placeholder="PROMO CODE" maxLength={16} aria-label="Promo code" autoFocus />
                <button className="btn btn-outline" disabled={!promoCode.trim()}>Apply</button>
              </div>
              <FormError error={promoError} />
            </form>
          ) : (
            <button type="button" className="link-btn" style={{ alignSelf: "flex-start" }} onClick={() => setPromoOpen(true)}><Icon name="tag" size={16} />Add a promo code</button>
          )}

          <div className="ride-cta stack sm">
            <FormError error={error} />
            <button className="btn btn-gold btn-lg btn-block" onClick={request} disabled={busy || !selected || quoteState.loading}>
              {busy ? <Spinner /> : <>{when ? "Schedule" : "Request"} {selected?.name} · {promo && <s className="was">{taka(selected.fare)}</s>}{selected && taka(total)}</>}
            </button>
            {!user && <p className="tiny muted center">You'll be asked to log in before the ride is booked.</p>}
          </div>
        </>
      )}
      {saving && <SavePlace place={saving} onClose={() => setSaving(null)} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Tracking: finding a driver → driver on the way → on trip → pay → rate
// ---------------------------------------------------------------------------
function DriverInfo({ ride, live }) {
  const [stats, setStats] = useState(null);
  useEffect(() => { api(`/stats/driver/${enc(ride.driverEmail)}`).then(setStats).catch(() => {}); }, [ride.driverEmail]);
  return (
    <div className="card tight stack">
      <div className="driver-card">
        <Avatar name={ride.driverName} photo={ride.driverPhoto} size="lg" />
        <div className="grow">
          <div className="bold" style={{ fontSize: 17 }}>{ride.driverName}</div>
          <div className="small muted row" style={{ gap: 6 }}>
            <Icon name="star" fill="currentColor" size={14} style={{ color: "var(--gold)" }} />
            {stats?.rating ? `${stats.rating} · ${plural(stats.trips, "trip")}` : "New driver"}
          </div>
        </div>
        {ride.driverPhone && <a className="icon-btn" href={`tel:${ride.driverPhone}`} aria-label="Call driver"><Icon name="phone" /></a>}
      </div>
      <div className="row between" style={{ background: "var(--surface-2)", borderRadius: 14, padding: "10px 12px" }}>
        <div>
          <div className="bold">{ride.vehicle?.model}</div>
          <div className="tiny muted">{ride.vehicle?.color} · {ride.typeName}</div>
        </div>
        <span className="plate">{ride.vehicle?.plate}</span>
      </div>
      {live && <div className="tiny row live-note"><span className="live-dot" />Live location from your driver's phone</div>}
    </div>
  );
}

function Timeline({ status }) {
  const steps = [["requested", "Request sent"], ["accepted", "Driver assigned"], ["ongoing", "On the trip"], ["completed", "Arrived"]];
  const idx = steps.findIndex((s) => s[0] === status);
  return (
    <div className="timeline">
      {steps.map(([k, label], i) => (
        <div key={k} className={`tl-item ${i < idx || status === "completed" ? "done" : ""} ${i === idx && status !== "completed" ? "now" : ""}`}>
          <span className="tl-dot">{(i < idx || status === "completed") && <Icon name="check" strokeWidth={3} />}</span>
          <span className={i <= idx ? "bold" : "muted"}>{label}</span>
        </div>
      ))}
    </div>
  );
}

export function TripSummary({ ride }) {
  return (
    <div className="panel stack sm">
      <RouteMini pickup={ride.pickup.name} dropoff={ride.dropoff.name} stops={(ride.stops || []).map((s) => s.name)} />
      <hr className="divider" />
      <div className="row between small">
        <span className="muted">{ride.typeName} · {ride.km} km{ride.surge > 1 ? ` · ${ride.surge}×` : ""}</span>
        <span className="bold">{ride.discount > 0 && <s className="was">{taka(ride.gross)}</s>}{taka(ride.fare)} · {ride.paymentMethod === "bkash" ? "bKash" : "Cash"}</span>
      </div>
    </div>
  );
}

function PayAndRate({ ride, setRide, onDone }) {
  const { user } = useAuth();
  const toast = useToast();
  const [txn, setTxn] = useState("");
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [tip, setTip] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [rated, setRated] = useState(!!ride.rating);
  const first = ride.driverName?.split(" ")[0];

  const pay = async (e) => {
    e.preventDefault(); setBusy(true); setError("");
    try { setRide(await api(`/rides/${ride._id}/pay`, { method: "PATCH", body: { riderEmail: user.email, transactionId: txn } })); toast.success("Payment received", "Thanks for riding with Jatrify."); }
    catch (err) { setError(err.message); }
    setBusy(false);
  };
  const rate = async () => {
    setBusy(true); setError("");
    try {
      await api(`/rides/${ride._id}/rate`, { method: "PATCH", body: { riderEmail: user.email, rating, comment, tip } });
      setRated(true); setRide({ ...ride, rating, tip });
      toast.success(tip ? `Thanks! ${first} will see your ${taka(tip)} tip.` : "Thanks for the feedback!");
    } catch (err) { setError(err.message); }
    setBusy(false);
  };

  return (
    <div className="stack lg fade-in">
      <div className="stack sm">
        <span className="badge green" style={{ alignSelf: "flex-start" }}><span className="dot" />You've arrived</span>
        <h1>{ride.dropoff.name}</h1>
        <p className="small muted">Driven by {ride.driverName} · {ride.vehicle?.plate}</p>
      </div>
      <FareBreakdown ride={ride} />

      {!ride.paid ? (
        <form className="stack" onSubmit={pay}>
          <b>Pay {taka(ride.fare)} with bKash</b>
          <div className="panel small text-2">
            Send <b>{taka(ride.fare)}</b> with bKash and enter the Transaction ID from the confirmation SMS.
            <div className="tiny muted" style={{ marginTop: 6 }}>Demo project: no real money moves. Any 8–12 letters and numbers work, e.g. 9A7B6C5D4E.</div>
          </div>
          <input className="input mono" placeholder="Transaction ID" value={txn} onChange={(e) => setTxn(e.target.value.toUpperCase())} maxLength={12} />
          <FormError error={error} />
          <button className="btn btn-gold btn-lg" disabled={busy || txn.length < 8}>{busy ? <Spinner /> : "Confirm payment"}</button>
        </form>
      ) : !rated ? (
        <div className="stack">
          <div className="row"><Icon name="checkCircle" style={{ color: "var(--green)" }} size={20} /><span>{ride.paymentMethod === "cash" ? "Paid in cash to your driver" : `Paid with bKash · ${ride.transactionId}`}</span></div>
          <b style={{ marginTop: 6 }}>How was your ride with {first}?</b>
          <Stars value={rating} onChange={setRating} />
          <textarea className="textarea" placeholder="Anything to add? (optional)" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={300} />
          <div className="stack sm">
            <b className="small">Add a tip for {first}?</b>
            <div className="chips">
              {[0, 20, 50, 100].map((t) => <button key={t} type="button" className={`chip ${tip === t ? "active" : ""}`} onClick={() => setTip(t)}>{t ? taka(t) : "No tip"}</button>)}
            </div>
            {tip > 0 && <span className="tiny muted">100% goes to {first}. Hand it over in cash or send it by bKash.</span>}
          </div>
          <FormError error={error} />
          <div className="row">
            <button className="btn btn-gold btn-lg grow" onClick={rate} disabled={busy}>{busy ? <Spinner /> : "Submit rating"}</button>
            <button className="btn btn-ghost btn-lg" onClick={onDone}>Skip</button>
          </div>
        </div>
      ) : (
        <div className="stack">
          <div className="row"><Icon name="checkCircle" style={{ color: "var(--green)" }} size={20} /><span>All done. Thanks for riding with Jatrify!</span></div>
          <button className="btn btn-gold btn-lg" onClick={onDone}>Book another ride</button>
        </div>
      )}
    </div>
  );
}

function Tracker({ ride, setRide, onDone }) {
  const { user } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const active = ["requested", "accepted", "ongoing"].includes(ride.status);

  usePoll(async () => {
    try {
      const fresh = await api(`/rides/${ride._id}`);
      if (fresh.status !== ride.status) {
        if (fresh.status === "accepted") toast.success("Driver found!", `${fresh.driverName} is on the way.`);
        if (fresh.status === "ongoing") toast.info("Trip started", `Heading to ${fresh.dropoff.name}.`);
        if (fresh.status === "completed") toast.success("You've arrived", fresh.paid ? "Paid in cash to your driver." : "Please complete your bKash payment.");
        if (fresh.status === "requested" && ride.status === "accepted") toast.info("Finding another driver", "Your driver couldn't make it.");
        if (fresh.status === "cancelled" && fresh.cancelledBy === "system") toast.error("No driver found", fresh.cancelReason);
      }
      setRide(fresh);
    } catch { /* keep last known state */ }
  }, 4000, active, [ride._id, ride.status]);

  const cancel = async () => {
    setBusy(true);
    try { setRide(await api(`/rides/${ride._id}/cancel`, { method: "PATCH", body: { email: user.email } })); toast.info("Ride cancelled"); }
    catch (err) { toast.error("Couldn't cancel", err.message); }
    setBusy(false);
  };

  if (ride.status === "completed") return <PayAndRate ride={ride} setRide={setRide} onDone={onDone} />;

  if (ride.status === "cancelled") {
    return (
      <div className="stack lg fade-in">
        <span className="badge red" style={{ alignSelf: "flex-start" }}><span className="dot" />Cancelled</span>
        <h1>{ride.cancelledBy === "system" ? "No driver available" : "Ride cancelled"}</h1>
        {ride.cancelReason && <p className="muted">{ride.cancelReason}</p>}
        <TripSummary ride={ride} />
        <button className="btn btn-gold btn-lg" onClick={onDone}>Book another ride</button>
      </div>
    );
  }

  const st = carState(ride);
  const waited = minutesSince(ride.requestedAt || ride.createdAt);

  return (
    <div className="stack lg fade-in">
      {ride.status === "requested" && (
        <div className="searching">
          <div className="radar"><span /><span /><span /><div className="core"><Icon name="car" /></div></div>
          <h1 style={{ fontSize: 26 }}>Finding your driver</h1>
          <p className="muted small">Sending your request to nearby {ride.typeName} drivers…</p>
          {waited > 2 && <p className="tiny" style={{ color: "var(--amber)" }}>Drivers are busy right now. Keep waiting or try another ride type.</p>}
        </div>
      )}
      {ride.status === "accepted" && (
        <div className="stack sm">
          <span className="badge gold" style={{ alignSelf: "flex-start" }}><span className="dot" />Driver on the way</span>
          <h1>Arriving in {st.eta} min</h1>
          <p className="muted">Meet your driver at <b className="text-2">{ride.pickup.name}</b>.</p>
        </div>
      )}
      {ride.status === "ongoing" && (
        <div className="stack sm">
          <span className="badge green" style={{ alignSelf: "flex-start" }}><span className="dot" />On trip</span>
          <h1>{st.eta} min to {ride.dropoff.name}</h1>
          <div className="progress"><div style={{ width: `${Math.round((st.progress || 0) * 100)}%` }} /></div>
        </div>
      )}

      {ride.driverName && <DriverInfo ride={ride} live={st.live} />}
      {["accepted", "ongoing"].includes(ride.status) && (
        <div className="row tools-row">
          <ChatButton ride={ride} me="rider" email={user.email} block />
          <ShareButton ride={ride} block />
          <SafetyButton ride={ride} me="rider" email={user.email} block />
        </div>
      )}
      <TripSummary ride={ride} />
      <div className="card tight"><Timeline status={ride.status} /></div>
      {["requested", "accepted"].includes(ride.status) && (
        <button className="btn btn-danger btn-block" onClick={cancel} disabled={busy}>{busy ? <Spinner /> : "Cancel ride"}</button>
      )}
    </div>
  );
}

function ScheduledDone({ ride, onDone }) {
  return (
    <div className="stack lg fade-in">
      <span className="badge gold" style={{ alignSelf: "flex-start" }}><Icon name="calendar" size={13} />Scheduled</span>
      <h1>Booked for {whenLabel(ride.scheduledFor)}</h1>
      <p className="muted">We'll start finding your driver 10 minutes before pickup. You can cancel for free until then from your trips.</p>
      <TripSummary ride={ride} />
      <div className="row">
        <button className="btn btn-gold btn-lg grow" onClick={onDone}>Done</button>
        <Link className="btn btn-ghost btn-lg" to="/dashboard/trips">Upcoming rides</Link>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
export default function Ride() {
  useTitle("Book a ride");
  const { user, profile, loading } = useAuth();
  const loc = useLocation();
  const navigate = useNavigate();
  const [trip, setTrip] = useState(() => {
    const params = new URLSearchParams(loc.search);
    return { pickup: decodePlace(params.get("from")), dropoff: decodePlace(params.get("to")), stops: [] };
  });
  const [when, setWhen] = useState(null);
  const [quote, setQuote] = useState(null);
  const [quoteState, setQuoteState] = useState({ loading: false, error: "" });
  const [quoteKey, setQuoteKey] = useState(0);
  const [ride, setRide] = useState(null);
  const [scheduled, setScheduled] = useState(null);
  const [checking, setChecking] = useState(true);
  const [nearby, setNearby] = useState([]);
  const tracking = !!ride && ["accepted", "ongoing"].includes(ride.status);
  useTick(3000, tracking); // move the car between polls

  useEffect(() => {
    if (loading) return;
    if (!user || !profile) { setChecking(false); return; }
    api(`/rides/active?rider=${enc(user.email)}`).then((r) => r && setRide(r)).catch(() => {}).finally(() => setChecking(false));
  }, [user, profile, loading]);

  // Keep the URL shareable: /ride?from=…&to=…
  useEffect(() => {
    if (ride) return;
    const q = new URLSearchParams();
    if (trip.pickup) q.set("from", encodePlace(trip.pickup));
    if (trip.dropoff) q.set("to", encodePlace(trip.dropoff));
    const next = `/ride${q.toString() ? `?${q}` : ""}`;
    if (next !== loc.pathname + loc.search) navigate(next, { replace: true });
  }, [trip.pickup, trip.dropoff]); // eslint-disable-line react-hooks/exhaustive-deps

  // Prices and road route from the server
  const ready = trip.pickup && trip.dropoff && trip.stops.every(Boolean);
  useEffect(() => {
    if (!ready || ride) { setQuote(null); setQuoteState({ loading: false, error: "" }); return undefined; }
    let alive = true;
    setQuoteState({ loading: true, error: "" });
    const t = setTimeout(() => {
      api("/quote", { method: "POST", body: { pickup: trip.pickup, dropoff: trip.dropoff, stops: trip.stops, scheduledFor: when ? new Date(when).toISOString() : undefined } })
        .then((q) => { if (alive) { setQuote(q); setQuoteState({ loading: false, error: "" }); } })
        .catch((err) => { if (alive) { setQuote(null); setQuoteState({ loading: false, error: err.message }); } });
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [ready, trip, when, ride, quoteKey]);

  // Cars around the pickup point
  usePoll(async () => {
    try { setNearby(await api(`/drivers/nearby?lat=${trip.pickup.lat}&lng=${trip.pickup.lng}`)); } catch { setNearby([]); }
  }, 15000, !ride && !!trip.pickup, [trip.pickup && trip.pickup.lat, trip.pickup && trip.pickup.lng]);

  const map = useMemo(() => {
    if (ride) {
      const st = carState(ride);
      return { points: tripPoints(ride, st.car), path: routePath(ride), progress: st.progress, approach: ride.status === "accepted", cars: [] };
    }
    return { points: tripPoints(trip), path: quote?.route?.coords || null, progress: null, approach: false, cars: trip.pickup ? nearby : [] };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip, quote, nearby, ride, tracking && Math.floor(Date.now() / 3000)]);

  const reset = () => { setRide(null); setScheduled(null); setTrip({ pickup: null, dropoff: null, stops: [] }); setWhen(null); };

  return (
    <div className="ride-page">
      <aside className="ride-side">
        {checking ? <div className="page-loading" style={{ minHeight: 200 }}><Spinner lg /></div>
          : scheduled ? <ScheduledDone ride={scheduled} onDone={reset} />
            : ride ? <Tracker ride={ride} setRide={setRide} onDone={reset} />
              : <Planner trip={trip} setTrip={setTrip} when={when} setWhen={setWhen} quote={quote} quoteState={quoteState}
                  refreshQuote={() => setQuoteKey((k) => k + 1)} onBooked={(r) => (r.status === "scheduled" ? setScheduled(r) : setRide(r))} />}
        {!ride && !scheduled && !checking && user && profile && (
          <Link to="/dashboard/trips" className="link small center" style={{ marginTop: "auto" }}>View your past trips</Link>
        )}
      </aside>
      <div className="ride-map">
        <MapView points={map.points} path={map.path} route={!map.path && !!trip.pickup && !!trip.dropoff} progress={map.progress}
          cars={map.cars} approach={map.approach} padding={110} />
        {!ride && trip.pickup && nearby.length > 0 && !trip.dropoff && (
          <div className="map-chip"><Icon name="car" size={16} />{plural(nearby.length, "driver")} near your pickup</div>
        )}
      </div>
    </div>
  );
}
