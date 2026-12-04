import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "./Icons";
import { initials } from "../lib/format";
import { t } from "../lib/i18n";

// ---------- Avatar ----------
export function Avatar({ name, photo, size = "" }) {
  const [broken, setBroken] = useState(false);
  if (photo && !broken) return <img className={`avatar ${size}`} src={photo} alt={name || ""} onError={() => setBroken(true)} />;
  return <span className={`avatar ${size}`}>{initials(name)}</span>;
}

// ---------- Loading & empty ----------
export const Spinner = ({ lg }) => <span className={`spinner ${lg ? "lg" : ""}`} role="status" aria-label={t("Loading")} />;
export const PageLoading = () => <div className="page-loading"><Spinner lg /></div>;

export function Empty({ icon = "inbox", title, children, action }) {
  return (
    <div className="empty">
      <Icon name={icon} />
      <h3>{title}</h3>
      {children && <p className="small">{children}</p>}
      {action}
    </div>
  );
}

// ---------- Status badges ----------
const STATUS = {
  scheduled: ["gold", "Scheduled"],
  requested: ["blue", "Finding driver"],
  accepted: ["gold", "Driver on the way"],
  ongoing: ["green", "On trip"],
  completed: ["gray", "Completed"],
  cancelled: ["red", "Cancelled"],
  pending: ["amber", "Pending"],
  approved: ["green", "Approved"],
  rejected: ["red", "Rejected"],
  withdrawn: ["gray", "Withdrawn"],
  unpaid: ["amber", "Payment due"],
  paid: ["green", "Paid"],
};
export function Status({ status, label }) {
  const [color, text] = STATUS[status] || ["gray", status];
  return <span className={`badge ${color}`}><span className="dot" />{label || t(text)}</span>;
}

// ---------- Stars ----------
export function Stars({ value, onChange, size }) {
  return (
    <div className="stars" role={onChange ? "radiogroup" : undefined}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" className={n <= value ? "on" : ""} onClick={onChange ? () => onChange(n) : undefined}
          aria-label={`${n} star${n > 1 ? "s" : ""}`} disabled={!onChange} style={size ? { padding: 0 } : undefined}>
          <Icon name="star" fill="currentColor" size={size} style={size ? { width: size, height: size } : undefined} />
        </button>
      ))}
    </div>
  );
}

// ---------- Modal ----------
// Dialogs render at the end of <body> (outside any form on the page). Escape closes only the top one.
const openModals = [];
export function Modal({ title, onClose, children, width }) {
  const id = useRef(Symbol("modal"));
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const me = id.current;
    openModals.push(me);
    const onKey = (e) => { if (e.key === "Escape" && openModals[openModals.length - 1] === me) close.current(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); openModals.splice(openModals.indexOf(me), 1); };
  }, []);
  return createPortal(
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={width ? { maxWidth: width } : undefined} role="dialog" aria-modal="true" aria-label={title}>
        <div className="row between" style={{ marginBottom: 18 }}>
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label={t("Close")}><Icon name="close" /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Confirm({ title, message, confirmLabel = t("Confirm"), danger, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose} width={440}>
      <p className="text-2" style={{ marginBottom: 22 }}>{message}</p>
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button className="btn btn-ghost" onClick={onClose}>{t("Go back")}</button>
        <button className={`btn ${danger ? "btn-danger" : "btn-gold"}`} disabled={busy}
          onClick={async () => { setBusy(true); try { await onConfirm(); onClose(); } finally { setBusy(false); } }}>
          {busy ? <Spinner /> : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

// ---------- Toasts ----------
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((type, title, message) => {
    const id = Math.random().toString(36).slice(2);
    setItems((l) => [...l.slice(-3), { id, type, title, message }]);
    setTimeout(() => setItems((l) => l.filter((x) => x.id !== id)), 4500);
  }, []);
  const api = useRef(null);
  if (!api.current) {
    api.current = {
      success: (title, m) => push("success", title, m),
      error: (title, m) => push("error", title, m),
      info: (title, m) => push("info", title, m),
    };
  }
  return (
    <ToastCtx.Provider value={api.current}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((x) => (
          <div key={x.id} className={`toast ${x.type}`}>
            <Icon className="ti" name={x.type === "success" ? "checkCircle" : x.type === "error" ? "alert" : "info"} />
            <div>
              <div className="bold">{x.title}</div>
              {x.message && <div className="small text-2">{x.message}</div>}
            </div>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------- Small helpers ----------
export function Stat({ label, value, icon, accent, hint }) {
  return (
    <div className={`stat ${accent ? "accent" : ""}`}>
      <div className="k">{icon && <Icon name={icon} />}{label}</div>
      <div className="v">{value}</div>
      {hint && <div className="tiny muted" style={{ marginTop: 4 }}>{hint}</div>}
    </div>
  );
}

export function RouteMini({ pickup, dropoff, stops = [] }) {
  return (
    <div className="route-mini">
      <span className="d1" /><span className="ellipsis">{pickup}</span>
      {stops.map((s, i) => (
        <span key={i} style={{ display: "contents" }}>
          <span className="ln" /><span />
          <span className="ds">{i + 1}</span><span className="ellipsis small text-2">{s}</span>
        </span>
      ))}
      <span className="ln" /><span />
      <span className="d2" /><span className="ellipsis">{dropoff}</span>
    </div>
  );
}

export function FormError({ error }) {
  return error ? <div className="form-error">{error}</div> : null;
}
