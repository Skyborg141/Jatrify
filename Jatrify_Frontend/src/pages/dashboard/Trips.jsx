import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../components/Icons";
import { Avatar, Confirm, Empty, FormError, Modal, PageLoading, RouteMini, Spinner, Stars, Stat, Status, useToast } from "../../components/ui";
import { useAuth } from "../../auth/AuthProvider";
import { api, enc } from "../../lib/api";
import { dateTime, plural, taka } from "../../lib/format";
import { num, t } from "../../lib/i18n";
import usePoll from "../../hooks/usePoll";
import useTitle from "../../hooks/useTitle";
import { FareBreakdown, whenLabel } from "../Ride";
import { PageHead } from "./DashboardLayout";
import { ModeBadge, destLabel } from "../../components/TripBits";

function RateModal({ ride, onClose, onDone }) {
  const { user } = useAuth();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [tip, setTip] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal title={t("Rate your trip with {name}", { name: ride.driverName?.split(" ")[0] || t("your driver") })} onClose={onClose}>
      <div className="stack">
        <RouteMini pickup={ride.pickup.name} dropoff={destLabel(ride)} />
        <Stars value={rating} onChange={setRating} />
        <textarea className="textarea" placeholder={t("Anything to add? (optional)")} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={300} />
        <div className="chips">{[0, 20, 50, 100].map((x) => <button key={x} type="button" className={`chip ${tip === x ? "active" : ""}`} onClick={() => setTip(x)}>{x ? t("Tip {amount}", { amount: taka(x) }) : t("No tip")}</button>)}</div>
        <FormError error={error} />
        <button className="btn btn-gold btn-lg" disabled={busy} onClick={async () => {
          setBusy(true); setError("");
          try { await api(`/rides/${ride._id}/rate`, { method: "PATCH", body: { riderEmail: user.email, rating, comment, tip } }); onDone(); onClose(); }
          catch (err) { setError(err.message); }
          setBusy(false);
        }}>{busy ? <Spinner /> : t("Submit rating")}</button>
      </div>
    </Modal>
  );
}

function ReceiptModal({ ride, onClose }) {
  return (
    <Modal title={t("Trip receipt")} onClose={onClose} width={460}>
      <div className="stack">
        <div className="small muted">{dateTime(ride.completedAt || ride.createdAt)} · {ride.paymentMethod === "bkash" ? `bKash ${ride.transactionId || ""}` : t("Cash")}</div>
        <div className="panel"><RouteMini pickup={ride.pickup.name} dropoff={destLabel(ride)} stops={(ride.stops || []).map((s) => s.name)} /></div>
        <FareBreakdown ride={ride} />
        {ride.driverName && <div className="small muted">{t("Driver")}: {ride.driverName} · {ride.vehicle?.model} {ride.vehicle?.plate}</div>}
        {ride.receiptSentAt && <div className="tiny muted row" style={{ gap: 6 }}><Icon name="mail" size={14} />{t("A copy was emailed to you.")}</div>}
        <Link className="link small" to={`/dashboard/help?ride=${ride._id}`}>{t("Get help with this trip")}</Link>
      </div>
    </Modal>
  );
}

// Tip a driver after the trip (once, within 7 days)
function TipLater({ ride, onClose, onDone }) {
  const { user } = useAuth();
  const [tip, setTip] = useState(50);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const first = ride.driverName?.split(" ")[0];
  return (
    <Modal title={t("Add a tip for {name}?", { name: first })} onClose={onClose} width={420}>
      <div className="stack">
        <p className="small muted">{ride.pickup.name} → {destLabel(ride)} · {dateTime(ride.createdAt)}</p>
        <div className="chips">{[20, 50, 100, 200].map((x) => <button key={x} type="button" className={`chip ${tip === x ? "active" : ""}`} onClick={() => setTip(x)}>{taka(x)}</button>)}</div>
        <span className="tiny muted">{t("100% goes to {name}. Hand it over in cash or send it by bKash.", { name: first })}</span>
        <FormError error={error} />
        <button className="btn btn-gold btn-lg" disabled={busy} onClick={async () => {
          setBusy(true); setError("");
          try { await api(`/rides/${ride._id}/tip`, { method: "PATCH", body: { riderEmail: user.email, tip } }); onDone(tip); }
          catch (err) { setError(err.message); }
          setBusy(false);
        }}>{busy ? <Spinner /> : t("Send {amount} tip", { amount: taka(tip) })}</button>
      </div>
    </Modal>
  );
}

// Rides other people invited you to split (bKash)
function Splits({ onChanged }) {
  const { user } = useAuth();
  const toast = useToast();
  const [list, setList] = useState([]);
  const [paying, setPaying] = useState(null);
  const [txn, setTxn] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => api(`/splits?email=${enc(user.email)}`).then(setList).catch(() => {}), [user.email]);
  usePoll(load, 10000, true, [load]);
  const mine = (r) => (r.split || []).find((p) => p.email === user.email) || {};
  const invites = list.filter((r) => mine(r).status === "invited" && ["accepted", "ongoing"].includes(r.status));
  const toPay = list.filter((r) => r.status === "completed" && mine(r).status === "accepted" && !mine(r).paid);
  if (!invites.length && !toPay.length) return null;
  const answer = async (r, accept) => {
    try { await api(`/rides/${r._id}/split`, { method: "PATCH", body: { email: user.email, accept } }); toast.info(accept ? t("You joined the split") : t("Invite declined")); load(); }
    catch (err) { toast.error(t("Couldn't update"), err.message); }
  };
  return (
    <div className="stack" style={{ marginBottom: 24 }}>
      {invites.map((r) => (
        <div key={r._id} className="card row wrap" style={{ gap: 12, borderColor: "rgba(245,197,66,.4)" }}>
          <Icon name="split" size={22} style={{ color: "var(--gold)" }} />
          <div className="grow" style={{ minWidth: 200 }}>
            <b>{t("{name} wants to split a ride with you", { name: r.riderName })}</b>
            <div className="small muted ellipsis">{r.pickup.name} → {r.dropoff.name} · {taka(r.fare)} {t("total")}</div>
          </div>
          <button className="btn btn-gold btn-sm" onClick={() => answer(r, true)}>{t("Join and pay my share")}</button>
          <button className="btn btn-ghost btn-sm" onClick={() => answer(r, false)}>{t("Decline")}</button>
        </div>
      ))}
      {toPay.map((r) => (
        <div key={r._id} className="card row wrap" style={{ gap: 12 }}>
          <Icon name="wallet" size={22} style={{ color: "var(--gold)" }} />
          <div className="grow" style={{ minWidth: 200 }}>
            <b>{t("Pay your share: {amount}", { amount: taka(mine(r).share) })}</b>
            <div className="small muted ellipsis">{t("Ride with {name}", { name: r.riderName })} · {r.pickup.name} → {r.dropoff.name}</div>
          </div>
          <button className="btn btn-gold btn-sm" onClick={() => { setPaying(r); setTxn(""); setError(""); }}>{t("Pay with bKash")}</button>
        </div>
      ))}
      {paying && (
        <Modal title={t("Pay {amount} with bKash", { amount: taka(mine(paying).share) })} onClose={() => setPaying(null)} width={440}>
          <form className="stack" onSubmit={async (e) => {
            e.preventDefault(); setBusy(true); setError("");
            try { await api(`/rides/${paying._id}/pay`, { method: "PATCH", body: { email: user.email, transactionId: txn } }); toast.success(t("Payment received")); setPaying(null); load(); onChanged(); }
            catch (err) { setError(err.message); }
            setBusy(false);
          }}>
            <p className="small text-2">{t("Send {amount} with bKash and enter the Transaction ID from the confirmation SMS.", { amount: taka(mine(paying).share) })}</p>
            <input className="input mono" value={txn} onChange={(e) => setTxn(e.target.value.toUpperCase())} maxLength={12} placeholder={t("Transaction ID")} aria-label={t("Transaction ID")} />
            <FormError error={error} />
            <button className="btn btn-gold btn-lg" disabled={busy || txn.length < 8}>{busy ? <Spinner /> : t("Confirm payment")}</button>
          </form>
        </Modal>
      )}
    </div>
  );
}

// A rider's trips (every role can book rides, so every role has this page)
export default function Trips() {
  useTitle(t("My trips"));
  const [tipping, setTipping] = useState(null);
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
      <PageHead title={t("My trips")} sub={stats ? `${plural(stats.trips, "completed trip")} · ${t("{amount} spent", { amount: taka(stats.spent) })}` : t("Your rides will show up here.")}>
        <Link to="/ride" className="btn btn-gold"><Icon name="plus" />{t("Book a ride")}</Link>
      </PageHead>
      <FormError error={error} />
      <Splits onChanged={load} />

      {stats && stats.trips > 0 && (
        <div className="grid three" style={{ marginBottom: 22 }}>
          <Stat label={t("Your rider rating")} value={stats.rating ? `${num(stats.rating)} ★` : t("New")} icon="star" accent hint={stats.ratingCount ? t("from {n} driver ratings", { n: stats.ratingCount }) : t("Drivers rate you after each trip")} />
          <Stat label={t("Spent on rides")} value={taka(stats.spent)} icon="wallet" />
          <Stat label={t("Saved with promos and credit")} value={taka(stats.saved)} icon="tag" />
        </div>
      )}

      {active && (
        <Link to="/ride" className="card row" style={{ marginBottom: 20, borderColor: "rgba(245,197,66,.4)", background: "linear-gradient(150deg, rgba(245,197,66,.12), rgba(245,197,66,.02))" }}>
          <span className="icon-btn" style={{ background: "var(--gold)", color: "var(--gold-ink)", border: 0 }}><Icon name="car" /></span>
          <div className="grow">
            <div className="bold">{active.status === "completed" ? t("Payment due for your last trip") : t("You have a ride in progress")}</div>
            <div className="small muted ellipsis">{active.pickup.name} → {active.dropoff.name}</div>
          </div>
          <Status status={active.status === "completed" ? "unpaid" : active.status} />
          <Icon name="arrowRight" size={18} />
        </Link>
      )}

      {upcoming.length > 0 && (
        <div className="stack" style={{ marginBottom: 26 }}>
          <h3 style={{ fontSize: 18 }}>{t("Upcoming")}</h3>
          <div className="grid two">
            {upcoming.map((r) => (
              <div key={r._id} className="card stack sm">
                <div className="row between">
                  <div className="row" style={{ gap: 8 }}><Icon name="calendar" size={18} style={{ color: "var(--gold)" }} /><b>{whenLabel(r.scheduledFor)}</b></div>
                  <span className="small bold">{taka(r.fare)}</span>
                </div>
                <RouteMini pickup={r.pickup.name} dropoff={destLabel(r)} stops={(r.stops || []).map((s) => s.name)} />
                {r.mode && r.mode !== "ride" && <div><ModeBadge ride={r} /></div>}
                <div className="row between">
                  <span className="tiny muted">{r.typeName} · {r.group ? r.group.name : r.paymentMethod === "bkash" ? "bKash" : t("Cash")} · {t("driver search starts 10 min before")}</span>
                  <button className="btn btn-ghost btn-sm" onClick={() => setCancelling(r)}>{t("Cancel")}</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {history.length === 0 ? (
        upcoming.length === 0 && (
          <Empty icon="route" title={t("No trips yet")} action={<Link to="/ride" className="btn btn-gold">{t("Book your first ride")}</Link>}>
            {t("Book a ride and it will appear here with its receipt and rating.")}
          </Empty>
        )
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t("When")}</th><th>{t("Trip")}</th><th>{t("Driver")}</th><th>{t("Fare")}</th><th>{t("Status")}</th><th>{t("Rating")}</th></tr></thead>
            <tbody>
              {history.map((r) => (
                <tr key={r._id}>
                  <td className="small muted" style={{ whiteSpace: "nowrap" }}>{dateTime(r.createdAt)}</td>
                  <td style={{ minWidth: 220 }}><RouteMini pickup={r.pickup.name} dropoff={destLabel(r)} stops={(r.stops || []).map((s) => s.name)} /><div className="tiny muted row" style={{ marginTop: 4, gap: 6 }}>{r.typeName} · {r.mode === "rental" ? t("{n} hours", { n: r.hours }) : `${num(r.km)} ${t("km")}`}<ModeBadge ride={r} /></div></td>
                  <td>{r.driverName ? <div className="row" style={{ gap: 8 }}><Avatar name={r.driverName} photo={r.driverPhoto} size="sm" /><span className="small">{r.driverName}</span></div> : <span className="muted small">—</span>}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <b>{taka(r.fare)}</b>
                    <div className="tiny muted">{r.billedTo || r.group?.name || (r.paymentMethod === "bkash" ? "bKash" : t("Cash"))}{r.promoCode ? ` · ${r.promoCode}` : ""}{r.tip ? ` · +${taka(r.tip)} ${t("tip")}` : ""}{r.cancelFee ? ` · ${t("fee")} ${taka(r.cancelFee)}` : ""}</div>
                    <div className="row" style={{ gap: 10 }}>
                      {r.status === "completed" && <button className="link-btn tiny" style={{ fontSize: 12 }} onClick={() => setReceipt(r)}>{t("Receipt")}</button>}
                      {r.status === "completed" && r.paid && !r.tip && r.driverEmail && Date.now() - new Date(r.completedAt).getTime() < 7 * 864e5 && <button className="link-btn tiny" style={{ fontSize: 12 }} onClick={() => setTipping(r)}>{t("Add tip")}</button>}
                      <Link className="link-btn tiny" style={{ fontSize: 12 }} to={`/dashboard/help?ride=${r._id}`}>{t("Help")}</Link>
                    </div>
                  </td>
                  <td><Status status={r.status === "completed" && !r.paid ? "unpaid" : r.status} /></td>
                  <td>
                    {r.rating ? <Stars value={r.rating} size={14} />
                      : r.status === "completed" && r.paid ? <button className="btn btn-dark btn-sm" onClick={() => setRating(r)}>{t("Rate")}</button>
                        : <span className="muted small">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rating && <RateModal ride={rating} onClose={() => setRating(null)} onDone={() => { toast.success(t("Thanks for the feedback!")); load(); }} />}
      {receipt && <ReceiptModal ride={receipt} onClose={() => setReceipt(null)} />}
      {tipping && <TipLater ride={tipping} onClose={() => setTipping(null)} onDone={(x) => { toast.success(t("Thanks! {name} will see your {tip} tip.", { name: tipping.driverName.split(" ")[0], tip: taka(x) })); setTipping(null); load(); }} />}
      {cancelling && (
        <Confirm title={t("Cancel this scheduled ride?")} danger confirmLabel={t("Cancel ride")} onClose={() => setCancelling(null)}
          message={`${whenLabel(cancelling.scheduledFor)} · ${cancelling.pickup.name} → ${cancelling.dropoff.name}. ${t("There's no fee for cancelling.")}`}
          onConfirm={async () => {
            try { await api(`/rides/${cancelling._id}/cancel`, { method: "PATCH", body: { email: user.email } }); toast.info(t("Scheduled ride cancelled")); load(); }
            catch (err) { toast.error(t("Couldn't cancel"), err.message); }
          }} />
      )}
    </>
  );
}
