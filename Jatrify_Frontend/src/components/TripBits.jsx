import { useState } from "react";
import Icon from "./Icons";
import { Modal, Spinner } from "./ui";
import { num, t } from "../lib/i18n";

// Small labels shared by the rider's and driver's trip screens
export const PREF_LABELS = { quiet: ["Quiet ride", "message"], ac: ["AC on", "sparkle"], luggage: ["Extra luggage", "briefcase"], pet: ["Travelling with a pet", "heart"] };

export function ModeBadge({ ride }) {
  if (ride.mode === "rental") return <span className="badge gold"><Icon name="hourglass" size={12} />{t("Rental · {n} h", { n: ride.hours })}</span>;
  if (ride.mode === "parcel") return <span className="badge blue"><Icon name="box" size={12} />{t("Parcel")}</span>;
  if (ride.mode === "intercity") return <span className="badge green"><Icon name="map" size={12} />{t("Intercity · {city}", { city: t(ride.cityName || "") })}</span>;
  return null;
}

export function PrefChips({ prefs }) {
  const on = Object.keys(prefs || {}).filter((k) => prefs[k] && PREF_LABELS[k]);
  if (!on.length) return null;
  return (
    <div className="chips">
      {on.map((k) => <span key={k} className="chip static"><Icon name={PREF_LABELS[k][1]} size={13} />{t(PREF_LABELS[k][0])}</span>)}
    </div>
  );
}

// Who to meet / who receives the parcel, and the rider's wishes
export function TripExtras({ ride, viewer }) {
  const rows = [];
  if (ride.passenger) rows.push(
    <div key="p" className="info-row"><span>{viewer === "driver" ? t("Pick up") : t("Who's riding")}</span>
      <span className="row" style={{ gap: 8 }}><b>{ride.passenger.name}</b>{viewer === "driver" && <a className="link" href={`tel:${ride.passenger.phone}`}>{ride.passenger.phone}</a>}</span></div>,
  );
  if (ride.parcel) rows.push(
    <div key="r" className="info-row"><span>{t("Deliver to")}</span>
      <span className="row" style={{ gap: 8 }}><b>{ride.parcel.recipientName}</b>{viewer === "driver" && <a className="link" href={`tel:${ride.parcel.recipientPhone}`}>{ride.parcel.recipientPhone}</a>}</span></div>,
    <div key="i" className="info-row"><span>{t("Item")}</span><span>{ride.parcel.item} · {ride.parcel.size === "medium" ? t("Medium") : t("Small")}</span></div>,
  );
  if (ride.mode === "rental") rows.push(<div key="h" className="info-row"><span>{t("Booked time")}</span><span>{t("{n} hours · {rate}/hour", { n: ride.hours, rate: `৳${num(ride.perHour)}` })}</span></div>);
  if (ride.womenOnly) rows.push(<div key="w" className="info-row"><span>{t("Driver")}</span><span>{t("Woman driver requested")}</span></div>);
  const hasPrefs = Object.keys(ride.prefs || {}).some((k) => ride.prefs[k] && PREF_LABELS[k]);
  const chips = hasPrefs ? <PrefChips prefs={ride.prefs} /> : null;
  if (!rows.length && !chips) return null;
  return (
    <div className="panel stack sm">
      {rows.length > 0 && <div>{rows}</div>}
      {chips}
    </div>
  );
}

export const destLabel = (ride) => (ride.mode === "rental" ? t("{n}-hour rental", { n: ride.hours }) : ride.dropoff.name);

// Compliments riders can give after a 4 or 5 star trip (same list as the server)
export const COMPLIMENTS = [["conversation", "Great conversation", "message"], ["clean", "Clean car", "sparkle"], ["safe", "Safe driving", "shield"], ["navigation", "Knows the city", "navigation"], ["music", "Great music", "mic"], ["extra_mile", "Went the extra mile", "heart"]];
export function Badges({ badges, small }) {
  if (!badges || !badges.length) return null;
  const icon = (id) => (COMPLIMENTS.find((c) => c[0] === id) || [])[2] || "star";
  return (
    <div className="chips">
      {badges.map((b) => <span key={b.id} className={`chip static badge-chip ${small ? "sm" : ""}`}><Icon name={icon(b.id)} size={12} />{t(b.label)}{b.count > 1 ? ` ×${num(b.count)}` : ""}</span>)}
    </div>
  );
}

// Asking why a trip is being cancelled (rider or driver), with the fee if there is one
const REASONS = {
  rider: [["changed_plans", "My plans changed"], ["driver_far", "Driver is too far away"], ["waited_long", "Waited too long"], ["wrong_details", "Wrong pickup or destination"], ["other_ride", "Found another ride"], ["driver_asked", "Driver asked me to cancel"], ["other", "Something else"]],
  driver: [["rider_unreachable", "Couldn't reach the rider"], ["too_far", "Pickup is too far"], ["vehicle_problem", "Problem with my vehicle"], ["unsafe", "I felt unsafe"], ["rider_asked", "Rider asked me to cancel"], ["other", "Something else"]],
};
export function CancelDialog({ role, title, note, onClose, onConfirm }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title || t("Cancel this trip?")} onClose={onClose} width={460}>
      <div className="stack">
        <b className="small">{t("Why are you cancelling?")}</b>
        <div className="reason-list">
          {REASONS[role].map(([k, label]) => (
            <button key={k} type="button" className={`reason ${reason === k ? "on" : ""}`} onClick={() => setReason(k)} aria-pressed={reason === k}>{t(label)}</button>
          ))}
        </div>
        {note && <div className="panel small text-2" style={{ borderColor: "rgba(251,191,36,.4)" }}>{note}</div>}
        <div className="row">
          <button className="btn btn-danger btn-lg grow" disabled={!reason || busy} onClick={async () => { setBusy(true); await onConfirm(reason); setBusy(false); onClose(); }}>{busy ? <Spinner /> : t("Cancel trip")}</button>
          <button className="btn btn-ghost btn-lg" onClick={onClose}>{t("Go back")}</button>
        </div>
      </div>
    </Modal>
  );
}
