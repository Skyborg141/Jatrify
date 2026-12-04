import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Icon from "./Icons";
import { FormError, Spinner, useToast } from "./ui";
import { useAuth } from "../auth/AuthProvider";
import { api, enc } from "../lib/api";
import { timeAgo } from "../lib/format";
import { t } from "../lib/i18n";
import { canPromptInstall, disablePush, enablePush, isInstalled, isIOS, onInstallChange, promptInstall, pushStatus, pushSupported } from "../lib/push";
import usePoll from "../hooks/usePoll";

// ---------------------------------------------------------------------------
// Banners under the top bar: verify your email / account suspended
// ---------------------------------------------------------------------------
export function AccountBanners() {
  const { user, profile, emailVerified, resendVerification, checkVerified, refreshProfile } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState("");
  if (!user || !profile) return null;
  if (profile.suspended) {
    return (
      <div className="acct-banner red">
        <div className="container row wrap">
          <Icon name="alert" size={18} />
          <span className="grow">{t("Your account is suspended.")} {profile.suspendReason && <b>{profile.suspendReason}</b>}</span>
          <Link className="btn btn-sm btn-white" to="/dashboard/help">{t("Contact support")}</Link>
          <button className="btn btn-sm btn-ghost" onClick={() => refreshProfile()}>{t("Refresh")}</button>
        </div>
      </div>
    );
  }
  if (emailVerified) return null;
  return (
    <div className="acct-banner">
      <div className="container row wrap">
        <Icon name="mail" size={18} />
        <span className="grow">{t("Check your inbox to verify {email}. You need to verify before booking, driving or adding vehicles.", { email: user.email })}</span>
        <button className="btn btn-sm btn-gold" disabled={!!busy} onClick={async () => {
          setBusy("check");
          try { if (await checkVerified()) toast.success(t("Email verified"), t("You're all set.")); else toast.info(t("Not verified yet"), t("Click the link in the email, then try again.")); }
          catch (err) { toast.error(t("Couldn't check"), err.message); }
          setBusy("");
        }}>{busy === "check" ? <Spinner /> : t("I've verified")}</button>
        <button className="btn btn-sm btn-ghost" disabled={!!busy} onClick={async () => {
          setBusy("send");
          try { await resendVerification(); toast.success(t("Verification email sent"), t("Check Spam too.")); }
          catch (err) { toast.error(t("Couldn't send"), err.message); }
          setBusy("");
        }}>{t("Resend email")}</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bell with the latest notifications (checked every 20 s while the site is open)
// ---------------------------------------------------------------------------
export function NotificationBell() {
  const { user, profile } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [data, setData] = useState({ unread: 0, items: [] });
  const [open, setOpen] = useState(false);
  const seen = useRef(null);
  const ref = useRef(null);

  usePoll(async () => {
    try {
      const d = await api(`/notifications?email=${enc(user.email)}`);
      const newest = d.items[0];
      // Show anything new as a pop-up (and a system notification if the tab is in the background)
      if (seen.current && newest && newest._id !== seen.current && !newest.read) {
        const fresh = d.items.filter((n) => !n.read && n.createdAt > (d.items.find((x) => x._id === seen.current)?.createdAt || ""));
        // The trip screens already show their own updates, so skip those pop-ups there.
        const path = window.location.pathname;
        const handled = (n) => (path === "/ride" && ["ride", "ridecheck", "call"].includes(n.tag)) || (path.startsWith("/dashboard/drive") && ["request", "call", "ride"].includes(n.tag));
        fresh.filter((n) => !handled(n)).slice(0, 2).forEach((n) => toast.info(n.title, n.body));
        if (document.hidden && "Notification" in window && Notification.permission === "granted" && (await pushStatus()) !== "on") {
          fresh.slice(0, 1).forEach((n) => new Notification(n.title, { body: n.body, icon: "/icons/icon-192.png", tag: n.tag || undefined }));
        }
      }
      if (newest) seen.current = newest._id;
      else seen.current = "none";
      setData(d);
    } catch { /* offline: try again next time */ }
  }, 20000, !!user && !!profile, [user && user.email]);

  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  if (!user || !profile) return null;
  const toggle = async () => {
    setOpen((o) => !o);
    if (!open && data.unread) {
      setData((d) => ({ ...d, unread: 0 }));
      api("/notifications/read", { method: "PATCH", body: { email: user.email } }).catch(() => {});
    }
  };
  return (
    <div className="user-menu" ref={ref}>
      <button className="icon-btn bell" onClick={toggle} aria-label={t("Notifications")} aria-expanded={open}>
        <Icon name="bell" />
        {data.unread > 0 && <span className="bell-dot">{data.unread > 9 ? "9+" : data.unread}</span>}
      </button>
      {open && (
        <div className="dropdown notif-list">
          <div className="row between" style={{ padding: "6px 12px 10px" }}>
            <b>{t("Notifications")}</b>
            <Link className="link tiny" to="/dashboard/profile#notifications" onClick={() => setOpen(false)}>{t("Settings")}</Link>
          </div>
          {data.items.length === 0 && <p className="small muted" style={{ padding: "8px 12px 14px" }}>{t("Nothing yet. Ride updates and messages will show here.")}</p>}
          {data.items.slice(0, 12).map((n) => (
            <button key={n._id} className={`notif ${n.read ? "" : "unread"}`} onClick={() => { setOpen(false); navigate(n.url || "/dashboard"); }}>
              <div className="bold small">{n.title}</div>
              {n.body && <div className="tiny text-2">{n.body}</div>}
              <div className="tiny muted">{timeAgo(n.createdAt)}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Profile cards: phone notifications, install the app
// ---------------------------------------------------------------------------
export function NotificationsCard() {
  const { user } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState("…");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { pushStatus().then(setStatus).catch(() => setStatus("unsupported")); }, []);
  const turn = async (on) => {
    setBusy(true); setError("");
    try {
      if (on) { await enablePush(user.email); toast.success(t("Notifications on"), t("We'll tell you when your driver is coming, has arrived, and more.")); }
      else { await disablePush(user.email); toast.info(t("Notifications off")); }
      setStatus(await pushStatus());
    } catch (err) { setError(err.message); }
    setBusy(false);
  };
  return (
    <div className="card stack" id="notifications">
      <div className="row between">
        <b>{t("Phone notifications")}</b>
        {status === "on" && <span className="badge green"><span className="dot" />{t("On")}</span>}
      </div>
      <p className="small muted">{t("Get alerts for ride updates, driver messages, new requests and support replies, even when Jatrify is closed.")}</p>
      {status === "unsupported" && <p className="small text-2">{isIOS() ? t("On iPhone: tap Share → Add to Home Screen, open Jatrify from there, then turn notifications on.") : t("This browser doesn't support notifications. Try Chrome, Edge or Firefox.")}</p>}
      {status === "blocked" && <p className="small" style={{ color: "var(--amber)" }}>{t("Notifications are blocked for this site. Click the lock icon next to the address and allow notifications.")}</p>}
      <FormError error={error} />
      {status === "off" && <button className="btn btn-gold" disabled={busy} onClick={() => turn(true)}>{busy ? <Spinner /> : <><Icon name="bell" size={16} />{t("Turn on notifications")}</>}</button>}
      {status === "on" && <button className="btn btn-ghost" disabled={busy} onClick={() => turn(false)}>{t("Turn off")}</button>}
    </div>
  );
}

export function InstallCard() {
  const [, rerender] = useState(0);
  useEffect(() => onInstallChange(() => rerender((n) => n + 1)), []);
  if (isInstalled()) return null;
  return (
    <div className="card stack">
      <b>{t("Get the Jatrify app")}</b>
      <p className="small muted">{t("Add Jatrify to your home screen. It opens full-screen like a normal app, with no app store needed.")}</p>
      {canPromptInstall() ? (
        <button className="btn btn-gold" onClick={() => promptInstall()}><Icon name="plus" size={16} />{t("Install app")}</button>
      ) : isIOS() ? (
        <p className="small text-2">{t("In Safari, tap the Share button, then “Add to Home Screen”.")}</p>
      ) : (
        <p className="small text-2">{t("Open your browser menu (⋮) and choose “Install app” or “Add to Home screen”.")}</p>
      )}
    </div>
  );
}

export const pushIsSupported = pushSupported;
