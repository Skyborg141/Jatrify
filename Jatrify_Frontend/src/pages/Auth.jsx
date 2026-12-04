import { useMemo, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import Icon from "../components/Icons";
import MapView from "../components/MapView";
import { FormError, Spinner } from "../components/ui";
import { useAuth } from "../auth/AuthProvider";
import { placesById } from "../lib/pricing";
import useTitle from "../hooks/useTitle";
import { LangSwitch, t } from "../lib/i18n";

// A referral code from a shared link (?ref=CODE) is kept until the account is created
const REF_KEY = "jatrify:ref";
function useReferral(search) {
  const fromLink = (new URLSearchParams(search).get("ref") || "").toUpperCase();
  let stored = "";
  try { if (fromLink) sessionStorage.setItem(REF_KEY, fromLink); stored = sessionStorage.getItem(REF_KEY) || ""; } catch { /* private mode */ }
  return useState(fromLink || stored);
}
function ReferralField({ value, onChange, id }) {
  const [open, setOpen] = useState(!!value);
  if (!open) return <button type="button" className="link-btn" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}><Icon name="gift" size={16} />{t("Have a referral code?")}</button>;
  return (
    <div className="field"><label className="label" htmlFor={id}>{t("Referral code")} <span className="muted">({t("optional")})</span></label>
      <input id={id} className="input mono" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} maxLength={10} placeholder="ABCDE123" />
      <span className="hint">{t("You'll get ৳50 Jatrify credit.")}</span></div>
  );
}

const ROLES = [
  { id: "rider", icon: "user", title: "Ride", text: "Book trips around Dhaka" },
  { id: "driver", icon: "steering", title: "Drive", text: "Drive a fleet vehicle and earn" },
  { id: "owner", icon: "fleet", title: "Own a fleet", text: "List vehicles, pick drivers" },
];
const CITIES = ["Dhaka", "Chattogram", "Gazipur", "Narayanganj", "Sylhet", "Rajshahi", "Khulna", "Other"];

const GoogleLogo = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2c-2 1.5-4.5 2.4-7.2 2.4-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>
);

function AuthSide({ title, text }) {
  const points = useMemo(() => ["uttara", "airport", "gulshan2", "banani", "bracu", "mirpur10", "dhanmondi", "motijheel", "farmgate", "bashundhara", "mohammadpur", "khilgaon"]
    .map((id) => ({ ...placesById[id], kind: "dot" })), []);
  return (
    <aside className="auth-side">
      <MapView points={points} padding={60} />
      <div className="over">
        <h2 style={{ fontSize: 26, fontWeight: 800 }}>{title}</h2>
        <p className="text-2" style={{ marginTop: 8 }}>{text}</p>
      </div>
    </aside>
  );
}

const nextPath = (search, fallback = "/dashboard") => {
  const n = new URLSearchParams(search).get("next");
  return n && n.startsWith("/") ? n : fallback;
};

function GoogleButton({ label, onDone, setError }) {
  const { loginWithGoogle } = useAuth();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className="btn btn-lg btn-block google-btn" disabled={busy}
      onClick={async () => {
        setBusy(true); setError("");
        try { onDone(await loginWithGoogle()); } catch (err) { setError(err.message); }
        setBusy(false);
      }}>
      {busy ? <Spinner /> : <><GoogleLogo />{label}</>}
    </button>
  );
}

// Password box with a show/hide button
export function PasswordInput({ id, value, onChange, autoComplete, placeholder, required = true }) {
  const [show, setShow] = useState(false);
  return (
    <div className="pw-wrap">
      <input id={id} className="input" type={show ? "text" : "password"} autoComplete={autoComplete} value={value} onChange={onChange} placeholder={placeholder} required={required} />
      <button type="button" className="pw-eye" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"} title={show ? "Hide password" : "Show password"}>
        <Icon name={show ? "eyeOff" : "eye"} size={18} />
      </button>
    </div>
  );
}

function ForgotPassword({ initialEmail, onBack }) {
  const { resetPassword } = useAuth();
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  if (sent) {
    return (
      <div className="auth-box stack lg fade-in">
        <span className="icon-btn" style={{ width: 56, height: 56, background: "var(--gold-soft)", color: "var(--gold)", border: 0 }}><Icon name="mail" size={26} /></span>
        <div>
          <h1>{t("Check your email")}</h1>
          <p className="muted">{t("If {email} has a Jatrify password, a reset link is on its way. It works for 1 hour.", { email })}</p>
        </div>
        <div className="panel small text-2 stack sm">
          <span>{t("• Not there in a few minutes? Check your Spam or Promotions folder.")}</span>
          <span>• {t("Signed up with Google? You don't have a Jatrify password. Use Continue with Google instead.")}</span>
        </div>
        <button type="button" className="btn btn-gold btn-lg btn-block" onClick={onBack}>{t("Back to log in")}</button>
        <button type="button" className="link-btn" style={{ alignSelf: "center" }} onClick={() => setSent(false)}>{t("Use a different email")}</button>
      </div>
    );
  }
  return (
    <form className="auth-box stack lg fade-in" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError("");
      try { await resetPassword(email); setSent(true); } catch (err) { setError(err.message); }
      setBusy(false);
    }}>
      <div>
        <h1>{t("Reset your password")}</h1>
        <p className="muted">{t("Enter the email you use for Jatrify and we'll send you a link to choose a new password.")}</p>
      </div>
      <div className="field"><label className="label" htmlFor="remail">{t("Email")}</label>
        <input id="remail" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></div>
      <FormError error={error} />
      <button className="btn btn-gold btn-lg btn-block" disabled={busy}>{busy ? <Spinner /> : "Send reset link"}</button>
      <button type="button" className="link-btn" style={{ alignSelf: "center" }} onClick={onBack}><Icon name="arrowLeft" size={16} />{t("Back to log in")}</button>
    </form>
  );
}

export function Login() {
  useTitle(t("Log in"));
  const { login, user, profile, loading } = useAuth();
  const navigate = useNavigate();
  const { search } = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [forgot, setForgot] = useState(false);

  if (!loading && user && profile) return <Navigate to={nextPath(search)} replace />;
  const after = (p) => navigate(p ? nextPath(search) : `/welcome${search}`, { replace: true });

  return (
    <div className="auth">
      <div className="auth-lang"><LangSwitch /></div>
      <AuthSide title={t("Welcome back")} text={t("Pick up where you left off: book rides, go online, or check on your fleet.")} />
      <main className="auth-main">
        {forgot ? <ForgotPassword initialEmail={email} onBack={() => { setForgot(false); setError(""); }} /> : (
        <form className="auth-box stack lg" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setError("");
          try { after(await login(email, password)); } catch (err) { setError(err.message); }
          setBusy(false);
        }}>
          <div>
            <h1>{t("Log in")}</h1>
            <p className="muted">{t("New to Jatrify?")} <Link className="link" to={`/signup${search}`}>{t("Create an account")}</Link></p>
          </div>
          <GoogleButton label={t("Continue with Google")} onDone={after} setError={setError} />
          <div className="or">{t("or with email")}</div>
          <div className="field"><label className="label" htmlFor="email">{t("Email")}</label>
            <input id="email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
          <div className="field">
            <div className="row between"><label className="label" htmlFor="password">{t("Password")}</label>
              <button type="button" className="link-btn small" onClick={() => setForgot(true)}>{t("Forgot password?")}</button></div>
            <PasswordInput id="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          <FormError error={error} />
          <button className="btn btn-gold btn-lg btn-block" disabled={busy}>{busy ? <Spinner /> : "Log in"}</button>
        </form>
        )}
      </main>
    </div>
  );
}

function RolePicker({ value, onChange }) {
  return (
    <div className="role-cards" role="radiogroup" aria-label={t("Account type")}>
      {ROLES.map((r) => (
        <button type="button" key={r.id} role="radio" aria-checked={value === r.id} className={`role-card ${value === r.id ? "selected" : ""}`} onClick={() => onChange(r.id)}>
          <Icon name={r.icon} /><b>{t(r.title)}</b><span>{t(r.text)}</span>
        </button>
      ))}
    </div>
  );
}

export function Signup() {
  useTitle(t("Sign up"));
  const { signup, user, profile, loading } = useAuth();
  const navigate = useNavigate();
  const { search } = useLocation();
  const initialRole = new URLSearchParams(search).get("role");
  const [form, setForm] = useState({ role: ROLES.some((r) => r.id === initialRole) ? initialRole : "rider", name: "", email: "", phone: "", password: "", location: "Dhaka", photo: "" });
  const [referral, setReferral] = useReferral(search);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  if (!loading && user && profile) return <Navigate to={nextPath(search)} replace />;

  const submit = async (e) => {
    e.preventDefault(); setError("");
    if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(form.password)) { setError(t("Use at least 8 characters with a letter and a number.")); return; }
    if (!/^\+?[0-9 -]{10,16}$/.test(form.phone)) { setError(t("Enter a valid phone number, e.g. +8801XXXXXXXXX.")); return; }
    setBusy(true);
    try { await signup({ ...form, referralCode: referral.trim() || undefined }); try { sessionStorage.removeItem(REF_KEY); } catch { /* ignore */ } navigate(nextPath(search), { replace: true }); } catch (err) { setError(err.message); }
    setBusy(false);
  };

  return (
    <div className="auth">
      <div className="auth-lang"><LangSwitch /></div>
      <AuthSide title={t("One account, every way to move")} text={t("Ride across Dhaka, drive and earn, or put your fleet to work. Choose how you'll use Jatrify.")} />
      <main className="auth-main">
        <form className="auth-box stack lg" onSubmit={submit}>
          <div>
            <h1>{t("Create your account")}</h1>
            <p className="muted">{t("Already have one?")} <Link className="link" to={`/login${search}`}>{t("Log in")}</Link></p>
          </div>
          <RolePicker value={form.role} onChange={(role) => setForm((f) => ({ ...f, role }))} />
          <GoogleButton label={t("Sign up with Google")} setError={setError}
            onDone={(p) => navigate(p ? nextPath(search) : `/welcome?role=${form.role}`, { replace: true })} />
          <div className="or">{t("or with email")}</div>
          <div className="field"><label className="label" htmlFor="name">{t("Full name")}</label>
            <input id="name" className="input" value={form.name} onChange={set("name")} autoComplete="name" required /></div>
          <div className="grid two">
            <div className="field"><label className="label" htmlFor="email">{t("Email")}</label>
              <input id="email" className="input" type="email" value={form.email} onChange={set("email")} autoComplete="email" required /></div>
            <div className="field"><label className="label" htmlFor="phone">{t("Phone")}</label>
              <input id="phone" className="input" value={form.phone} onChange={set("phone")} placeholder="+8801XXXXXXXXX" autoComplete="tel" required /></div>
          </div>
          <div className="grid two">
            <div className="field"><label className="label" htmlFor="password">{t("Password")}</label>
              <PasswordInput id="password" value={form.password} onChange={set("password")} autoComplete="new-password" />
              <span className="hint">{t("8+ characters, a letter and a number")}</span></div>
            <div className="field"><label className="label" htmlFor="city">{t("City")}</label>
              <select id="city" className="select input" value={form.location} onChange={set("location")}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select></div>
          </div>
          <div className="field"><label className="label" htmlFor="photo">{t("Profile photo link")} <span className="muted">({t("optional")})</span></label>
            <input id="photo" className="input" value={form.photo} onChange={set("photo")} placeholder="https://…" /></div>
          <ReferralField id="ref" value={referral} onChange={setReferral} />
          <FormError error={error} />
          <button className="btn btn-gold btn-lg btn-block" disabled={busy}>{busy ? <Spinner /> : t({ rider: "Sign up to ride", driver: "Sign up to drive", owner: "Sign up to own a fleet" }[form.role])}</button>
        </form>
      </main>
    </div>
  );
}

export function Welcome() {
  useTitle(t("Welcome"));
  const { user, profile, completeProfile } = useAuth();
  const navigate = useNavigate();
  const { search } = useLocation();
  const initialRole = new URLSearchParams(search).get("role");
  const [role, setRole] = useState(ROLES.some((r) => r.id === initialRole) ? initialRole : "rider");
  const [name, setName] = useState(user?.displayName || "");
  const [phone, setPhone] = useState(user?.phoneNumber || "");
  const [location, setLocation] = useState("Dhaka");
  const [referral, setReferral] = useReferral(search);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (profile) return <Navigate to={nextPath(search)} replace />;

  return (
    <div className="container" style={{ maxWidth: 560, padding: "56px 20px" }}>
      <form className="stack lg fade-in" onSubmit={async (e) => {
        e.preventDefault(); setError("");
        if (!/^\+?[0-9 -]{10,16}$/.test(phone)) { setError(t("Enter a valid phone number, e.g. +8801XXXXXXXXX.")); return; }
        setBusy(true);
        try { await completeProfile({ name, role, phone, location, referralCode: referral.trim() || undefined }); try { sessionStorage.removeItem(REF_KEY); } catch { /* ignore */ } navigate(nextPath(search), { replace: true }); } catch (err) { setError(err.message); }
        setBusy(false);
      }}>
        <div>
          <span className="eyebrow">{t("Almost there")}</span>
          <h1 style={{ fontSize: 34, fontWeight: 800, marginTop: 8 }}>{t("How will you use Jatrify?")}</h1>
          <p className="muted" style={{ marginTop: 6 }}>{t("Signed in as {email}. Choose one to set up your dashboard.", { email: user?.email })}</p>
        </div>
        <RolePicker value={role} onChange={setRole} />
        <div className="field"><label className="label" htmlFor="wname">{t("Full name")}</label>
          <input id="wname" className="input" value={name} onChange={(e) => setName(e.target.value)} required /></div>
        <div className="grid two">
          <div className="field"><label className="label" htmlFor="wphone">{t("Phone")}</label>
            <input id="wphone" className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+8801XXXXXXXXX" required /></div>
          <div className="field"><label className="label" htmlFor="wcity">{t("City")}</label>
            <select id="wcity" className="select input" value={location} onChange={(e) => setLocation(e.target.value)}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select></div>
        </div>
        <ReferralField id="wref" value={referral} onChange={setReferral} />
        <FormError error={error} />
        <button className="btn btn-gold btn-lg btn-block" disabled={busy}>{busy ? <Spinner /> : "Continue"}</button>
      </form>
    </div>
  );
}
