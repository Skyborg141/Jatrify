import { useEffect, useRef, useState } from "react";
import Icon from "./Icons";
import { FormError, Modal, Spinner, useToast } from "./ui";
import { api, enc } from "../lib/api";
import { currentPosition } from "../lib/geo";
import usePoll from "../hooks/usePoll";
import { t } from "../lib/i18n";

const seenKey = (rideId, me) => `jatrify:seen:${rideId}:${me}`;
const getSeen = (rideId, me) => { try { return Number(localStorage.getItem(seenKey(rideId, me))) || 0; } catch { return 0; } };
const setSeen = (rideId, me, n) => { try { localStorage.setItem(seenKey(rideId, me), String(n)); } catch { /* private mode */ } };
const timeOf = (iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

const QUICK = {
  rider: ["I'm at the pickup point", "Please call me when you arrive", "I'll be there in 2 minutes", "Okay, thanks!"],
  driver: ["I've arrived", "On my way", "Stuck in traffic, 5 more minutes", "Where exactly are you?"],
};

// ---------------------------------------------------------------------------
// Chat between rider and driver
// ---------------------------------------------------------------------------
function ChatPanel({ ride, me, email, onClose }) {
  const [msgs, setMsgs] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef(null);
  const open = ["accepted", "ongoing"].includes(ride.status);
  const other = me === "rider" ? ride.driverName : ride.riderName;

  const load = async () => {
    try {
      const list = await api(`/rides/${ride._id}/messages?email=${enc(email)}`);
      setMsgs(list);
      setSeen(ride._id, me, list.filter((m) => m.from !== me).length);
    } catch { /* keep the last list */ }
  };
  usePoll(load, 3000, true, [ride._id]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs && msgs.length]);

  const send = async (quick) => {
    const body = (quick ?? text).trim();
    if (!body) return;
    setBusy(true); setError("");
    try { const m = await api(`/rides/${ride._id}/messages`, { method: "POST", body: { email, text: body } }); setMsgs((l) => [...(l || []), m]); setText(""); }
    catch (err) { setError(err.message); }
    setBusy(false);
  };

  return (
    <Modal title={t("Chat with {name}", { name: other?.split(" ")[0] || "" })} onClose={onClose} width={460}>
      <div className="chat">
        <div className="chat-list">
          {!msgs && <div className="center" style={{ padding: 30 }}><Spinner /></div>}
          {msgs && msgs.length === 0 && <p className="small muted center" style={{ padding: "26px 10px" }}>{t("Messages stay inside Jatrify. Your phone number isn't shared.")}</p>}
          {msgs && msgs.map((m) => (
            <div key={m._id} className={`bubble ${m.from === me ? "mine" : ""}`}>
              <div>{m.text}</div>
              <div className="tiny">{timeOf(m.at)}</div>
            </div>
          ))}
          <div ref={end} />
        </div>
        {open ? (
          <>
            <div className="chips quick">
              {QUICK[me].map((q) => <button key={q} type="button" className="chip" disabled={busy} onClick={() => send(q)}>{q}</button>)}
            </div>
            <FormError error={error} />
            <form className="row" onSubmit={(e) => { e.preventDefault(); send(); }}>
              <input className="input grow" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("Type a message")} maxLength={500} aria-label={t("Message")} />
              <button className="btn btn-gold" disabled={busy || !text.trim()} aria-label={t("Send")}><Icon name="send" size={18} /></button>
            </form>
          </>
        ) : <p className="tiny muted center">{t("Chat is closed because this trip has ended.")}</p>}
      </div>
    </Modal>
  );
}

export function ChatButton({ ride, me, email, block = false }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const fromOther = (me === "rider" ? ride.driverMsgs : ride.riderMsgs) || 0;
  const unread = open ? 0 : Math.max(0, fromOther - getSeen(ride._id, me));
  const last = useRef(fromOther);
  useEffect(() => {
    if (fromOther > last.current && !open) toast.info(`New message from ${(me === "rider" ? ride.driverName : ride.riderName)?.split(" ")[0]}`, "Tap Message to read it.");
    last.current = fromOther;
  }, [fromOther]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <button type="button" className={`btn btn-dark ${block ? "grow" : ""}`} onClick={() => setOpen(true)}>
        <Icon name="message" size={18} />Message{unread > 0 && <span className="count-dot">{unread}</span>}
      </button>
      {open && <ChatPanel ride={ride} me={me} email={email} onClose={() => setOpen(false)} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Share my trip
// ---------------------------------------------------------------------------
export const shareUrl = (ride) => `${window.location.origin}/trip/${ride.shareToken}`;

export async function shareTrip(ride, toast) {
  const url = shareUrl(ride);
  const text = t("Follow my Jatrify trip to {place} live:", { place: ride.dropoff.name });
  try {
    if (navigator.share) { await navigator.share({ title: "My Jatrify trip", text, url }); return; }
  } catch (e) { if (e.name === "AbortError") return; }
  try { await navigator.clipboard.writeText(url); toast.success(t("Trip link copied"), t("Send it to a friend or family member.")); }
  catch { window.prompt("Copy this link:", url); }
}

export function ShareButton({ ride, block = false }) {
  const toast = useToast();
  if (!ride.shareToken) return null;
  return (
    <button type="button" className={`btn btn-dark ${block ? "grow" : ""}`} onClick={() => shareTrip(ride, toast)}>
      <Icon name="share" size={18} />Share trip
    </button>
  );
}

// ---------------------------------------------------------------------------
// Safety: call 999, alert Jatrify, share the trip
// ---------------------------------------------------------------------------
function SafetyPanel({ ride, me, email, onClose }) {
  const toast = useToast();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  const alertTeam = async () => {
    setBusy(true); setError("");
    let pos = null;
    try { pos = await Promise.race([currentPosition(), new Promise((_, r) => setTimeout(() => r(new Error("slow")), 5000))]); } catch { /* send without location */ }
    try {
      await api(`/rides/${ride._id}/sos`, { method: "POST", body: { email, note, ...(pos || {}) } });
      setSent(true);
    } catch (err) { setError(err.message); }
    setBusy(false);
  };

  return (
    <Modal title={t("Safety")} onClose={onClose} width={460}>
      <div className="stack">
        <a className="btn btn-danger btn-lg btn-block sos-call" href="tel:999"><Icon name="phone" />{t("Call 999 (Bangladesh emergency)")}</a>
        <p className="tiny muted center" style={{ marginTop: -4 }}>{t("Police, fire and ambulance. Free from any phone.")}</p>
        <hr className="divider" />
        {sent ? (
          <div className="panel stack sm" style={{ borderColor: "rgba(52,211,153,.35)" }}>
            <div className="row"><Icon name="checkCircle" style={{ color: "var(--green)" }} /><b>{t("Jatrify's safety team has been alerted")}</b></div>
            <p className="small text-2">We've shared this trip's details{" "}and your location with our team. Keep your phone with you. If you're in danger, call 999.</p>
          </div>
        ) : (
          <>
            <b>{t("Report a safety problem")}</b>
            <p className="small muted" style={{ marginTop: -6 }}>{me === "rider" ? t("Our team sees the trip, the driver and vehicle, and your location.") : t("Our team sees the trip, the rider and your location.")}</p>
            <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("What's happening? (optional)")} maxLength={500} />
            <FormError error={error} />
            <button className="btn btn-outline btn-lg" disabled={busy} onClick={alertTeam}>{busy ? <Spinner /> : <><Icon name="siren" />{t("Alert Jatrify safety team")}</>}</button>
          </>
        )}
        {me === "rider" && ride.shareToken && (
          <button className="btn btn-ghost" onClick={() => shareTrip(ride, toast)}><Icon name="share" />{t("Share live trip with someone")}</button>
        )}
      </div>
    </Modal>
  );
}

export function SafetyButton({ ride, me, email, block = false }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`btn btn-dark safety-btn ${block ? "grow" : ""}`} onClick={() => setOpen(true)}>
        <Icon name="shield" size={18} />Safety
      </button>
      {open && <SafetyPanel ride={ride} me={me} email={email} onClose={() => setOpen(false)} />}
    </>
  );
}
