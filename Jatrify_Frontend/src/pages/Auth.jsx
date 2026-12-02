import { useMemo, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import Icon from "../components/Icons";
import MapView from "../components/MapView";
import { FormError, Spinner } from "../components/ui";
import { useAuth } from "../auth/AuthProvider";
import { placesById } from "../lib/pricing";
import useTitle from "../hooks/useTitle";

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

export function Login() {
  useTitle("Log in");
  const { login, user, profile, loading } = useAuth();
  const navigate = useNavigate();
  const { search } = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!loading && user && profile) return <Navigate to={nextPath(search)} replace />;
  const after = (p) => navigate(p ? nextPath(search) : `/welcome${search}`, { replace: true });

  return (
    <div className="auth">
      <AuthSide title="Welcome back" text="Pick up where you left off: book rides, go online, or check on your fleet." />
      <main className="auth-main">
        <form className="auth-box stack lg" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setError("");
          try { after(await login(email, password)); } catch (err) { setError(err.message); }
          setBusy(false);
        }}>
          <div>
            <h1>Log in</h1>
            <p className="muted">New to Jatrify? <Link className="link" to={`/signup${search}`}>Create an account</Link></p>
          </div>
          <GoogleButton label="Continue with Google" onDone={after} setError={setError} />
          <div className="or">or with email</div>
          <div className="field"><label className="label" htmlFor="email">Email</label>
            <input id="email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
          <div className="field"><label className="label" htmlFor="password">Password</label>
            <input id="password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
          <FormError error={error} />
          <button className="btn btn-gold btn-lg btn-block" disabled={busy}>{busy ? <Spinner /> : "Log in"}</button>
        </form>
      </main>
    </div>
  );
}

function RolePicker({ value, onChange }) {
  return (
    <div className="role-cards" role="radiogroup" aria-label="Account type">
      {ROLES.map((r) => (
        <button type="button" key={r.id} role="radio" aria-checked={value === r.id} className={`role-card ${value === r.id ? "selected" : ""}`} onClick={() => onChange(r.id)}>
          <Icon name={r.icon} /><b>{r.title}</b><span>{r.text}</span>
        </button>
      ))}
    </div>
  );
}

export function Signup() {
  useTitle("Sign up");
  const { signup, user, profile, loading } = useAuth();
  const navigate = useNavigate();
  const { search } = useLocation();
  const initialRole = new URLSearchParams(search).get("role");
  const [form, setForm] = useState({ role: ROLES.some((r) => r.id === initialRole) ? initialRole : "rider", name: "", email: "", phone: "", password: "", location: "Dhaka", photo: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  if (!loading && user && profile) return <Navigate to={nextPath(search)} replace />;

  const submit = async (e) => {
    e.preventDefault(); setError("");
    if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(form.password)) { setError("Use at least 8 characters with a letter and a number."); return; }
    if (!/^\+?[0-9 -]{10,16}$/.test(form.phone)) { setError("Enter a valid phone number, e.g. +8801XXXXXXXXX."); return; }
    setBusy(true);
    try { await signup(form); navigate(nextPath(search), { replace: true }); } catch (err) { setError(err.message); }
    setBusy(false);
  };

  return (
    <div className="auth">
      <AuthSide title="One account, every way to move" text="Ride across Dhaka, drive and earn, or put your fleet to work. Choose how you'll use Jatrify." />
      <main className="auth-main">
        <form className="auth-box stack lg" onSubmit={submit}>
          <div>
            <h1>Create your account</h1>
            <p className="muted">Already have one? <Link className="link" to={`/login${search}`}>Log in</Link></p>
          </div>
          <RolePicker value={form.role} onChange={(role) => setForm((f) => ({ ...f, role }))} />
          <GoogleButton label="Sign up with Google" setError={setError}
            onDone={(p) => navigate(p ? nextPath(search) : `/welcome?role=${form.role}`, { replace: true })} />
          <div className="or">or with email</div>
          <div className="field"><label className="label" htmlFor="name">Full name</label>
            <input id="name" className="input" value={form.name} onChange={set("name")} autoComplete="name" required /></div>
          <div className="grid two">
            <div className="field"><label className="label" htmlFor="email">Email</label>
              <input id="email" className="input" type="email" value={form.email} onChange={set("email")} autoComplete="email" required /></div>
            <div className="field"><label className="label" htmlFor="phone">Phone</label>
              <input id="phone" className="input" value={form.phone} onChange={set("phone")} placeholder="+8801XXXXXXXXX" autoComplete="tel" required /></div>
          </div>
          <div className="grid two">
            <div className="field"><label className="label" htmlFor="password">Password</label>
              <input id="password" className="input" type="password" value={form.password} onChange={set("password")} autoComplete="new-password" required />
              <span className="hint">8+ characters, a letter and a number</span></div>
            <div className="field"><label className="label" htmlFor="city">City</label>
              <select id="city" className="select input" value={form.location} onChange={set("location")}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select></div>
          </div>
          <div className="field"><label className="label" htmlFor="photo">Profile photo link <span className="muted">(optional)</span></label>
            <input id="photo" className="input" value={form.photo} onChange={set("photo")} placeholder="https://…" /></div>
          <FormError error={error} />
          <button className="btn btn-gold btn-lg btn-block" disabled={busy}>{busy ? <Spinner /> : `Sign up to ${ROLES.find((r) => r.id === form.role).title.toLowerCase()}`}</button>
        </form>
      </main>
    </div>
  );
}

export function Welcome() {
  useTitle("Welcome");
  const { user, profile, completeProfile } = useAuth();
  const navigate = useNavigate();
  const { search } = useLocation();
  const initialRole = new URLSearchParams(search).get("role");
  const [role, setRole] = useState(ROLES.some((r) => r.id === initialRole) ? initialRole : "rider");
  const [name, setName] = useState(user?.displayName || "");
  const [phone, setPhone] = useState(user?.phoneNumber || "");
  const [location, setLocation] = useState("Dhaka");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (profile) return <Navigate to={nextPath(search)} replace />;

  return (
    <div className="container" style={{ maxWidth: 560, padding: "56px 20px" }}>
      <form className="stack lg fade-in" onSubmit={async (e) => {
        e.preventDefault(); setError("");
        if (!/^\+?[0-9 -]{10,16}$/.test(phone)) { setError("Enter a valid phone number, e.g. +8801XXXXXXXXX."); return; }
        setBusy(true);
        try { await completeProfile({ name, role, phone, location }); navigate(nextPath(search), { replace: true }); } catch (err) { setError(err.message); }
        setBusy(false);
      }}>
        <div>
          <span className="eyebrow">Almost there</span>
          <h1 style={{ fontSize: 34, fontWeight: 800, marginTop: 8 }}>How will you use Jatrify?</h1>
          <p className="muted" style={{ marginTop: 6 }}>Signed in as {user?.email}. Choose one to set up your dashboard.</p>
        </div>
        <RolePicker value={role} onChange={setRole} />
        <div className="field"><label className="label" htmlFor="wname">Full name</label>
          <input id="wname" className="input" value={name} onChange={(e) => setName(e.target.value)} required /></div>
        <div className="grid two">
          <div className="field"><label className="label" htmlFor="wphone">Phone</label>
            <input id="wphone" className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+8801XXXXXXXXX" required /></div>
          <div className="field"><label className="label" htmlFor="wcity">City</label>
            <select id="wcity" className="select input" value={location} onChange={(e) => setLocation(e.target.value)}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select></div>
        </div>
        <FormError error={error} />
        <button className="btn btn-gold btn-lg btn-block" disabled={busy}>{busy ? <Spinner /> : "Continue"}</button>
      </form>
    </div>
  );
}
