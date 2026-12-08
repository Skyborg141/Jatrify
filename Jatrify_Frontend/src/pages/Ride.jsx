import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import Icon from "../components/Icons";
import VehicleArt from "../components/VehicleArt";
import MapView from "../components/MapView";
import PlaceInput from "../components/PlaceInput";
import { ChatButton, SafetyButton, ShareButton } from "../components/TripTools";
import { Avatar, Confirm, FormError, Modal, RouteMini, Spinner, Stars, useToast } from "../components/ui";
import { rideTypes } from "../lib/pricing";
import { DHAKA, decodePlace, describePoint, encodePlace, inDhaka, samePlace } from "../lib/geo";
import { carState, routePath, tripPoints } from "../lib/trip";
import { locale, minutesSince, plural, taka } from "../lib/format";
import { CallButton } from "../components/Call";
import { Badges, CancelDialog, COMPLIMENTS, ModeBadge, PREF_LABELS, TripExtras, destLabel } from "../components/TripBits";
import { num, t } from "../lib/i18n";
import { api, enc } from "../lib/api";
import { useAuth } from "../auth/AuthProvider";
import usePoll from "../hooks/usePoll";
import useTitle from "../hooks/useTitle";

function useTick(ms, on) {
  const [, setT] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const id = setInterval(() => setT((x) => x + 1), ms);
    return () => clearInterval(id);
  }, [ms, on]);
}

const pad = (n) => String(n).padStart(2, "0");
const toLocalInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const whenLabel = (iso) => new Date(iso).toLocaleString(locale(), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
function defaultSchedule(mins = 45) {
  const d = new Date(Date.now() + mins * 60000);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
  return toLocalInput(d);
}
// Same rules as the server: 5 free minutes, then ৳3 a minute up to ৳60
const FREE_WAIT = 5;
const waitFeeSoFar = (arrivedAt) => Math.max(0, Math.min(60, (Math.floor(minutesSince(arrivedAt)) - FREE_WAIT) * 3));
const mmss = (secs) => `${num(Math.floor(secs / 60))}:${num(pad(Math.floor(secs % 60)))}`;

// ---------------------------------------------------------------------------
// Fare breakdown (receipt and trip history)
// ---------------------------------------------------------------------------
export function FareBreakdown({ ride, showTip = true }) {
  const base = ride.baseFare ?? ride.gross ?? ride.fare;
  const surgeAmt = ride.surge > 1 ? Math.round(base * ride.surge) - base : 0;
  return (
    <div className="card tight">
      <div className="receipt-row"><span>{ride.typeName} · {ride.mode === "rental" ? t("{n}-hour rental", { n: ride.hours }) : `${num(ride.km)} ${t("km")}`}{ride.mode === "parcel" ? ` · ${t("Parcel")}` : ""}</span><span>{taka(base)}</span></div>
      {surgeAmt > 0 && <div className="receipt-row"><span>{t("Busy-time price ({x}×)", { x: ride.surge })}</span><span>+{taka(surgeAmt)}</span></div>}
      {ride.stopFee > 0 && <div className="receipt-row"><span>{plural(ride.stops.length, "extra stop")}</span><span>+{taka(ride.stopFee)}</span></div>}
      {ride.waitFee > 0 && <div className="receipt-row"><span>{t("Waiting time")}</span><span>+{taka(ride.waitFee)}</span></div>}
      {ride.overtimeFee > 0 && <div className="receipt-row"><span>{t("Extra time ({n} min)", { n: ride.overtimeMin })}</span><span>+{taka(ride.overtimeFee)}</span></div>}
      {ride.previousFee > 0 && <div className="receipt-row"><span>{t("Fee from a previous trip")}</span><span>+{taka(ride.previousFee)}</span></div>}
      {ride.toll > 0 && <div className="receipt-row"><span>{t("Expressway toll")}</span><span>+{taka(ride.toll)}</span></div>}
      {ride.plusDiscount > 0 && <div className="receipt-row" style={{ color: "var(--green)" }}><span>{t("Jatrify Plus")}</span><span>−{taka(ride.plusDiscount)}</span></div>}
      {ride.discount > 0 && <div className="receipt-row" style={{ color: "var(--green)" }}><span>{t("Promo")} {ride.promoCode}</span><span>−{taka(ride.discount)}</span></div>}
      {ride.creditUsed > 0 && <div className="receipt-row" style={{ color: "var(--green)" }}><span>{t("Jatrify credit")}</span><span>−{taka(ride.creditUsed)}</span></div>}
      <div className="receipt-row total"><span>{t("Total")}</span><span>{taka(ride.fare)}</span></div>
      {ride.billedTo && <div className="receipt-row"><span>{t("Billed to")}</span><span>{ride.billedTo}</span></div>}
      {ride.riderShare != null && <div className="receipt-row"><span>{t("Your share (split)")}</span><span>{taka(ride.riderShare)}</span></div>}
      {showTip && ride.tip > 0 && <div className="receipt-row"><span>{t("Tip for {name}", { name: ride.driverName?.split(" ")[0] })}</span><span>{taka(ride.tip)}</span></div>}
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
      toast.success(t("Saved as {name}", { name: label.trim() }), t("It'll show first when you search.")); onClose();
    } catch (err) { setError(err.message); }
    setBusy(false);
  };
  if (!user) return null;
  return (
    <Modal title={t("Save this place")} onClose={onClose} width={420}>
      <form className="stack" onSubmit={save}>
        <div className="panel small"><b>{place.name}</b><div className="tiny muted">{place.area}</div></div>
        <div className="chips">{["Home", "Work", "Gym", "University"].map((l) => <button type="button" key={l} className={`chip ${label === l ? "active" : ""}`} onClick={() => setLabel(l)}>{t(l)}</button>)}</div>
        <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t("Name, e.g. Mum's house")} maxLength={24} required aria-label={t("Place name")} />
        <FormError error={error} />
        <button className="btn btn-gold btn-lg" disabled={busy || !label.trim()}>{busy ? <Spinner /> : t("Save place")}</button>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// "Set on map": move the map under the pin, then confirm
// ---------------------------------------------------------------------------
function PickPanel({ pick, onConfirm, onCancel }) {
  const label = pick.target === "pickup" ? t("Set your pickup spot") : pick.target === "dropoff" ? t("Set your destination") : t("Set stop {n}", { n: pick.target + 1 });
  return (
    <div className="stack lg fade-in">
      <div>
        <h1 style={{ fontSize: 28 }}>{label}</h1>
        <p className="muted">{t("Drag the map so the pin sits exactly where you want. Zoom in for a precise spot.")}</p>
      </div>
      <div className="panel row" style={{ gap: 12, minHeight: 64 }}>
        <Icon name="pin" size={20} style={{ color: "var(--gold)", flexShrink: 0 }} />
        {pick.loading ? <span className="row small muted" style={{ gap: 8 }}><span className="spinner sm" />{t("Finding the address…")}</span> : pick.place ? (
          <div style={{ minWidth: 0 }}><div className="bold ellipsis">{pick.place.name}</div><div className="tiny muted ellipsis">{pick.place.area}</div></div>
        ) : <span className="small muted">{t("Move the map to choose a spot")}</span>}
      </div>
      {pick.outside && <FormError error={t("That spot is outside Dhaka. Move the pin inside the city.")} />}
      <div className="row">
        <button className="btn btn-gold btn-lg grow" disabled={!pick.place || pick.loading || pick.outside} onClick={onConfirm}>{t("Confirm this spot")}</button>
        <button className="btn btn-ghost btn-lg" onClick={onCancel}>{t("Cancel")}</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Planning: places, stops, time, ride type, payment, promo, credit
// ---------------------------------------------------------------------------
// Ride extras: who is riding, preferences, woman driver
function RideOptions({ mode, extra, setExtra, gender }) {
  const set = (k, v) => setExtra((x) => ({ ...x, [k]: v }));
  const togglePref = (k) => setExtra((x) => ({ ...x, prefs: { ...x.prefs, [k]: !x.prefs[k] } }));
  return (
    <div className="stack sm">
      {mode === "ride" && (
        <>
          <b>{t("Who's riding?")}</b>
          <div className="seg">
            <button type="button" className={!extra.forOther ? "on" : ""} onClick={() => set("forOther", false)}><Icon name="user" size={16} />{t("Me")}</button>
            <button type="button" className={extra.forOther ? "on" : ""} onClick={() => set("forOther", true)}><Icon name="users" size={16} />{t("Someone else")}</button>
          </div>
          {extra.forOther && (
            <div className="row wrap" style={{ gap: 8 }}>
              <input className="input grow" value={extra.pName} onChange={(e) => set("pName", e.target.value)} placeholder={t("Their name")} aria-label={t("Their name")} maxLength={40} />
              <input className="input grow" value={extra.pPhone} onChange={(e) => set("pPhone", e.target.value)} placeholder={t("Their mobile, e.g. 01712345678")} aria-label={t("Their mobile number")} inputMode="tel" maxLength={16} />
              <span className="tiny muted" style={{ width: "100%" }}>{t("The driver will call them, and you'll get the trip PIN to send them.")}</span>
            </div>
          )}
        </>
      )}
      <details className="prefs">
        <summary><Icon name="settings" size={16} />{t("Ride preferences")}{Object.values(extra.prefs).some(Boolean) || extra.womenOnly ? <span className="count-dot">{Object.values(extra.prefs).filter(Boolean).length + (extra.womenOnly ? 1 : 0)}</span> : null}</summary>
        <div className="chips" style={{ marginTop: 10 }}>
          {Object.entries(PREF_LABELS).map(([k, [label, icon]]) => (
            <button key={k} type="button" className={`chip ${extra.prefs[k] ? "active" : ""}`} onClick={() => togglePref(k)} aria-pressed={!!extra.prefs[k]}><Icon name={icon} size={13} />{t(label)}</button>
          ))}
        </div>
        {gender === "female" && (
          <label className="credit-toggle" style={{ marginTop: 10 }}>
            <input type="checkbox" checked={extra.womenOnly} onChange={(e) => set("womenOnly", e.target.checked)} />
            <Icon name="shield" size={18} />
            <span className="grow">{t("Woman driver only")} <span className="tiny muted">{t("It may take longer to find one.")}</span></span>
          </label>
        )}
      </details>
    </div>
  );
}

function ParcelForm({ parcel, setParcel }) {
  const set = (k) => (e) => setParcel((p) => ({ ...p, [k]: e.target.value }));
  return (
    <div className="stack sm">
      <b>{t("Who receives it?")}</b>
      <div className="row wrap" style={{ gap: 8 }}>
        <input className="input grow" value={parcel.recipientName} onChange={set("recipientName")} placeholder={t("Receiver's name")} aria-label={t("Receiver's name")} maxLength={40} />
        <input className="input grow" value={parcel.recipientPhone} onChange={set("recipientPhone")} placeholder={t("Receiver's mobile")} aria-label={t("Receiver's mobile")} inputMode="tel" maxLength={16} />
      </div>
      <input className="input" value={parcel.item} onChange={set("item")} placeholder={t("What are you sending? e.g. documents, a phone charger")} aria-label={t("What are you sending?")} maxLength={80} />
      <div className="chips">
        {[["small", "Small · fits in a bag"], ["medium", "Medium · up to a shoebox"]].map(([k, l]) => (
          <button key={k} type="button" className={`chip ${parcel.size === k ? "active" : ""}`} onClick={() => setParcel((p) => ({ ...p, size: k }))}>{t(l)}</button>
        ))}
      </div>
      <span className="tiny muted">{t("No cash, valuables, food that can spill, or anything illegal. The driver may refuse unsafe items.")}</span>
    </div>
  );
}

const MODES = [["ride", "car", "Ride"], ["rental", "hourglass", "Hourly"], ["parcel", "box", "Parcel"], ["intercity", "map", "Intercity"]];
const plusOn = (p) => !!(p && p.plusUntil && new Date(p.plusUntil).getTime() > Date.now());

// Choose a city for an intercity trip
function CityPicker({ city, setCity }) {
  const [cities, setCities] = useState([]);
  useEffect(() => { api("/intercity").then(setCities).catch(() => {}); }, []);
  return (
    <div className="stack sm">
      <b>{t("Where to?")}</b>
      <div className="city-grid">
        {cities.map((c) => (
          <button key={c.id} type="button" className={`city ${city === c.id ? "on" : ""}`} onClick={() => setCity(c.id)}>
            <b>{t(c.name)}</b><span className="tiny muted">{t("{km} km · about {h} h", { km: c.km, h: c.hours })}</span><span className="tiny">{t("from {amount}", { amount: taka(c.from) })}</span>
          </button>
        ))}
      </div>
      <span className="tiny muted">{t("Fixed price to the city centre, tolls included. Book at least 2 hours ahead.")}</span>
    </div>
  );
}

function Planner({ trip, setTrip, when, setWhen, quote, quoteState, refreshQuote, onBooked, recent, onPick, mode, setMode, hours, setHours, city, setCity, avoidTolls, setAvoidTolls }) {
  const { user, profile, emailVerified, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [type, setType] = useState("go");
  const [pay, setPay] = useState("cash");
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoCode, setPromoCode] = useState("");
  const [promo, setPromo] = useState(null);
  const [promoError, setPromoError] = useState("");
  const [useCredit, setUseCredit] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(null);
  const [upcoming, setUpcoming] = useState(0);
  const [extra, setExtra] = useState({ forOther: false, pName: "", pPhone: "", prefs: {}, womenOnly: false });
  const [parcel, setParcel] = useState({ recipientName: "", recipientPhone: "", item: "", size: "small" });
  const [groups, setGroups] = useState([]);
  const [groupId, setGroupId] = useState("");
  const [tripNote, setTripNote] = useState("");
  const isPlus = plusOn(profile);
  useEffect(() => {
    if (!user || !profile) return;
    api(`/groups?email=${enc(user.email)}`).then((g) => setGroups([
      ...g.owned.map((x) => ({ _id: x._id, type: x.type, name: x.name })),
      ...g.memberOf.filter((x) => x.status === "active").map((x) => ({ _id: x._id, type: x.type, name: x.name, limit: x.limit })),
    ])).catch(() => {});
  }, [user, profile]);
  const group = groups.find((g) => g._id === groupId);
  const saved = profile?.savedPlaces || [];
  const { pickup, dropoff, stops } = trip;
  const options = quote?.options || null;
  const selected = options?.find((o) => o.type === type);
  // Keep a valid ride type when switching between Ride, Hourly and Parcel
  useEffect(() => { if (options && options.length && !options.some((o) => o.type === type)) setType(options.find((o) => o.type === "go") ? "go" : options[0].type); }, [options]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!user || !profile) return;
    api(`/rides?rider=${enc(user.email)}&status=scheduled`).then((l) => setUpcoming(l.length)).catch(() => {});
  }, [user, profile]);

  // Re-check the promo whenever the fare it applies to changes
  useEffect(() => {
    if (!promo || !selected) return undefined;
    let alive = true;
    api(`/promos/check?code=${enc(promo.code)}&rider=${enc(user?.email || "")}&fare=${selected.fare - (isPlus ? selected.plusDiscount || 0 : 0)}`)
      .then((p) => alive && setPromo(p))
      .catch((err) => { if (alive) { setPromo(null); setPromoError(err.message); setPromoOpen(true); } });
    return () => { alive = false; };
  }, [selected?.fare]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyPromo = async (e) => {
    e.preventDefault(); setPromoError("");
    if (!selected) return;
    try { setPromo(await api(`/promos/check?code=${enc(promoCode)}&rider=${enc(user?.email || "")}&fare=${selected.fare - (isPlus ? selected.plusDiscount || 0 : 0)}`)); setPromoOpen(false); }
    catch (err) { setPromoError(err.message); }
  };

  const credit = profile?.credit || 0;
  const owed = profile?.owedFee || 0;
  const plusOff = isPlus && selected ? selected.plusDiscount || 0 : 0;
  const afterPromo = selected ? selected.fare - plusOff - (promo?.discount || 0) : 0;
  const creditApplied = useCredit ? Math.min(credit, afterPromo) : 0;
  const total = afterPromo - creditApplied + owed;
  const blocked = user && profile && (profile.suspended || !emailVerified);

  const missing = mode === "parcel" ? (!parcel.recipientName.trim() || !parcel.recipientPhone.trim() || !parcel.item.trim())
    : mode === "ride" && extra.forOther ? (!extra.pName.trim() || !extra.pPhone.trim()) : false;
  const request = async () => {
    const next = mode === "rental" ? `/ride?mode=rental&from=${enc(encodePlace(pickup))}` : `/ride?from=${enc(encodePlace(pickup))}&to=${enc(encodePlace(dropoff))}`;
    if (!user) { navigate(`/login?next=${enc(next)}`); return; }
    if (!profile) { navigate("/welcome"); return; }
    setBusy(true); setError("");
    try {
      const ride = await api("/rides", { method: "POST", body: {
        riderEmail: user.email, pickup, dropoff: ["rental", "intercity"].includes(mode) ? undefined : dropoff, stops: mode === "ride" ? stops : [], type, useCredit: creditApplied > 0,
        mode, hours: mode === "rental" ? hours : undefined, parcel: mode === "parcel" ? parcel : undefined, city: mode === "intercity" ? city : undefined, avoidTolls,
        paymentMethod: pay === "group" ? "group" : pay, groupId: pay === "group" ? groupId : undefined, tripNote: pay === "group" && group?.type === "business" ? tripNote : undefined,
        passenger: mode === "ride" && extra.forOther ? { name: extra.pName, phone: extra.pPhone } : undefined,
        prefs: mode === "parcel" ? undefined : extra.prefs, womenOnly: mode !== "parcel" && extra.womenOnly,
        promoCode: promo?.code, expectedFare: selected.fare, scheduledFor: when ? new Date(when).toISOString() : undefined,
      } });
      if (ride.status === "scheduled") toast.success(t("Ride scheduled"), whenLabel(ride.scheduledFor));
      else toast.success(t("Ride requested"), t("We're finding you a driver."));
      refreshProfile().catch(() => {});
      onBooked(ride);
    } catch (err) {
      if (err.code === "price_changed") { toast.info(t("Prices just changed"), t("Check the new fare, then request again.")); refreshQuote(); }
      else setError(err.message);
    }
    setBusy(false);
  };

  const setStop = (i, p) => setTrip((x) => ({ ...x, stops: x.stops.map((s, j) => (j === i ? p : s)) }));
  const isSaved = (p) => saved.some((s) => samePlace(s, p));

  return (
    <>
      <div>
        <h1>{mode === "rental" ? t("Hire a car by the hour") : mode === "parcel" ? t("Send a parcel") : mode === "intercity" ? t("Travel to another city") : t("Where to?")}</h1>
        <p className="muted" style={{ marginTop: 4 }}>{mode === "rental" ? t("A car and driver for 2, 4 or 8 hours. Go wherever you need.") : mode === "parcel" ? t("A Moto or Go driver picks it up and delivers it across Dhaka.") : mode === "intercity" ? t("A car and driver from your door in Dhaka to another city.") : t("Fixed prices across Dhaka. No bargaining.")}</p>
      </div>
      <div className="mode-tabs" role="tablist">
        {MODES.map(([k, icon, label]) => (
          <button key={k} type="button" role="tab" aria-selected={mode === k} className={mode === k ? "on" : ""} onClick={() => setMode(k)}><Icon name={icon} size={18} />{t(label)}</button>
        ))}
      </div>
      {upcoming > 0 && (
        <Link to="/dashboard/trips" className="panel row small" style={{ padding: "10px 14px" }}>
          <Icon name="calendar" size={18} style={{ color: "var(--gold)" }} /><span className="grow">{t("You have {n} upcoming ride(s)", { n: upcoming })}</span><Icon name="arrowRight" size={16} />
        </Link>
      )}

      <div className="trip-inputs">
        <PlaceInput kind="from" value={pickup} onChange={(p) => setTrip((x) => ({ ...x, pickup: p }))} placeholder={t("Pickup location")} exclude={dropoff} saved={saved} recent={recent} locate />
        {mode !== "rental" && stops.map((s, i) => (
          <PlaceInput key={i} kind="stop" label={i + 1} value={s} onChange={(p) => setStop(i, p)} placeholder={t("Stop {n}", { n: i + 1 })} saved={saved} recent={recent}
            onRemove={() => setTrip((x) => ({ ...x, stops: x.stops.filter((_, j) => j !== i) }))} />
        ))}
        {!["rental", "intercity"].includes(mode) && <PlaceInput kind="to" value={dropoff} onChange={(p) => setTrip((x) => ({ ...x, dropoff: p }))} placeholder={mode === "parcel" ? t("Deliver to") : t("Where to?")} exclude={pickup} saved={saved} recent={recent} />}
      </div>
      <div className="row between wrap" style={{ marginTop: -8, gap: 6 }}>
        <div className="row wrap" style={{ gap: 14 }}>
          <button type="button" className="link-btn" onClick={() => onPick("pickup")}><Icon name="crosshair" size={16} />{t("Pickup on map")}</button>
          {!["rental", "intercity"].includes(mode) && <button type="button" className="link-btn" onClick={() => onPick("dropoff")}><Icon name="crosshair" size={16} />{t("Destination on map")}</button>}
          {mode === "ride" && stops.length < 2 && <button type="button" className="link-btn" onClick={() => setTrip((x) => ({ ...x, stops: [...x.stops, null] }))}><Icon name="plus" size={16} />{t("Add a stop")}</button>}
        </div>
        {!["rental", "intercity"].includes(mode) && user && profile && dropoff && !isSaved(dropoff) && (
          <button type="button" className="link-btn" onClick={() => setSaving(dropoff)}><Icon name="star" size={15} />{t("Save destination")}</button>
        )}
      </div>

      {mode === "rental" && (
        <div className="stack sm">
          <b>{t("How long?")}</b>
          <div className="chips">
            {[2, 4, 8].map((h) => <button key={h} type="button" className={`chip ${hours === h ? "active" : ""}`} onClick={() => setHours(h)}>{t("{n} hours", { n: h })}</button>)}
          </div>
          <span className="tiny muted">{t("Extra time is charged by the minute at 25% more than the hourly rate.")}</span>
        </div>
      )}
      {mode === "parcel" && <ParcelForm parcel={parcel} setParcel={setParcel} />}
      {mode === "intercity" && <CityPicker city={city} setCity={setCity} />}
      {mode !== "parcel" && <RideOptions mode={mode} extra={extra} setExtra={setExtra} gender={profile?.gender} />}

      <div className="stack sm">
        <div className="seg" role="tablist">
          <button type="button" className={!when ? "on" : ""} onClick={() => setWhen(null)} disabled={mode === "intercity"}><Icon name="bolt" size={16} />{t("Now")}</button>
          <button type="button" className={when ? "on" : ""} onClick={() => setWhen(when || defaultSchedule())}><Icon name="calendar" size={16} />{t("Schedule")}</button>
        </div>
        {when && (
          <div className="field">
            <input className="input" type="datetime-local" value={when} aria-label={t("Pickup time")}
              min={toLocalInput(new Date(Date.now() + (mode === "intercity" ? 125 : 20) * 60000))} max={toLocalInput(new Date(Date.now() + 7 * 864e5))}
              onChange={(e) => setWhen(e.target.value)} />
            <span className="tiny muted">{t("We'll look for a driver 10 minutes before. Cancel free until then.")}</span>
          </div>
        )}
      </div>

      {quoteState.error && <FormError error={quoteState.error} />}
      {!options && !quoteState.error && (
        quoteState.loading ? <div className="stack sm">{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 66 }} />)}</div> : (
          <div className="panel stack sm">
            <div className="row"><Icon name="info" size={18} style={{ color: "var(--gold)" }} /><b>{t("Choose where you're going")}</b></div>
            <p className="small muted">{t("Search any address, landmark or area in Dhaka, or set it on the map. Prices are fixed before you ride.")}</p>
          </div>
        )
      )}

      {options && (
        <>
          <div className="row between">
            <b>{t("Choose a ride")}</b>
            <span className="small muted">{mode === "rental" ? t("{n} hours with a driver", { n: hours }) : <>{num(quote.km)} {t("km")}{quote.route.source === "road" ? ` ${t("by road")}` : ""}{stops.length ? ` · ${plural(stops.length, "stop")}` : ""}</>}</span>
          </div>
          <div className={`stack sm ${quoteState.loading ? "dim" : ""}`}>
            {options.map((o) => {
              const rt = rideTypes.find((r) => r.id === o.type);
              const none = o.available === 0;
              return (
                <button key={o.type} type="button" className={`option ${type === o.type ? "selected" : ""} ${none ? "unavailable" : ""}`} onClick={() => setType(o.type)}>
                  <div className="art"><VehicleArt type={o.type} /></div>
                  <div className="grow">
                    <div className="row" style={{ gap: 8 }}><b>{t(rt.short)}</b><span className="tiny muted row" style={{ gap: 3 }}><Icon name="user" size={12} />{num(o.seats)}</span>
                      {o.surge > 1 && <span className="surge"><Icon name="bolt" size={11} />{num(o.surge)}×</span>}</div>
                    <div className="tiny muted">
                      {mode === "rental" ? t("{rate} an hour", { rate: taka(o.perHour) }) : t("{n} min trip", { n: o.minutes })} · {o.available == null ? t(rt.blurb) : none ? t("No drivers nearby right now") : t("{n} nearby", { n: o.available })}
                    </div>
                  </div>
                  <div className="price">{isPlus && o.plusDiscount ? <><s className="was">{taka(o.fare)}</s>{taka(o.fare - o.plusDiscount)}</> : taka(o.fare)}</div>
                </button>
              );
            })}
          </div>
          {selected?.surge > 1 && (
            <div className="panel tiny text-2 row" style={{ gap: 8, padding: "10px 12px" }}>
              <Icon name="bolt" size={16} style={{ color: "var(--amber)", flexShrink: 0 }} />
              <span><b>{t(selected.surgeReason)}.</b> {t("{name} fares are {x}× right now to bring more drivers out. The price you see is the price you pay.", { name: selected.name, x: selected.surge })}</span>
            </div>
          )}

          {(quote.tolls?.length > 0 || avoidTolls) && mode !== "intercity" && (
            <div className="panel tiny text-2 stack sm" style={{ padding: "10px 12px" }}>
              {quote.tolls?.length > 0 ? (
                <span className="row" style={{ gap: 8 }}><Icon name="ticket" size={16} style={{ color: "var(--gold)", flexShrink: 0 }} />
                  {t("This route uses the {road}. Cars pay the {fee} toll in the fare; Moto and CNG take normal roads.", { road: t(quote.tolls[0].name), fee: taka(quote.tolls[0].fee) })}</span>
              ) : <span>{t("Showing a route without toll roads.")}</span>}
              <label className="row" style={{ gap: 8, cursor: "pointer" }}><input type="checkbox" checked={avoidTolls} onChange={(e) => setAvoidTolls(e.target.checked)} />{t("Avoid toll roads")}</label>
            </div>
          )}
          {isPlus ? (
            <div className="plus-strip"><Icon name="gem" size={16} />{t("Jatrify Plus: no busy-time prices and {pct}% off", { pct: 10 })}</div>
          ) : user && profile && selected?.surge > 1 && (
            <Link to="/dashboard/plus" className="plus-strip muted-strip"><Icon name="gem" size={16} />{t("Skip busy-time prices with Jatrify Plus")}<Icon name="arrowRight" size={14} /></Link>
          )}

          <div className="stack sm">
            <b>{t("Payment")}</b>
            <div className="pay-toggle">
              <button type="button" className={`pay-opt ${pay === "cash" ? "selected" : ""}`} onClick={() => setPay("cash")}>
                <span className="logo" style={{ background: "#1f3d2b", color: "#34d399" }}><Icon name="cash" size={18} /></span>{t("Cash")}
              </button>
              <button type="button" className={`pay-opt ${pay === "bkash" ? "selected" : ""}`} onClick={() => setPay("bkash")}>
                <span className="logo" style={{ background: "#e2136e", color: "#fff" }}>b</span>bKash
              </button>
              {groups.map((g) => (
                <button key={g._id} type="button" className={`pay-opt ${pay === "group" && groupId === g._id ? "selected" : ""}`} onClick={() => { setPay("group"); setGroupId(g._id); }}>
                  <span className="logo" style={{ background: "var(--surface-3)", color: "var(--gold)" }}><Icon name={g.type === "family" ? "users" : "building"} size={17} /></span><span className="ellipsis">{g.name}</span>
                </button>
              ))}
            </div>
            {pay === "group" && group?.type === "business" && (
              <input className="input" value={tripNote} onChange={(e) => setTripNote(e.target.value)} placeholder={t("Trip purpose for the report, e.g. client meeting")} aria-label={t("Trip purpose")} maxLength={80} />
            )}
            {pay === "group" && group?.type === "family" && <span className="tiny muted">{group.limit ? t("Paid by your family account. Monthly limit: {amount}.", { amount: taka(group.limit) }) : t("Paid by your family account.")}</span>}
            {pay === "bkash" && <span className="tiny muted">{t("With bKash you can split the fare with friends during the trip.")}</span>}
          </div>

          {credit > 0 && (
            <label className="credit-toggle">
              <input type="checkbox" checked={useCredit} onChange={(e) => setUseCredit(e.target.checked)} />
              <Icon name="gift" size={18} />
              <span className="grow">{t("Use my Jatrify credit")} <span className="tiny muted">({taka(credit)})</span></span>
              {creditApplied > 0 && <b style={{ color: "var(--green)" }}>−{taka(creditApplied)}</b>}
            </label>
          )}

          {promo ? (
            <div className="promo-applied">
              <Icon name="tag" size={18} />
              <div className="grow"><b>{promo.code}</b> <span className="tiny muted">· {promo.description}</span></div>
              <b style={{ color: "var(--green)" }}>−{taka(promo.discount)}</b>
              <button type="button" className="icon-btn sm" aria-label={t("Remove promo")} onClick={() => { setPromo(null); setPromoCode(""); }}><Icon name="close" size={16} /></button>
            </div>
          ) : promoOpen ? (
            <form className="stack sm" onSubmit={applyPromo}>
              <div className="row">
                <input className="input mono grow" value={promoCode} onChange={(e) => setPromoCode(e.target.value.toUpperCase())} placeholder={t("PROMO CODE")} maxLength={16} aria-label={t("Promo code")} autoFocus />
                <button className="btn btn-outline" disabled={!promoCode.trim()}>{t("Apply")}</button>
              </div>
              <FormError error={promoError} />
            </form>
          ) : (
            <button type="button" className="link-btn" style={{ alignSelf: "flex-start" }} onClick={() => setPromoOpen(true)}><Icon name="tag" size={16} />{t("Add a promo code")}</button>
          )}

          {owed > 0 && (
            <div className="panel tiny text-2 row" style={{ gap: 8, padding: "10px 12px", borderColor: "rgba(251,191,36,.35)" }}>
              <Icon name="info" size={16} style={{ color: "var(--amber)", flexShrink: 0 }} />
              <span>{t("A {fee} fee from a previous cancelled trip is added to this fare.", { fee: taka(owed) })}</span>
            </div>
          )}

          <div className="ride-cta stack sm">
            <FormError error={error} />
            {blocked && <p className="tiny center" style={{ color: "var(--amber)" }}>{profile.suspended ? t("Your account is suspended, so you can't book rides.") : t("Verify your email to book. Check the banner at the top.")}</p>}
            {missing && <p className="tiny center muted">{mode === "parcel" ? t("Add the receiver's name, mobile and what you're sending.") : t("Add the name and mobile number of the person riding.")}</p>}
            <button className="btn btn-gold btn-lg btn-block" onClick={request} disabled={busy || !selected || quoteState.loading || blocked || missing}>
              {busy ? <Spinner /> : <>{when ? t("Schedule") : t("Request")} {selected?.name} · {total !== selected?.fare && <s className="was">{taka(selected.fare)}</s>}{selected && taka(total)}</>}
            </button>
            {!user && <p className="tiny muted center">{t("You'll be asked to log in before the ride is booked.")}</p>}
          </div>
        </>
      )}
      {saving && <SavePlace place={saving} onClose={() => setSaving(null)} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Tracking: finding a driver → on the way → arrived → on trip → pay → rate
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
            {stats?.rating ? `${num(stats.rating)} · ${plural(stats.trips, "trip")}` : t("New driver")}
          </div>
          {stats?.badges?.length > 0 && <div style={{ marginTop: 6 }}><Badges badges={stats.badges} small /></div>}
        </div>
        {ride.driverPhone && <a className="icon-btn" href={`tel:${ride.driverPhone}`} aria-label={t("Call driver")}><Icon name="phone" /></a>}
      </div>
      <div className="row between" style={{ background: "var(--surface-2)", borderRadius: 14, padding: "10px 12px" }}>
        <div>
          <div className="bold">{ride.vehicle?.model}</div>
          <div className="tiny muted">{ride.vehicle?.color} · {ride.typeName}</div>
        </div>
        <span className="plate">{ride.vehicle?.plate}</span>
      </div>
      {live && <div className="tiny row live-note"><span className="live-dot" />{t("Live location from your driver's phone")}</div>}
    </div>
  );
}

function WaitTimer({ arrivedAt }) {
  useTick(1000, true);
  const secs = (Date.now() - new Date(arrivedAt).getTime()) / 1000;
  const freeLeft = FREE_WAIT * 60 - secs;
  const fee = waitFeeSoFar(arrivedAt);
  return (
    <div className={`wait-timer ${freeLeft <= 0 ? "late" : ""}`}>
      <Icon name="timer" size={22} />
      {freeLeft > 0 ? (
        <div><b>{mmss(freeLeft)}</b> <span className="small">{t("of free waiting left")}</span></div>
      ) : (
        <div><b>{t("Waiting fee {fee} so far", { fee: taka(fee) })}</b><div className="tiny">{t("৳3 a minute after {n} free minutes, up to ৳60.", { n: FREE_WAIT })}</div></div>
      )}
    </div>
  );
}

function Timeline({ ride }) {
  const status = ride.status;
  const steps = [["requested", t("Request sent")], ["accepted", t("Driver assigned")], ["arrived", t("Driver arrived")], ["ongoing", t("On the trip")], ["completed", t("Arrived")]];
  const at = status === "accepted" && ride.arrivedAt ? "arrived" : status;
  const idx = steps.findIndex((s) => s[0] === at);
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
      <RouteMini pickup={ride.pickup.name} dropoff={destLabel(ride)} stops={(ride.stops || []).map((s) => s.name)} />
      <hr className="divider" />
      <div className="row between small">
        <span className="muted">{ride.typeName} · {ride.mode === "rental" ? t("{n} hours", { n: ride.hours }) : `${num(ride.km)} ${t("km")}`}{ride.surge > 1 ? ` · ${num(ride.surge)}×` : ""}</span>
        <span className="bold">{ride.fare < ride.gross && <s className="was">{taka(ride.gross)}</s>}{taka(ride.fare)} · {ride.group ? ride.group.name : ride.paymentMethod === "bkash" ? "bKash" : t("Cash")}</span>
      </div>
    </div>
  );
}

// Split the fare with other Jatrify users (bKash trips)
const SPLIT_STATUS = { invited: ["amber", "Invited"], accepted: ["green", "Joined"], declined: ["gray", "Declined"], expired: ["gray", "No answer"] };
function SplitPanel({ ride, setRide }) {
  const { user } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [friend, setFriend] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const split = ride.split || [];
  const joined = split.filter((p) => p.status === "accepted").length;
  const invite = async (e) => {
    e.preventDefault(); setBusy(true); setError("");
    try { setRide(await api(`/rides/${ride._id}/split`, { method: "POST", body: { riderEmail: user.email, inviteEmail: friend } })); setFriend(""); toast.success(t("Invite sent")); }
    catch (err) { setError(err.message); }
    setBusy(false);
  };
  return (
    <div className="card tight stack sm">
      <div className="row between">
        <b className="row" style={{ gap: 8 }}><Icon name="split" size={16} style={{ color: "var(--gold)" }} />{t("Split the fare")}</b>
        {joined > 0 && <span className="tiny muted">{t("{n} people pay about {share} each", { n: joined + 1, share: taka(Math.round(ride.fare / (joined + 1))) })}</span>}
      </div>
      {split.map((p) => {
        const [tone, label] = SPLIT_STATUS[p.status] || ["gray", p.status];
        return <div key={p.email} className="row between small"><span>{p.name}</span><span className={`badge ${tone}`}>{t(label)}</span></div>;
      })}
      {split.filter((p) => p.status !== "declined").length < 3 && (open ? (
        <form className="stack sm" onSubmit={invite}>
          <div className="row">
            <input className="input grow" type="email" value={friend} onChange={(e) => setFriend(e.target.value)} placeholder={t("Friend's Jatrify email")} aria-label={t("Friend's Jatrify email")} required />
            <button className="btn btn-gold" disabled={busy}>{busy ? <Spinner /> : t("Invite")}</button>
          </div>
          <FormError error={error} />
        </form>
      ) : (
        <button type="button" className="link-btn" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}><Icon name="plus" size={16} />{t("Invite a friend to split")}</button>
      ))}
      <span className="tiny muted">{t("Friends who accept pay an equal share with bKash after the trip.")}</span>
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
  const [compliments, setCompliments] = useState([]);
  const first = ride.driverName?.split(" ")[0];
  const due = ride.riderShare != null ? ride.riderShare : ride.fare;
  const sharers = (ride.split || []).filter((p) => p.status === "accepted");

  const pay = async (e) => {
    e.preventDefault(); setBusy(true); setError("");
    try { setRide(await api(`/rides/${ride._id}/pay`, { method: "PATCH", body: { riderEmail: user.email, transactionId: txn } })); toast.success(t("Payment received"), t("Thanks for riding with Jatrify.")); }
    catch (err) { setError(err.message); }
    setBusy(false);
  };
  const rate = async () => {
    setBusy(true); setError("");
    try {
      await api(`/rides/${ride._id}/rate`, { method: "PATCH", body: { riderEmail: user.email, rating, comment, tip, compliments: rating >= 4 ? compliments : [] } });
      setRated(true); setRide({ ...ride, rating, tip });
      toast.success(tip ? t("Thanks! {name} will see your {tip} tip.", { name: first, tip: taka(tip) }) : t("Thanks for the feedback!"));
    } catch (err) { setError(err.message); }
    setBusy(false);
  };

  return (
    <div className="stack lg fade-in">
      <div className="stack sm">
        <span className="badge green" style={{ alignSelf: "flex-start" }}><span className="dot" />{t("You've arrived")}</span>
        <h1>{ride.dropoff.name}</h1>
        <p className="small muted">{t("Driven by {name}", { name: ride.driverName })} · {ride.vehicle?.plate}</p>
      </div>
      <FareBreakdown ride={ride} />
      {sharers.length > 0 && (
        <div className="card tight stack sm">
          <b className="small">{t("Split with")}</b>
          {sharers.map((p) => <div key={p.email} className="row between small"><span>{p.name} · {taka(p.share)}</span><span className={`badge ${p.paid ? "green" : "amber"}`}>{p.paid ? t("Paid") : t("Not paid yet")}</span></div>)}
        </div>
      )}

      {!ride.paid ? (
        <form className="stack" onSubmit={pay}>
          <b>{t("Pay {amount} with bKash", { amount: taka(due) })}</b>
          <div className="panel small text-2">
            {t("Send {amount} with bKash and enter the Transaction ID from the confirmation SMS.", { amount: taka(due) })}
            <div className="tiny muted" style={{ marginTop: 6 }}>{t("Demo project: no real money moves. Any 8–12 letters and numbers work, e.g. 9A7B6C5D4E.")}</div>
          </div>
          <input className="input mono" placeholder={t("Transaction ID")} value={txn} onChange={(e) => setTxn(e.target.value.toUpperCase())} maxLength={12} aria-label={t("Transaction ID")} />
          <FormError error={error} />
          <button className="btn btn-gold btn-lg" disabled={busy || txn.length < 8}>{busy ? <Spinner /> : t("Confirm payment")}</button>
        </form>
      ) : !rated ? (
        <div className="stack">
          <div className="row"><Icon name="checkCircle" style={{ color: "var(--green)" }} size={20} /><span>{ride.group ? t("Paid by {name}", { name: ride.group.name }) : ride.paymentMethod === "cash" ? t("Paid in cash to your driver") : `${t("Paid with bKash")} · ${ride.transactionId}`}</span></div>
          <b style={{ marginTop: 6 }}>{t("How was your ride with {name}?", { name: first })}</b>
          <Stars value={rating} onChange={setRating} />
          {rating >= 4 && (
            <div className="chips">
              {COMPLIMENTS.map(([k, label, icon]) => (
                <button key={k} type="button" className={`chip ${compliments.includes(k) ? "active" : ""}`} aria-pressed={compliments.includes(k)}
                  onClick={() => setCompliments((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]))}><Icon name={icon} size={13} />{t(label)}</button>
              ))}
            </div>
          )}
          <textarea className="textarea" placeholder={t("Anything to add? (optional)")} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={300} />
          <div className="stack sm">
            <b className="small">{t("Add a tip for {name}?", { name: first })}</b>
            <div className="chips">
              {[0, 20, 50, 100].map((x) => <button key={x} type="button" className={`chip ${tip === x ? "active" : ""}`} onClick={() => setTip(x)}>{x ? taka(x) : t("No tip")}</button>)}
            </div>
            {tip > 0 && <span className="tiny muted">{t("100% goes to {name}. Hand it over in cash or send it by bKash.", { name: first })}</span>}
          </div>
          <FormError error={error} />
          <div className="row">
            <button className="btn btn-gold btn-lg grow" onClick={rate} disabled={busy}>{busy ? <Spinner /> : t("Submit rating")}</button>
            <button className="btn btn-ghost btn-lg" onClick={onDone}>{t("Skip")}</button>
          </div>
        </div>
      ) : (
        <div className="stack">
          <div className="row"><Icon name="checkCircle" style={{ color: "var(--green)" }} size={20} /><span>{t("All done. Thanks for riding with Jatrify!")}</span></div>
          <DriverChoice ride={ride} rating={ride.rating || rating} />
          <button className="btn btn-gold btn-lg" onClick={onDone}>{t("Book another ride")}</button>
          <Link className="link small center" to={`/dashboard/help?ride=${ride._id}`}>{t("Left something in the car or need help?")}</Link>
        </div>
      )}
    </div>
  );
}

// The 4-digit code the driver needs to start the trip
function PinCard({ ride }) {
  const toast = useToast();
  const digits = ride.pin.split("");
  const sendPin = async () => {
    const text = t("Your Jatrify driver {name} ({plate}) is coming. Tell them this PIN when you get in: {pin}", { name: ride.driverName, plate: ride.vehicle?.plate, pin: ride.pin });
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); toast.success(t("Copied"), t("Paste it to {name}.", { name: ride.passenger.name })); }
    } catch { /* closed */ }
  };
  return (
    <div className="card tight pin-card">
      <div className="grow">
        <b className="row" style={{ gap: 8 }}><Icon name="key" size={16} style={{ color: "var(--gold)" }} />{t("Trip PIN")}</b>
        <div className="tiny muted">{ride.mode === "parcel" ? t("Give it to the driver when they collect the parcel.") : ride.passenger ? t("Send it to {name}. The driver asks for it before starting.", { name: ride.passenger.name }) : t("Tell your driver when you get in. It makes sure you're in the right car.")}</div>
      </div>
      <div className="pin-digits" aria-label={t("Trip PIN {pin}", { pin: ride.pin })}>{digits.map((d, i) => <span key={i}>{num(d)}</span>)}</div>
      {ride.passenger && <button className="btn btn-outline btn-sm" onClick={sendPin}><Icon name="send" size={14} />{t("Send")}</button>}
    </div>
  );
}

// RideCheck: the car stopped for a long time or left the route
function RideCheck({ ride, setRide }) {
  const { user } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const answer = async (ok) => {
    setBusy(true);
    try { setRide(await api(`/rides/${ride._id}/check`, { method: "PATCH", body: { email: user.email, ok } })); toast[ok ? "success" : "info"](ok ? t("Thanks for letting us know") : t("Our safety team has been alerted"), ok ? "" : t("Call 999 if you're in danger.")); }
    catch (err) { toast.error(t("Couldn't send"), err.message); }
    setBusy(false);
  };
  return (
    <div className="card ridecheck" role="alert">
      <b className="row" style={{ gap: 8 }}><Icon name="shield" size={18} />{t("Is everything OK?")}</b>
      <p className="small">{ride.check.kind === "stopped" ? t("Your car hasn't moved for a while.") : t("Your car is away from the planned route.")} {t("If something's wrong, we'll alert our safety team right away.")}</p>
      <div className="row wrap">
        <button className="btn btn-gold grow" disabled={busy} onClick={() => answer(true)}>{t("I'm OK")}</button>
        <button className="btn btn-danger grow" disabled={busy} onClick={() => answer(false)}>{t("Get help")}</button>
        <a className="btn btn-ghost" href="tel:999">{t("Call 999")}</a>
      </div>
    </div>
  );
}

// Trips are shared automatically with trusted contacts who have an email; phone-only contacts get a one-tap message.
function TrustedShare({ ride }) {
  const { profile } = useAuth();
  const contacts = (profile?.trustedContacts || []).filter((c) => c.phone);
  if (!ride.sharedWith?.length && !contacts.length) return null;
  const link = `${window.location.origin}/trip/${ride.shareToken}`;
  const msg = encodeURIComponent(t("I'm on a Jatrify trip from {from} to {to}. Follow it live: {link}", { from: ride.pickup.name, to: destLabel(ride), link }));
  const wa = (p) => `https://wa.me/${p.replace(/^\+?(880|0)/, "880")}?text=${msg}`;
  return (
    <div className="card tight stack sm">
      {ride.sharedWith?.length > 0 && <div className="small row" style={{ gap: 8 }}><Icon name="checkCircle" size={16} style={{ color: "var(--green)" }} />{t("Shared live with {names}", { names: ride.sharedWith.join(", ") })}</div>}
      {contacts.length > 0 && (
        <div className="row wrap" style={{ gap: 8 }}>
          {contacts.map((c) => <a key={c.phone} className="btn btn-dark btn-sm" href={wa(c.phone)} target="_blank" rel="noreferrer"><Icon name="share" size={14} />{t("Send to {name}", { name: c.name })}</a>)}
        </div>
      )}
    </div>
  );
}

function RiderRentalClock({ ride }) {
  useTick(15000, true);
  const used = minutesSince(ride.startedAt);
  const over = used - ride.hours * 60;
  const fmt = (m) => (m >= 60 ? t("{h} h {m} min", { h: Math.floor(m / 60), m: Math.floor(m % 60) }) : t("{m} min", { m: Math.floor(m) }));
  return (
    <>
      <h1>{t("{used} of {n} hours", { used: fmt(used), n: ride.hours })}</h1>
      <div className="progress"><div style={{ width: `${Math.min(100, Math.round((used / (ride.hours * 60)) * 100))}%` }} /></div>
      {over > 0 && <p className="tiny" style={{ color: "var(--amber)" }}>{t("Extra time: {m} min, charged at {rate} a minute.", { m: Math.ceil(over), rate: taka(Math.round((ride.perHour / 60) * 1.25)) })}</p>}
    </>
  );
}

// After rating: keep a great driver, or never get a bad one again
function DriverChoice({ ride, rating }) {
  const { user, profile, refreshProfile } = useAuth();
  const toast = useToast();
  const [done, setDone] = useState(false);
  if (!ride.driverEmail || done) return null;
  const first = ride.driverName.split(" ")[0];
  const fav = (profile?.favouriteDrivers || []).includes(ride.driverEmail);
  const blocked = (profile?.blockedDrivers || []).includes(ride.driverEmail);
  const save = async (list) => {
    try { await api(`/users/${enc(user.email)}/drivers`, { method: "POST", body: { target: ride.driverEmail, list, on: true } }); await refreshProfile(); setDone(true);
      toast.success(list === "favourite" ? t("{name} added to your favourite drivers", { name: first }) : t("You won't be matched with {name} again", { name: first })); }
    catch (err) { toast.error(t("Couldn't save"), err.message); }
  };
  if (rating >= 5 && !fav) return <button className="btn btn-outline" onClick={() => save("favourite")}><Icon name="heart" size={16} />{t("Add {name} to favourite drivers", { name: first })}</button>;
  if (rating && rating <= 2 && !blocked) return <button className="btn btn-outline" onClick={() => save("blocked")}><Icon name="ban" size={16} />{t("Don't match me with {name} again", { name: first })}</button>;
  return null;
}

function Tracker({ ride, setRide, onDone }) {
  const { user, refreshProfile } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const active = ["requested", "accepted", "ongoing"].includes(ride.status);

  usePoll(async () => {
    try {
      const fresh = await api(`/rides/${ride._id}`);
      if (fresh.status !== ride.status) {
        if (fresh.status === "accepted") toast.success(t("Driver found!"), t("{name} is on the way.", { name: fresh.driverName }));
        if (fresh.status === "ongoing") toast.info(t("Trip started"), t("Heading to {place}.", { place: fresh.dropoff.name }));
        if (fresh.status === "completed") toast.success(t("You've arrived"), fresh.paid ? t("Paid in cash to your driver.") : t("Please complete your bKash payment."));
        if (fresh.status === "requested" && ride.status === "accepted") toast.info(t("Finding another driver"), t("Your driver couldn't make it."));
        if (fresh.status === "cancelled" && fresh.cancelledBy !== "rider") { toast.error(fresh.cancelledBy === "system" ? t("No driver found") : t("Ride cancelled"), fresh.cancelReason); refreshProfile().catch(() => {}); }
      } else if (fresh.arrivedAt && !ride.arrivedAt) toast.success(t("Your driver has arrived"), `${fresh.vehicle?.model} · ${fresh.vehicle?.plate}`);
      setRide(fresh);
    } catch { /* keep last known state */ }
  }, 4000, active, [ride._id, ride.status, !!ride.arrivedAt]);

  const cancel = async (reason) => {
    setBusy(true);
    try { setRide(await api(`/rides/${ride._id}/cancel`, { method: "PATCH", body: { email: user.email, reason } })); toast.info(t("Ride cancelled")); refreshProfile().catch(() => {}); }
    catch (err) { toast.error(t("Couldn't cancel"), err.message); }
    setBusy(false);
  };

  if (ride.status === "completed") return <PayAndRate ride={ride} setRide={setRide} onDone={onDone} />;

  if (ride.status === "cancelled") {
    return (
      <div className="stack lg fade-in">
        <span className="badge red" style={{ alignSelf: "flex-start" }}><span className="dot" />{t("Cancelled")}</span>
        <h1>{ride.cancelledBy === "system" ? t("No driver available") : ride.cancelledBy === "driver" ? t("Your driver cancelled") : t("Ride cancelled")}</h1>
        {ride.cancelReason && <p className="muted">{ride.cancelReason}</p>}
        <TripSummary ride={ride} />
        <button className="btn btn-gold btn-lg" onClick={onDone}>{t("Book another ride")}</button>
      </div>
    );
  }

  const st = carState(ride);
  const waited = minutesSince(ride.requestedAt || ride.createdAt);
  const arrived = ride.status === "accepted" && ride.arrivedAt;

  return (
    <div className="stack lg fade-in">
      {ride.status === "requested" && (
        <div className="searching">
          <div className="radar"><span /><span /><span /><div className="core"><Icon name="car" /></div></div>
          <h1 style={{ fontSize: 26 }}>{t("Finding your driver")}</h1>
          <p className="muted small">{t("Sending your request to nearby {type} drivers…", { type: ride.typeName })}</p>
          {waited > 2 && <p className="tiny" style={{ color: "var(--amber)" }}>{t("Drivers are busy right now. Keep waiting or try another ride type.")}</p>}
        </div>
      )}
      {ride.check && ride.check.open && <RideCheck ride={ride} setRide={setRide} />}
      {ride.status === "accepted" && !arrived && ride.queued && (
        <div className="stack sm">
          <span className="badge gold" style={{ alignSelf: "flex-start" }}><Icon name="clock" size={13} />{t("Driver assigned")}</span>
          <h1>{t("About {n} min", { n: ride.pickupEta })}</h1>
          <p className="muted">{t("{name} is finishing a trip nearby and comes to you straight after.", { name: ride.driverName.split(" ")[0] })}</p>
        </div>
      )}
      {ride.status === "accepted" && !arrived && !ride.queued && (
        <div className="stack sm">
          <span className="badge gold" style={{ alignSelf: "flex-start" }}><span className="dot" />{t("Driver on the way")}</span>
          <h1>{t("Arriving in {n} min", { n: st.eta })}</h1>
          <p className="muted">{ride.mode === "parcel" ? t("Have the parcel ready at") : t("Meet your driver at")} <b className="text-2">{ride.pickup.name}</b>.</p>
        </div>
      )}
      {arrived && (
        <div className="stack sm">
          <span className="badge green" style={{ alignSelf: "flex-start" }}><span className="dot" />{t("Driver has arrived")}</span>
          <h1>{t("Your driver is here")}</h1>
          <p className="muted">{t("Look for the {color} {model}, number plate {plate}.", { color: ride.vehicle?.color || "", model: ride.vehicle?.model, plate: ride.vehicle?.plate })}</p>
          <WaitTimer arrivedAt={ride.arrivedAt} />
        </div>
      )}
      {ride.status === "ongoing" && (
        <div className="stack sm">
          <span className="badge green" style={{ alignSelf: "flex-start" }}><span className="dot" />{t("On trip")}</span>
          {ride.mode === "rental" ? <RiderRentalClock ride={ride} /> : (
            <>
              <h1>{ride.mode === "parcel" ? t("Parcel arriving in {n} min", { n: st.eta }) : t("{n} min to {place}", { n: st.eta, place: ride.dropoff.name })}</h1>
              <div className="progress"><div style={{ width: `${Math.round((st.progress || 0) * 100)}%` }} /></div>
            </>
          )}
        </div>
      )}

      {ride.status === "accepted" && ride.pin && <PinCard ride={ride} />}
      {ride.driverName && <DriverInfo ride={ride} live={st.live} />}
      {["accepted", "ongoing"].includes(ride.status) && (
        <div className="row tools-row">
          <CallButton ride={ride} me="rider" email={user.email} block />
          <ChatButton ride={ride} me="rider" email={user.email} block />
          <ShareButton ride={ride} block />
          <SafetyButton ride={ride} me="rider" email={user.email} block />
        </div>
      )}
      {["accepted", "ongoing"].includes(ride.status) && <TrustedShare ride={ride} />}
      <TripExtras ride={ride} viewer="rider" />
      {["accepted", "ongoing"].includes(ride.status) && ride.paymentMethod === "bkash" && <SplitPanel ride={ride} setRide={setRide} />}
      <TripSummary ride={ride} />
      <div className="card tight"><Timeline ride={ride} /></div>
      {["requested", "accepted"].includes(ride.status) && (
        <>
          <button className="btn btn-danger btn-block" onClick={() => setConfirm(true)} disabled={busy}>{busy ? <Spinner /> : t("Cancel ride")}</button>
          {ride.status === "accepted" && !ride.cancelFeeNow && <p className="tiny muted center" style={{ marginTop: -8 }}>{t("Free to cancel for 3 minutes after a driver accepts.")}</p>}
        </>
      )}
      {confirm && (
        <CancelDialog role="rider" title={ride.cancelFeeNow > 0 ? t("Cancel and pay {fee}?", { fee: taka(ride.cancelFeeNow) }) : t("Cancel this ride?")} onClose={() => setConfirm(false)}
          note={ride.cancelFeeNow > 0 ? (ride.arrivedAt ? t("Your driver is already waiting for you. A {fee} fee will be added to your next trip.", { fee: taka(ride.cancelFeeNow) }) : t("Your driver has been on the way for a while. A {fee} fee will be added to your next trip.", { fee: taka(ride.cancelFeeNow) })) : null}
          onConfirm={cancel} />
      )}
    </div>
  );
}

function ScheduledDone({ ride, onDone }) {
  return (
    <div className="stack lg fade-in">
      <span className="badge gold" style={{ alignSelf: "flex-start" }}><Icon name="calendar" size={13} />{t("Scheduled")}</span>
      <h1>{t("Booked for {when}", { when: whenLabel(ride.scheduledFor) })}</h1>
      <p className="muted">{t("We'll start finding your driver 10 minutes before pickup. You can cancel for free until then from your trips.")}</p>
      <TripSummary ride={ride} />
      <div className="row">
        <button className="btn btn-gold btn-lg grow" onClick={onDone}>{t("Done")}</button>
        <Link className="btn btn-ghost btn-lg" to="/dashboard/trips">{t("Upcoming rides")}</Link>
      </div>
    </div>
  );
}

// Last few places the rider went to, for quick picking
function recentPlaces(rides) {
  const out = [];
  for (const r of rides) {
    if (r.status !== "completed") continue;
    for (const p of [r.dropoff, r.pickup]) {
      if (p && !out.some((o) => samePlace(o, p) || o.name === p.name)) out.push({ ...p, label: p.name });
      if (out.length >= 4) return out;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
export default function Ride() {
  useTitle(t("Book a ride"));
  const { user, profile, loading } = useAuth();
  const loc = useLocation();
  const navigate = useNavigate();
  const [trip, setTrip] = useState(() => {
    const params = new URLSearchParams(loc.search);
    return { pickup: decodePlace(params.get("from")), dropoff: decodePlace(params.get("to")), stops: [] };
  });
  const [when, setWhen] = useState(null);
  const [mode, setMode] = useState(() => { const m = new URLSearchParams(loc.search).get("mode"); return ["rental", "parcel", "intercity"].includes(m) ? m : "ride"; });
  const [hours, setHours] = useState(4);
  const [city, setCity] = useState("chattogram");
  const [avoidTolls, setAvoidTolls] = useState(false);
  const [quote, setQuote] = useState(null);
  const [quoteState, setQuoteState] = useState({ loading: false, error: "" });
  const [quoteKey, setQuoteKey] = useState(0);
  const [ride, setRide] = useState(null);
  const [scheduled, setScheduled] = useState(null);
  const [checking, setChecking] = useState(true);
  const [nearby, setNearby] = useState([]);
  const [recent, setRecent] = useState([]);
  const [pick, setPick] = useState(null);
  const geoTimer = useRef(null);
  const tracking = !!ride && ["accepted", "ongoing"].includes(ride.status);
  useTick(3000, tracking); // move the car between polls

  useEffect(() => {
    if (loading) return;
    if (!user || !profile) { setChecking(false); return; }
    api(`/rides/active?rider=${enc(user.email)}`).then((r) => r && setRide(r)).catch(() => {}).finally(() => setChecking(false));
    api(`/rides?rider=${enc(user.email)}`).then((l) => setRecent(recentPlaces(l))).catch(() => {});
  }, [user, profile, loading]);

  // Keep the URL shareable: /ride?from=…&to=…
  useEffect(() => {
    if (ride) return;
    const q = new URLSearchParams();
    if (mode !== "ride") q.set("mode", mode);
    if (trip.pickup) q.set("from", encodePlace(trip.pickup));
    if (trip.dropoff && !["rental", "intercity"].includes(mode)) q.set("to", encodePlace(trip.dropoff));
    const next = `/ride${q.toString() ? `?${q}` : ""}`;
    if (next !== loc.pathname + loc.search) navigate(next, { replace: true });
  }, [trip.pickup, trip.dropoff, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Prices and road route from the server
  const ready = ["rental", "intercity"].includes(mode) ? !!trip.pickup : trip.pickup && trip.dropoff && (mode === "parcel" || trip.stops.every(Boolean));
  // Intercity trips are booked ahead: start with a time 3 hours from now
  useEffect(() => { if (mode === "intercity" && (!when || new Date(when).getTime() < Date.now() + 2 * 3600 * 1000)) setWhen(defaultSchedule(180)); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ready || ride) { setQuote(null); setQuoteState({ loading: false, error: "" }); return undefined; }
    let alive = true;
    setQuoteState({ loading: true, error: "" });
    const tm = setTimeout(() => {
      api("/quote", { method: "POST", body: { mode, hours, city, avoidTolls, plus: plusOn(profile), pickup: trip.pickup, dropoff: ["rental", "intercity"].includes(mode) ? undefined : trip.dropoff, stops: mode === "ride" ? trip.stops : [], scheduledFor: when ? new Date(when).toISOString() : undefined } })
        .then((q) => { if (alive) { setQuote(q); setQuoteState({ loading: false, error: "" }); } })
        .catch((err) => { if (alive) { setQuote(null); setQuoteState({ loading: false, error: err.message }); } });
    }, 250);
    return () => { alive = false; clearTimeout(tm); };
  }, [ready, trip, when, ride, quoteKey, mode, hours, city, avoidTolls, profile && profile.plusUntil]);

  // Cars around the pickup point
  usePoll(async () => {
    try { setNearby(await api(`/drivers/nearby?lat=${trip.pickup.lat}&lng=${trip.pickup.lng}`)); } catch { setNearby([]); }
  }, 15000, !ride && !!trip.pickup, [trip.pickup && trip.pickup.lat, trip.pickup && trip.pickup.lng]);

  // "Set on map"
  const startPick = (target) => {
    const current = typeof target === "number" ? trip.stops[target] : trip[target];
    const start = current || trip.pickup || trip.dropoff || DHAKA.center;
    setPick({ target, start: { lat: start.lat, lng: start.lng }, place: current || null, loading: !current, outside: false });
    if (!current) movePick(start);
  };
  const movePick = (c) => {
    setPick((p) => p && { ...p, loading: true, outside: !inDhaka(c) });
    clearTimeout(geoTimer.current);
    geoTimer.current = setTimeout(async () => {
      const place = await describePoint(Math.round(c.lat * 1e6) / 1e6, Math.round(c.lng * 1e6) / 1e6);
      setPick((p) => p && { ...p, place, loading: false, outside: !inDhaka(c) });
    }, 450);
  };
  const confirmPick = () => {
    const { target, place } = pick;
    if (typeof target === "number") setTrip((x) => ({ ...x, stops: x.stops.map((s, i) => (i === target ? place : s)) }));
    else setTrip((x) => ({ ...x, [target]: place }));
    setPick(null);
  };

  const map = useMemo(() => {
    if (pick) return { points: [], path: null, progress: null, approach: false, cars: nearby };
    if (ride) {
      const st = carState(ride);
      if (ride.mode === "rental") return { points: tripPoints({ pickup: ride.pickup }, st.car), path: null, progress: null, approach: ride.status === "accepted" && !ride.arrivedAt, cars: [] };
      return { points: tripPoints(ride, st.car), path: routePath(ride), progress: st.progress, approach: ride.status === "accepted" && !ride.arrivedAt, cars: [] };
    }
    const shown = mode === "rental" ? { pickup: trip.pickup } : mode === "intercity" ? { pickup: trip.pickup, dropoff: quote?.dropoff || null, stops: [] } : mode === "parcel" ? { ...trip, stops: [] } : trip;
    return { points: tripPoints(shown), path: mode === "rental" ? null : quote?.route?.coords || null, progress: null, approach: false, cars: trip.pickup ? nearby : [] };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip, quote, nearby, ride, mode, pick && pick.target, tracking && Math.floor(Date.now() / 3000)]);

  const reset = () => { setRide(null); setScheduled(null); setTrip({ pickup: null, dropoff: null, stops: [] }); setWhen(null); };

  return (
    <div className="ride-page">
      <aside className="ride-side">
        {checking ? <div className="page-loading" style={{ minHeight: 200 }}><Spinner lg /></div>
          : scheduled ? <ScheduledDone ride={scheduled} onDone={reset} />
            : ride ? <Tracker ride={ride} setRide={setRide} onDone={reset} />
              : (
                <>
                  {pick && <PickPanel pick={pick} onConfirm={confirmPick} onCancel={() => setPick(null)} />}
                  {/* The planner stays mounted while picking so its choices aren't lost */}
                  <div className="stack lg" style={pick ? { display: "none" } : undefined}>
                    <Planner trip={trip} setTrip={setTrip} when={when} setWhen={setWhen} quote={quote} quoteState={quoteState} recent={recent} onPick={startPick}
                      mode={mode} setMode={setMode} hours={hours} setHours={setHours} city={city} setCity={setCity} avoidTolls={avoidTolls} setAvoidTolls={setAvoidTolls}
                      refreshQuote={() => setQuoteKey((k) => k + 1)} onBooked={(r) => (r.status === "scheduled" ? setScheduled(r) : setRide(r))} />
                  </div>
                </>
              )}
        {!ride && !scheduled && !checking && !pick && user && profile && (
          <Link to="/dashboard/trips" className="link small center" style={{ marginTop: "auto" }}>{t("View your past trips")}</Link>
        )}
      </aside>
      <div className="ride-map">
        <MapView key={pick ? `pick-${pick.target}` : "trip"} points={map.points} path={map.path} route={!pick && !map.path && !["rental", "intercity"].includes(mode) && !ride && !!trip.pickup && !!trip.dropoff} progress={map.progress}
          cars={map.cars} approach={map.approach} padding={110} interactive pick={pick ? { start: pick.start, onMove: movePick } : null} />
        {!ride && !pick && trip.pickup && nearby.length > 0 && !trip.dropoff && (
          <div className="map-chip"><Icon name="car" size={16} />{t("{n} drivers near your pickup", { n: nearby.length })}</div>
        )}
        {pick && <div className="map-chip"><Icon name="crosshair" size={16} />{t("Drag the map to move the pin")}</div>}
      </div>
    </div>
  );
}
