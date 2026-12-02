import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../components/Icons";
import { Avatar, Confirm, Empty, FormError, Modal, PageLoading, RouteMini, Spinner, Stars, Stat, Status, useToast } from "../../components/ui";
import { useAuth } from "../../auth/AuthProvider";
import { api, enc } from "../../lib/api";
import { dateTime, plural, taka } from "../../lib/format";
import useTitle from "../../hooks/useTitle";
import { FareBreakdown, whenLabel } from "../Ride";
import { PageHead } from "./DashboardLayout";

function RateModal({ ride, onClose, onDone }) {
  const { user } = useAuth();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [tip, setTip] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal title={`Rate your trip with ${ride.driverName?.split(" ")[0] || "your driver"}`} onClose={onClose}>
      <div className="stack">
        <RouteMini pickup={ride.pickup.name} dropoff={ride.dropoff.name} />
        <Stars value={rating} onChange={setRating} />
        <textarea className="textarea" placeholder="Anything to add? (optional)" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={300} />
        <div className="chips">{[0, 20, 50, 100].map((t) => <button key={t} type="button" className={`chip ${tip === t ? "active" : ""}`} onClick={() => setTip(t)}>{t ? `Tip ${taka(t)}` : "No tip"}</button>)}</div>
        <FormError error={error} />
        <button className="btn btn-gold btn-lg" disabled={busy} onClick={async () => {
          setBusy(true); setError("");
          try { await api(`/rides/${ride._id}/rate`, { method: "PATCH", body: { riderEmail: user.email, rating, comment, tip } }); onDone(); onClose(); }
          catch (err) { setError(err.message); }
          setBusy(false);
        }}>{busy ? <Spinner /> : "Submit rating"}</button>
      </div>
    </Modal>
  );
}

function ReceiptModal({ ride, onClose }) {
  return (
    <Modal title="Trip receipt" onClose={onClose} width={460}>
      <div className="stack">
        <div className="small muted">{dateTime(ride.completedAt || ride.createdAt)} · {ride.paymentMethod === "bkash" ? `bKash ${ride.transactionId || ""}` : "Cash"}</div>
        <div className="panel"><RouteMini pickup={ride.pickup.name} dropoff={ride.dropoff.name} stops={(ride.stops || []).map((s) => s.name)} /></div>
        <FareBreakdown ride={ride} />
        {ride.driverName && <div className="small muted">Driver: {ride.driverName} · {ride.vehicle?.model} {ride.vehicle?.plate}</div>}
      </div>
    </Modal>
  );
}

// A rider's trips (every role can book rides, so every role has this page)
export default function Trips() {
  useTitle("My trips");
  const { user } = useAuth();
  const toast = useToast();
  const [rides, setRides] = useState(null);
  const [stats, setStats] = useState(null);
  const [error, setError] = useState("");
  const [rating, setRating] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [cancelling, setCancelling] = useState(null);

  const load = useCallback(() => {
    api(`/stats/rider/${enc(user.email)}`).then(setStats).catch(() => {});
    return api(`/rides?rider=${enc(user.email)}`).then(setRides).catch((e) => setError(e.message));
  }, [user.email]);
  useEffect(() => { load(); }, [load]);

  if (!rides && !error) return <PageLoading />;
  const active = rides?.find((r) => ["requested", "accepted", "ongoing"].includes(r.status) || (r.status === "completed" && !r.paid));
  const upcoming = (rides || []).filter((r) => r.status === "scheduled").sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
  const history = (rides || []).filter((r) => r.status !== "scheduled");

  return (
    <>
      <PageHead title="My trips" sub={stats ? `${plural(stats.trips, "completed trip")} · ${taka(stats.spent)} spent` : "Your rides will show up here."}>
        <Link to="/ride" className="btn btn-gold"><Icon name="plus" />Book a ride</Link>
      </PageHead>
      <FormError error={error} />

      {stats && stats.trips > 0 && (
        <div className="grid three" style={{ marginBottom: 22 }}>
          <Stat label="Your rider rating" value={stats.rating ? `${stats.rating} ★` : "New"} icon="star" accent hint={stats.ratingCount ? `from ${plural(stats.ratingCount, "driver rating")}` : "Drivers rate you after each trip"} />
          <Stat label="Spent on rides" value={taka(stats.spent)} icon="wallet" />
          <Stat label="Saved with promos" value={taka(stats.saved)} icon="tag" />
        </div>
      )}

      {active && (
        <Link to="/ride" className="card row" style={{ marginBottom: 20, borderColor: "rgba(245,197,66,.4)", background: "linear-gradient(150deg, rgba(245,197,66,.12), rgba(245,197,66,.02))" }}>
          <span className="icon-btn" style={{ background: "var(--gold)", color: "var(--gold-ink)", border: 0 }}><Icon name="car" /></span>
          <div className="grow">
            <div className="bold">{active.status === "completed" ? "Payment due for your last trip" : "You have a ride in progress"}</div>
            <div className="small muted ellipsis">{active.pickup.name} → {active.dropoff.name}</div>
          </div>
          <Status status={active.status === "completed" ? "unpaid" : active.status} />
          <Icon name="arrowRight" size={18} />
        </Link>
      )}

      {upcoming.length > 0 && (
        <div className="stack" style={{ marginBottom: 26 }}>
          <h3 style={{ fontSize: 18 }}>Upcoming</h3>
          <div className="grid two">
            {upcoming.map((r) => (
              <div key={r._id} className="card stack sm">
                <div className="row between">
                  <div className="row" style={{ gap: 8 }}><Icon name="calendar" size={18} style={{ color: "var(--gold)" }} /><b>{whenLabel(r.scheduledFor)}</b></div>
                  <span className="small bold">{taka(r.fare)}</span>
                </div>
                <RouteMini pickup={r.pickup.name} dropoff={r.dropoff.name} stops={(r.stops || []).map((s) => s.name)} />
                <div className="row between">
                  <span className="tiny muted">{r.typeName} · {r.paymentMethod === "bkash" ? "bKash" : "Cash"} · driver search starts 10 min before</span>
                  <button className="btn btn-ghost btn-sm" onClick={() => setCancelling(r)}>Cancel</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {history.length === 0 ? (
        upcoming.length === 0 && (
          <Empty icon="route" title="No trips yet" action={<Link to="/ride" className="btn btn-gold">Book your first ride</Link>}>
            Book a ride and it will appear here with its receipt and rating.
          </Empty>
        )
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>When</th><th>Trip</th><th>Driver</th><th>Fare</th><th>Status</th><th>Rating</th></tr></thead>
            <tbody>
              {history.map((r) => (
                <tr key={r._id}>
                  <td className="small muted" style={{ whiteSpace: "nowrap" }}>{dateTime(r.createdAt)}</td>
                  <td style={{ minWidth: 220 }}><RouteMini pickup={r.pickup.name} dropoff={r.dropoff.name} stops={(r.stops || []).map((s) => s.name)} /><div className="tiny muted" style={{ marginTop: 4 }}>{r.typeName} · {r.km} km</div></td>
                  <td>{r.driverName ? <div className="row" style={{ gap: 8 }}><Avatar name={r.driverName} photo={r.driverPhoto} size="sm" /><span className="small">{r.driverName}</span></div> : <span className="muted small">—</span>}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <b>{taka(r.fare)}</b>
                    <div className="tiny muted">{r.paymentMethod === "bkash" ? "bKash" : "Cash"}{r.promoCode ? ` · ${r.promoCode}` : ""}{r.tip ? ` · +${taka(r.tip)} tip` : ""}</div>
                    {r.status === "completed" && <button className="link-btn tiny" style={{ fontSize: 12 }} onClick={() => setReceipt(r)}>Receipt</button>}
                  </td>
                  <td><Status status={r.status === "completed" && !r.paid ? "unpaid" : r.status} /></td>
                  <td>
                    {r.rating ? <Stars value={r.rating} size={14} />
                      : r.status === "completed" && r.paid ? <button className="btn btn-dark btn-sm" onClick={() => setRating(r)}>Rate</button>
                        : <span className="muted small">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rating && <RateModal ride={rating} onClose={() => setRating(null)} onDone={() => { toast.success("Thanks for the feedback!"); load(); }} />}
      {receipt && <ReceiptModal ride={receipt} onClose={() => setReceipt(null)} />}
      {cancelling && (
        <Confirm title="Cancel this scheduled ride?" danger confirmLabel="Cancel ride" onClose={() => setCancelling(null)}
          message={`${whenLabel(cancelling.scheduledFor)} · ${cancelling.pickup.name} → ${cancelling.dropoff.name}. There's no fee for cancelling.`}
          onConfirm={async () => {
            try { await api(`/rides/${cancelling._id}/cancel`, { method: "PATCH", body: { email: user.email } }); toast.info("Scheduled ride cancelled"); load(); }
            catch (err) { toast.error("Couldn't cancel", err.message); }
          }} />
      )}
    </>
  );
}
