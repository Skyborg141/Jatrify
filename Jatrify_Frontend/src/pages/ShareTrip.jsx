import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import Icon from "../components/Icons";
import MapView from "../components/MapView";
import { RouteMini, Spinner } from "../components/ui";
import { api } from "../lib/api";
import { carState, routePath, tripPoints } from "../lib/trip";
import usePoll from "../hooks/usePoll";
import useTitle from "../hooks/useTitle";
import { t } from "../lib/i18n";
import { destLabel } from "../components/TripBits";

const HEAD = {
  scheduled: ["gold", "Scheduled ride"],
  requested: ["gold", "Looking for a driver"],
  accepted: ["gold", "Driver on the way to pickup"],
  ongoing: ["green", "On the trip"],
  completed: ["green", "Arrived safely"],
  cancelled: ["red", "Trip cancelled"],
};

// Public page for a shared trip link. Shows first names, the vehicle and live progress only.
export default function ShareTrip() {
  const { token } = useParams();
  const [trip, setTrip] = useState(null);
  const [error, setError] = useState("");
  const [, tick] = useState(0);
  useTitle(trip ? `${trip.riderName}'s trip` : "Shared trip");

  const live = trip && ["scheduled", "requested", "accepted", "ongoing"].includes(trip.status);
  usePoll(async () => {
    try { setTrip(await api(`/share/${token}`)); setError(""); } catch (err) { setError(err.message); }
  }, 5000, !trip || live, [token]);
  useEffect(() => {
    if (!live) return undefined;
    const id = setInterval(() => tick((t) => t + 1), 3000);
    return () => clearInterval(id);
  }, [live]);

  const st = trip ? carState(trip) : null;
  const map = useMemo(() => (trip ? { points: tripPoints(trip, st.car), path: routePath(trip) } : null), [trip, st && st.car && st.car.lat, st && st.progress]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!trip) {
    return (
      <div className="page-loading" style={{ minHeight: "70vh" }}>
        {error ? (
          <div className="stack center" style={{ maxWidth: 360 }}>
            <Icon name="alert" size={36} style={{ color: "var(--amber)", margin: "0 auto" }} />
            <h2>{t("Trip not found")}</h2><p className="muted">{error}</p>
            <Link className="btn btn-gold" to="/">{t("Go to Jatrify")}</Link>
          </div>
        ) : <Spinner lg />}
      </div>
    );
  }

  const [tone, title] = HEAD[trip.status] || ["gray", trip.status];
  return (
    <div className="ride-page share-page">
      <aside className="ride-side">
        <div className="stack sm">
          <span className="eyebrow">{t("Shared trip")}</span>
          <h1 style={{ fontSize: 26 }}>{trip.riderName}'s ride to {destLabel(trip)}</h1>
          <span className={`badge ${tone}`} style={{ alignSelf: "flex-start" }}><span className="dot" />{title}</span>
        </div>
        {trip.status === "accepted" && <div className="panel"><b style={{ fontSize: 20 }}>{st.eta} min</b><div className="small muted">until the driver reaches {trip.pickup.name}</div></div>}
        {trip.status === "ongoing" && (
          <div className="panel stack sm">
            <div><b style={{ fontSize: 20 }}>{st.eta} min</b><span className="small muted"> to {destLabel(trip)}</span></div>
            <div className="progress"><div style={{ width: `${Math.round((st.progress || 0) * 100)}%` }} /></div>
          </div>
        )}
        {trip.vehicle && (
          <div className="card tight stack sm">
            <div className="row between">
              <div><div className="bold">{trip.driverName}</div><div className="tiny muted">{trip.vehicle.color} {trip.vehicle.model} · {trip.typeName}</div></div>
              <span className="plate">{trip.vehicle.plate}</span>
            </div>
            {st.live && <div className="tiny row live-note"><span className="live-dot" />{t("Live location")}</div>}
          </div>
        )}
        <div className="panel"><RouteMini pickup={trip.pickup.name} dropoff={destLabel(trip)} stops={(trip.stops || []).map((s) => s.name)} /></div>
        <div className="panel small text-2 row" style={{ gap: 10, alignItems: "flex-start" }}>
          <Icon name="shield" size={18} style={{ color: "var(--gold)", flexShrink: 0, marginTop: 2 }} />
          <span>{t("If you think {name} is in danger, call 999 (Bangladesh emergency).", { name: trip.riderName })} <a className="link" href="tel:999">{t("Call 999")}</a></span>
        </div>
        <p className="tiny muted" style={{ marginTop: "auto" }}>{t("This page updates by itself. Shared from")} <Link className="link" to="/">Jatrify</Link>.</p>
      </aside>
      <div className="ride-map">
        <MapView points={map.points} path={map.path} progress={st.progress} approach={trip.status === "accepted"} padding={100} />
      </div>
    </div>
  );
}
