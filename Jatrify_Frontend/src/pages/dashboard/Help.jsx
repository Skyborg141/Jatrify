import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import Icon from "../../components/Icons";
import { Empty, FormError, PageLoading, Spinner, useToast } from "../../components/ui";
import { useAuth } from "../../auth/AuthProvider";
import { api, enc } from "../../lib/api";
import { dateTime, taka, timeAgo } from "../../lib/format";
import { t } from "../../lib/i18n";
import usePoll from "../../hooks/usePoll";
import useTitle from "../../hooks/useTitle";
import { PageHead } from "./DashboardLayout";

const TYPES = [
  ["lost", "I lost an item", "bag"], ["trip", "Problem with a trip", "route"], ["payment", "Payment or fare", "wallet"],
  ["behaviour", "Driver or rider behaviour", "users"], ["account", "My account", "user"], ["app", "The app isn't working", "alert"], ["other", "Something else", "info"],
];
const STATUS = { open: ["amber", "Waiting for support"], answered: ["green", "Support replied"], closed: ["gray", "Closed"] };

const FAQ = [
  ["How are fares worked out?", "You see a fixed price before booking. It's based on the road distance and ride type, with extra for stops and busy times (shown with a ⚡ badge). Promo codes and Jatrify credit come off the price."],
  ["Is there a cancellation fee?", "Cancelling is free until 3 minutes after a driver accepts. After that it's ৳30, or ৳50 once the driver has arrived. The fee is added to your next trip."],
  ["How long will my driver wait?", "Your driver waits 5 minutes for free after arriving. After that, waiting costs ৳3 a minute (up to ৳60). If you don't come at all, the driver can cancel with a ৳50 no-show fee."],
  ["I left something in the car", "Report it below as “I lost an item” and choose the trip. Our team contacts the driver and arranges a return."],
  ["How do referrals work?", "Share your code from your Profile. Your friend gets ৳50 credit when they sign up, and you get ৳50 after their first trip."],
  ["I feel unsafe on a trip", "Tap Safety during the trip to call 999 or alert our team with your location. You can also share your trip live with family."],
];

// Admin: give the user Jatrify credit, noted in the conversation
function RefundBox({ ticket, onDone }) {
  const { user } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(ticket.ride && ticket.ride.fare ? Math.min(ticket.ride.fare, 5000) : ""));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!open) return <button type="button" className="link-btn" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}><Icon name="wallet" size={16} />{t("Refund as Jatrify credit")}</button>;
  return (
    <form className="panel stack sm" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError("");
      try {
        await api("/admin/refund", { method: "POST", body: { admin: user.email, payee: ticket.email, amount: Number(amount), note, ticketId: ticket._id, rideId: ticket.rideId || undefined } });
        toast.success(t("{amount} credit added", { amount: taka(amount) }), t("{name} has been told.", { name: ticket.name })); setOpen(false); onDone();
      } catch (err) { setError(err.message); }
      setBusy(false);
    }}>
      <b className="small">Refund {ticket.name} as Jatrify credit</b>
      <div className="row">
        <input className="input" style={{ maxWidth: 130 }} type="number" min="1" max="5000" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="৳" aria-label={t("Amount")} required />
        <input className="input grow" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("Reason (shown to the user)")} maxLength={200} aria-label={t("Reason")} />
      </div>
      <FormError error={error} />
      <div className="row"><button className="btn btn-gold btn-sm" disabled={busy || !(Number(amount) > 0)}>{busy ? <Spinner /> : t("Add credit")}</button><button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>{t("Cancel")}</button></div>
    </form>
  );
}

function Thread({ ticket, onChange, staff, onRefresh }) {
  const { user } = useAuth();
  const toast = useToast();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tone, label] = STATUS[ticket.status] || ["gray", ticket.status];
  const send = async (e) => {
    e.preventDefault(); setBusy(true); setError("");
    try { onChange(await api(`/tickets/${ticket._id}/reply`, { method: "POST", body: { email: user.email, text } })); setText(""); }
    catch (err) { setError(err.message); }
    setBusy(false);
  };
  const close = async () => {
    try { onChange(await api(`/tickets/${ticket._id}`, { method: "PATCH", body: { email: user.email, status: "closed" } })); toast.info(t("Request closed")); }
    catch (err) { toast.error(t("Couldn't close"), err.message); }
  };
  return (
    <div className="card stack">
      <div className="row between wrap" style={{ gap: 8 }}>
        <div>
          <b>{t(ticket.categoryLabel)}</b>
          <div className="tiny muted">{staff ? `${ticket.name} (${t(ticket.role)}) · ${ticket.email} · ` : ""}{dateTime(ticket.createdAt)}</div>
        </div>
        <span className={`badge ${tone}`}><span className="dot" />{t(label)}</span>
      </div>
      {ticket.ride && (
        <div className="panel small">
          <b>{ticket.ride.pickup} → {ticket.ride.dropoff}</b>
          <div className="tiny muted">{dateTime(ticket.ride.date)}{ticket.ride.driverName ? ` · ${t("Driver")}: ${ticket.ride.driverName}` : ""}{ticket.ride.vehicle ? ` · ${ticket.ride.vehicle}` : ""}{ticket.ride.fare != null ? ` · ${taka(ticket.ride.fare)}` : ""}</div>
        </div>
      )}
      <div className="chat-list" style={{ height: "auto", maxHeight: 380 }}>
        {ticket.messages.map((m, i) => {
          const mine = staff ? m.from === "support" : m.from === "user";
          return (
            <div key={i} className={`bubble ${mine ? "mine" : ""}`}>
              {!mine && <div className="tiny bold" style={{ marginBottom: 2 }}>{m.from === "support" ? t("Jatrify Support") : m.name}</div>}
              <div style={{ whiteSpace: "pre-wrap" }}>{m.text}</div>
              <div className="tiny">{timeAgo(m.at)}</div>
            </div>
          );
        })}
      </div>
      {staff && ticket.status !== "closed" && <RefundBox ticket={ticket} onDone={onRefresh} />}
      {ticket.status !== "closed" ? (
        <form className="stack sm" onSubmit={send}>
          <textarea className="textarea" value={text} onChange={(e) => setText(e.target.value)} placeholder={staff ? t("Reply to {name}…", { name: ticket.name.split(" ")[0] }) : t("Add more details…")} maxLength={2000} aria-label={t("Reply")} />
          <FormError error={error} />
          <div className="row">
            <button className="btn btn-gold grow" disabled={busy || !text.trim()}>{busy ? <Spinner /> : t("Send")}</button>
            <button type="button" className="btn btn-ghost" onClick={close}>{staff ? t("Close request") : t("Mark as solved")}</button>
          </div>
        </form>
      ) : <p className="tiny muted center">{t("This request is closed. Start a new one if you need more help.")}</p>}
    </div>
  );
}

function NewRequest({ rides, preRide, onCreated, onCancel }) {
  const { user } = useAuth();
  const [category, setCategory] = useState(preRide ? "lost" : "");
  const [rideId, setRideId] = useState(preRide || "");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form className="card stack" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError("");
      try { onCreated(await api("/tickets", { method: "POST", body: { email: user.email, category, rideId: rideId || undefined, message } })); }
      catch (err) { setError(err.message); }
      setBusy(false);
    }}>
      <b>{t("What do you need help with?")}</b>
      <div className="help-types">
        {TYPES.map(([k, label, icon]) => (
          <button type="button" key={k} className={`help-type ${category === k ? "on" : ""}`} onClick={() => setCategory(k)}>
            <Icon name={icon === "bag" ? "briefcase" : icon} size={18} /><span>{t(label)}</span>
          </button>
        ))}
      </div>
      {rides.length > 0 && (
        <div className="field">
          <label className="label" htmlFor="h-ride">{t("Which trip? (optional)")}</label>
          <select id="h-ride" className="select" value={rideId} onChange={(e) => setRideId(e.target.value)}>
            <option value="">{t("Not about a specific trip")}</option>
            {rides.map((r) => <option key={r._id} value={r._id}>{dateTime(r.createdAt)} · {r.pickup.name} → {r.dropoff.name}</option>)}
          </select>
        </div>
      )}
      <div className="field">
        <label className="label" htmlFor="h-msg">{t("Tell us what happened")}</label>
        <textarea id="h-msg" className="textarea" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} required
          placeholder={category === "lost" ? t("What did you leave, and where in the car?") : t("The more detail, the faster we can help.")} />
      </div>
      <FormError error={error} />
      <div className="row">
        <button className="btn btn-gold grow" disabled={busy || !category}>{busy ? <Spinner /> : t("Send to support")}</button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>{t("Cancel")}</button>
      </div>
    </form>
  );
}

// Help page for riders, drivers and owners
export function Help() {
  useTitle(t("Help"));
  const { user, role } = useAuth();
  const toast = useToast();
  const { search } = useLocation();
  const preRide = new URLSearchParams(search).get("ride");
  const [tickets, setTickets] = useState(null);
  const [rides, setRides] = useState([]);
  const [composing, setComposing] = useState(!!preRide);
  const [openId, setOpenId] = useState(null);
  const [faq, setFaq] = useState(null);

  const load = useCallback(() => api(`/tickets?email=${enc(user.email)}`).then(setTickets).catch(() => setTickets([])), [user.email]);
  usePoll(load, 20000, true, [load]);
  useEffect(() => {
    const q = role === "driver" ? `driver=${enc(user.email)}` : role === "owner" ? `owner=${enc(user.email)}` : `rider=${enc(user.email)}`;
    api(`/rides?${q}`).then((l) => setRides(l.slice(0, 15))).catch(() => {});
  }, [user.email, role]);

  const open = useMemo(() => tickets && tickets.find((x) => x._id === openId), [tickets, openId]);
  if (!tickets) return <PageLoading />;
  const replace = (tk) => setTickets((l) => l.map((x) => (x._id === tk._id ? tk : x)));

  return (
    <>
      <PageHead title={t("Help")} sub={t("Answers to common questions, and a direct line to the Jatrify team.")}>
        {!composing && <button className="btn btn-gold" onClick={() => { setComposing(true); setOpenId(null); }}><Icon name="plus" />{t("New request")}</button>}
      </PageHead>
      <div className="grid aside">
        <div className="stack lg">
          {composing && <NewRequest rides={rides} preRide={preRide} onCancel={() => setComposing(false)} onCreated={(tk) => { setTickets((l) => [tk, ...l]); setComposing(false); setOpenId(tk._id); toast.success(t("Request sent"), t("We usually reply within a few hours.")); }} />}
          {open && <Thread ticket={open} onChange={replace} />}
          {!composing && !open && (
            <div className="card stack">
              <b>{t("Common questions")}</b>
              {FAQ.map(([q, a], i) => (
                <div key={i} className="faq">
                  <button type="button" onClick={() => setFaq(faq === i ? null : i)} aria-expanded={faq === i}><span>{t(q)}</span><Icon name={faq === i ? "minus" : "plus"} size={16} /></button>
                  {faq === i && <p className="small text-2">{t(a)}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="stack">
          <b>{t("Your requests")}</b>
          {tickets.length === 0 ? <p className="small muted">{t("No requests yet.")}</p> : tickets.map((tk) => {
            const [tone, label] = STATUS[tk.status] || ["gray", tk.status];
            return (
              <button key={tk._id} className={`card tight ticket-row ${openId === tk._id ? "on" : ""}`} onClick={() => {
                setOpenId(tk._id); setComposing(false);
                if (tk.userUnread) { api(`/tickets/${tk._id}`, { method: "PATCH", body: { email: user.email, read: true } }).catch(() => {}); replace({ ...tk, userUnread: false }); }
              }}>
                <div className="row between"><b className="small">{t(tk.categoryLabel)}</b>{tk.userUnread && <span className="count-dot">1</span>}</div>
                <div className="tiny muted ellipsis">{tk.messages[tk.messages.length - 1].text}</div>
                <div className="row between"><span className={`badge ${tone}`}>{t(label)}</span><span className="tiny muted">{timeAgo(tk.updatedAt)}</span></div>
              </button>
            );
          })}
          {open && <button className="link-btn" onClick={() => setOpenId(null)}><Icon name="arrowLeft" size={15} />{t("Back to common questions")}</button>}
        </div>
      </div>
    </>
  );
}

// Admin inbox for support requests
export function Support() {
  useTitle(t("Support"));
  const { user } = useAuth();
  const [status, setStatus] = useState("open");
  const [openId, setOpenId] = useState(null);
  // Load every request and filter here, so the one being answered stays open after its status changes
  const [all, setAll] = useState(null);
  const load = useCallback(() => api(`/tickets?admin=${enc(user.email)}`).then(setAll).catch(() => setAll([])), [user.email]);
  usePoll(load, 15000, true, [load]);
  const tickets = all && all.filter((x) => status === "all" || x.status === status || x._id === openId);
  const setTickets = (fn) => setAll((l) => (typeof fn === "function" ? fn(l) : fn));
  const open = all && all.find((x) => x._id === openId);
  return (
    <>
      <PageHead title={t("Support requests")} sub={t("Lost items, trip problems and account questions from riders, drivers and owners.")} />
      <div className="tabs">
        {[["open", t("Waiting for us")], ["answered", t("Replied")], ["closed", t("Closed")], ["all", t("All")]].map(([k, l]) => (
          <button key={k} className={`tab ${status === k ? "active" : ""}`} onClick={() => { setStatus(k); setOpenId(null); }}>{l}</button>
        ))}
      </div>
      {!tickets ? <PageLoading /> : tickets.length === 0 ? <Empty icon="lifebuoy" title={t("Nothing here")}>{t("New requests appear here and you'll get a notification.")}</Empty> : (
        <div className="grid aside">
          <div>{open ? <Thread ticket={open} staff onRefresh={load} onChange={(tk) => setTickets((l) => l.map((x) => (x._id === tk._id ? tk : x)))} /> : <Empty icon="message" title={t("Choose a request")}>{t("Pick one from the list to read and reply.")}</Empty>}</div>
          <div className="stack">
            {tickets.map((tk) => (
              <button key={tk._id} className={`card tight ticket-row ${openId === tk._id ? "on" : ""}`} onClick={() => setOpenId(tk._id)}>
                <div className="row between"><b className="small">{tk.categoryLabel}</b><span className="tiny muted">{timeAgo(tk.updatedAt)}</span></div>
                <div className="tiny">{tk.name} · {tk.role}</div>
                <div className="tiny muted ellipsis">{tk.messages[tk.messages.length - 1].text}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
