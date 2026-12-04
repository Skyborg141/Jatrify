import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "./Icons";
import { Avatar, Modal, useToast } from "./ui";
import { api, enc } from "../lib/api";
import { num, t } from "../lib/i18n";

// In-app voice calls between rider and driver (WebRTC). The audio goes directly between the two
// browsers; the server only passes the connection messages, so neither side sees a phone number.
// Uses Google's free STUN servers. On some mobile networks a direct connection isn't possible
// (that would need a paid TURN relay); the call then ends with a message.
const ICE = [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }];
const supported = () => typeof window !== "undefined" && !!window.RTCPeerConnection && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

export function CallButton({ ride, me, email, block }) {
  const toast = useToast();
  const [state, setState] = useState("idle"); // idle | calling | ringing | connecting | active
  const [muted, setMuted] = useState(false);
  const [since, setSince] = useState(null);
  const [, tick] = useState(0);
  const pc = useRef(null);
  const stream = useRef(null);
  const audio = useRef(null);
  const seq = useRef(0);
  const offer = useRef(null);
  const pendingIce = useRef([]);
  const stateRef = useRef("idle");
  const other = me === "rider" ? ride.driverName : ride.riderName;
  const first = (other || "").split(" ")[0];
  const set = (s) => { stateRef.current = s; setState(s); };

  const send = useCallback((kind, data) => api(`/rides/${ride._id}/call`, { method: "POST", body: { email, kind, data } }).catch(() => {}), [ride._id, email]);

  const cleanup = useCallback(() => {
    if (pc.current) { try { pc.current.close(); } catch { /* already closed */ } }
    pc.current = null;
    if (stream.current) stream.current.getTracks().forEach((tr) => tr.stop());
    stream.current = null;
    offer.current = null;
    pendingIce.current = [];
    setMuted(false);
    setSince(null);
    set("idle");
  }, []);

  const makePeer = useCallback(async () => {
    stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
    const peer = new RTCPeerConnection({ iceServers: ICE });
    stream.current.getTracks().forEach((tr) => peer.addTrack(tr, stream.current));
    peer.onicecandidate = (e) => { if (e.candidate) send("ice", e.candidate.toJSON()); };
    peer.ontrack = (e) => { if (audio.current) { audio.current.srcObject = e.streams[0]; audio.current.play().catch(() => {}); } };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "connected") { set("active"); setSince(Date.now()); }
      if (peer.connectionState === "failed") { toast.error(t("Call couldn't connect"), t("Your network blocked the call. Try chat or a normal phone call instead.")); send("end"); cleanup(); }
    };
    pc.current = peer;
    return peer;
  }, [send, cleanup, toast]);

  const flushIce = async () => {
    for (const c of pendingIce.current) { try { await pc.current.addIceCandidate(c); } catch { /* ignore bad candidate */ } }
    pendingIce.current = [];
  };

  const start = async () => {
    if (!supported()) { toast.error(t("Calls aren't supported in this browser")); return; }
    set("calling");
    try {
      const peer = await makePeer();
      const o = await peer.createOffer();
      await peer.setLocalDescription(o);
      await send("offer", { type: o.type, sdp: o.sdp });
    } catch (err) {
      toast.error(t("Couldn't start the call"), err && err.name === "NotAllowedError" ? t("Allow the microphone for this site, then try again.") : "");
      cleanup();
    }
  };
  const accept = async () => {
    set("connecting");
    try {
      const peer = await makePeer();
      await peer.setRemoteDescription(offer.current);
      await flushIce();
      const a = await peer.createAnswer();
      await peer.setLocalDescription(a);
      await send("answer", { type: a.type, sdp: a.sdp });
    } catch (err) {
      toast.error(t("Couldn't answer"), err && err.name === "NotAllowedError" ? t("Allow the microphone for this site, then try again.") : "");
      send("end");
      cleanup();
    }
  };
  const decline = () => { send("decline"); cleanup(); };
  const hangUp = () => { send("end"); cleanup(); };
  const toggleMute = () => {
    const on = !muted;
    if (stream.current) stream.current.getAudioTracks().forEach((tr) => { tr.enabled = !on; });
    setMuted(on);
  };

  // Listen for messages from the other side: faster while a call is happening.
  useEffect(() => {
    let alive = true;
    let timer;
    const poll = async () => {
      try {
        const list = await api(`/rides/${ride._id}/call?email=${enc(email)}&after=${seq.current}`);
        for (const m of list) {
          seq.current = Math.max(seq.current, m.seq);
          const cur = stateRef.current;
          if (m.kind === "offer") {
            const fresh = Date.now() - m.seq / 1000 < 45000;
            if (cur === "idle" && fresh) { offer.current = m.data; set("ringing"); }
          } else if (m.kind === "answer" && cur === "calling" && pc.current) {
            await pc.current.setRemoteDescription(m.data);
            await flushIce();
            set("connecting");
          } else if (m.kind === "ice" && m.data) {
            if (pc.current && pc.current.remoteDescription) { try { await pc.current.addIceCandidate(m.data); } catch { /* ignore */ } } else pendingIce.current.push(m.data);
          } else if ((m.kind === "end" || m.kind === "decline") && cur !== "idle") {
            toast.info(m.kind === "decline" ? t("{name} can't answer right now", { name: first }) : t("Call ended"));
            cleanup();
          }
        }
      } catch { /* try again */ }
      if (alive) timer = setTimeout(poll, stateRef.current === "idle" ? 3000 : 1000);
    };
    poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [ride._id, email, first, cleanup, toast]);

  useEffect(() => () => { if (stateRef.current !== "idle") send("end"); cleanup(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (state !== "active") return undefined; const id = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(id); }, [state]);

  const secs = since ? Math.floor((Date.now() - since) / 1000) : 0;
  const clock = `${num(Math.floor(secs / 60))}:${num(String(secs % 60).padStart(2, "0"))}`;
  const label = state === "calling" ? t("Calling {name}…", { name: first }) : state === "ringing" ? t("{name} is calling", { name: first })
    : state === "connecting" ? t("Connecting…") : state === "active" ? clock : "";

  return (
    <>
      <button type="button" className={`btn btn-dark ${block ? "grow" : ""}`} onClick={start} disabled={state !== "idle"} aria-label={t("Call {name} in the app", { name: first })}>
        <Icon name="phone" size={18} />{t("Call")}
      </button>
      <audio ref={audio} autoPlay playsInline />
      {state !== "idle" && (
        <Modal title={t("Jatrify call")} onClose={state === "ringing" ? decline : hangUp} width={360}>
          <div className={`call-panel ${state}`} data-call-state={state}>
            <div className="call-avatar"><Avatar name={other} photo={me === "rider" ? ride.driverPhoto : ride.riderPhoto} size="lg" /></div>
            <b style={{ fontSize: 18 }}>{other}</b>
            <span className="small muted">{label}</span>
            <span className="tiny muted">{t("Your phone number isn't shared.")}</span>
            {state === "ringing" ? (
              <div className="row" style={{ justifyContent: "center", gap: 18, marginTop: 10 }}>
                <button type="button" className="call-btn decline" onClick={decline} aria-label={t("Decline")}><Icon name="phone" size={22} /></button>
                <button type="button" className="call-btn accept" onClick={accept} aria-label={t("Answer")}><Icon name="phone" size={22} /></button>
              </div>
            ) : (
              <div className="row" style={{ justifyContent: "center", gap: 18, marginTop: 10 }}>
                {state === "active" && <button type="button" className={`call-btn mute ${muted ? "on" : ""}`} onClick={toggleMute} aria-label={muted ? t("Unmute") : t("Mute")}><Icon name={muted ? "mic" : "mic"} size={20} /></button>}
                <button type="button" className="call-btn decline" onClick={hangUp} aria-label={t("Hang up")}><Icon name="phone" size={22} /></button>
              </div>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
