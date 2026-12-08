import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import Icon from "./Icons";
import { Avatar, PageLoading } from "./ui";
import { useAuth } from "../auth/AuthProvider";
import { roleLabel } from "../lib/format";
import { AccountBanners, NotificationBell } from "./AccountBits";
import { LangSwitch, t } from "../lib/i18n";
import { ThemeSwitch } from "../lib/theme";

export function Brand() {
  return (
    <Link to="/" className="brand" aria-label={t("Jatrify home")}>
      <img src="/Logo/jatrify.png" alt="" />
      <span>Jatrify</span>
    </Link>
  );
}

function UserMenu() {
  const { profile, user, role, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const name = profile?.name || user?.displayName || user?.email;
  return (
    <div className="user-menu" ref={ref}>
      <button className="user-trigger" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={t("Account menu")}>
        <Avatar name={name} photo={profile?.photo || user?.photoURL} size="sm" />
        <span className="small bold hide-sm ellipsis" style={{ maxWidth: 120 }}>{name?.split(" ")[0]}</span>
      </button>
      {open && (
        <div className="dropdown" onClick={() => setOpen(false)}>
          <div style={{ padding: "8px 12px 12px" }}>
            <div className="bold ellipsis">{name}</div>
            <div className="tiny muted">{role ? roleLabel(role) : t("Finish setting up your account")}</div>
          </div>
          <hr className="divider" />
          <Link to="/dashboard"><Icon name="grid" />{t("Dashboard")}</Link>
          <Link to="/ride"><Icon name="car" />{t("Book a ride")}</Link>
          <Link to="/dashboard/profile"><Icon name="user" />{t("Profile")}</Link>
          <Link to="/dashboard/plus"><Icon name="gem" />{t("Jatrify Plus")}</Link>
              <Link to="/dashboard/groups"><Icon name="users" />{t("Family & business")}</Link>
              <Link to="/dashboard/help"><Icon name="lifebuoy" />{t("Help")}</Link>
          <hr className="divider" />
          <button onClick={async () => { await logout(); navigate("/"); }}><Icon name="logout" />{t("Log out")}</button>
        </div>
      )}
    </div>
  );
}

export function Navbar() {
  const { user, loading } = useAuth();
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  useEffect(() => setMenu(false), [loc.pathname, loc.hash]);
  return (
    <header className="nav">
      <div className="container">
        <Brand />
        <nav className="nav-links">
          <NavLink to="/ride">{t("Ride")}</NavLink>
          <Link to="/#drive">{t("Drive")}</Link>
          <Link to="/#fleet">{t("Fleet")}</Link>
          <Link to="/#safety">{t("Safety")}</Link>
        </nav>
        <div className="nav-right">
          <LangSwitch className="hide-sm" /><ThemeSwitch className="icon-btn theme-btn hide-sm" />
          {!loading && !user && (
            <>
              <Link to="/login" className="btn btn-ghost btn-sm hide-sm">{t("Log in")}</Link>
              <Link to="/signup" className="btn btn-white btn-sm btn-pill">{t("Sign up")}</Link>
            </>
          )}
          {!loading && user && (
            <>
              <Link to="/dashboard" className="btn btn-dark btn-sm hide-sm"><Icon name="grid" />{t("Dashboard")}</Link>
              <NotificationBell />
              <UserMenu />
            </>
          )}
          <button className="icon-btn menu-btn" onClick={() => setMenu((m) => !m)} aria-label={t("Menu")}><Icon name={menu ? "close" : "menu"} /></button>
        </div>
      </div>
      {menu && (
        <div className="mobile-menu">
          <Link to="/ride">{t("Ride")}</Link>
          <Link to="/#drive">{t("Drive")}</Link>
          <Link to="/#fleet">{t("Fleet")}</Link>
          {user ? <Link to="/dashboard">{t("Dashboard")}</Link> : <Link to="/login">{t("Log in")}</Link>}
          <div className="row" style={{ padding: "10px 0", gap: 10 }}><LangSwitch /><ThemeSwitch /></div>
        </div>
      )}
    </header>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div className="stack">
            <Brand />
            <p className="muted small" style={{ maxWidth: 320 }}>{t("Rides across Dhaka by motorbike, CNG, car and van, with upfront fares and drivers from approved fleets.")}</p>
          </div>
          <div>
            <h5>{t("Ride")}</h5>
            <Link to="/ride">{t("Book a ride")}</Link>
            <Link to="/#types">{t("Ride options")}</Link>
            <Link to="/#safety">{t("Safety")}</Link>
          </div>
          <div>
            <h5>{t("Earn")}</h5>
            <Link to="/signup?role=driver">{t("Drive with Jatrify")}</Link>
            <Link to="/signup?role=owner">{t("Add your fleet")}</Link>
          </div>
          <div>
            <h5>{t("Account")}</h5>
            <Link to="/login">{t("Log in")}</Link>
            <Link to="/signup">{t("Sign up")}</Link>
            <Link to="/dashboard">{t("Dashboard")}</Link>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} Jatrify. A portfolio project, not a real ride service.</span>
          <span>{t("Map data © OpenStreetMap contributors")}</span>
        </div>
      </div>
    </footer>
  );
}

export function PublicLayout({ footer = true }) {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const el = document.getElementById(hash.slice(1));
      if (el) { setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "start" }), 50); return; }
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);
  return (
    <>
      <Navbar />
      <AccountBanners />
      <main><Outlet /></main>
      {footer && <Footer />}
    </>
  );
}

// ---------- Route guards ----------
export function RequireAuth({ children }) {
  const { user, profile, loading, profileError } = useAuth();
  const loc = useLocation();
  if (loading) return <PageLoading />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (!profile && profileError) {
    return (
      <div className="container" style={{ padding: "80px 24px", maxWidth: 560 }}>
        <div className="card stack">
          <h2>{t("We couldn't load your account")}</h2>
          <p className="text-2">{profileError}</p>
          <button className="btn btn-gold" onClick={() => window.location.reload()}>{t("Try again")}</button>
        </div>
      </div>
    );
  }
  if (!profile && loc.pathname !== "/welcome") return <Navigate to="/welcome" replace />;
  return children;
}

export function RequireRole({ roles, children }) {
  const { role } = useAuth();
  if (!roles.includes(role)) return <Navigate to="/dashboard" replace />;
  return children;
}
