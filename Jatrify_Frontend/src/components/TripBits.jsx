import Icon from "./Icons";
import { num, t } from "../lib/i18n";

// Small labels shared by the rider's and driver's trip screens
export const PREF_LABELS = { quiet: ["Quiet ride", "message"], ac: ["AC on", "sparkle"], luggage: ["Extra luggage", "briefcase"], pet: ["Travelling with a pet", "heart"] };

export function ModeBadge({ ride }) {
  if (ride.mode === "rental") return <span className="badge gold"><Icon name="hourglass" size={12} />{t("Rental · {n} h", { n: ride.hours })}</span>;
  if (ride.mode === "parcel") return <span className="badge blue"><Icon name="box" size={12} />{t("Parcel")}</span>;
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
  const chips = <PrefChips prefs={ride.prefs} />;
  if (!rows.length && !chips) return null;
  return (
    <div className="panel stack sm">
      {rows.length > 0 && <div>{rows}</div>}
      {chips}
    </div>
  );
}

export const destLabel = (ride) => (ride.mode === "rental" ? t("{n}-hour rental", { n: ride.hours }) : ride.dropoff.name);
