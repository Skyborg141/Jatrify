import { useState } from "react";
import { Navigate, NavLink, Outlet } from "react-router-dom";
import Icon from "../../components/Icons";
import { Avatar } from "../../components/ui";
import { useAuth } from "../../auth/AuthProvider";
import { api, enc } from "../../lib/api";
import { roleLabel } from "../../lib/format";
import usePoll from "../../hooks/usePoll";
import { t } from "../../lib/i18n";

const MENUS = {
  rider: [["trips", "list", "My trips"], ["/ride", "car", "Book a ride"], ["plus", "gem", "Jatrify Plus"], ["groups", "users", "Family & business"], ["help", "lifebuoy", "Help", "help"]],
  driver: [["drive", "steering", "Drive"], ["vehicle", "car", "My vehicle"], ["earnings", "wallet", "Earnings"], ["trips", "list", "Trips I took"], ["help", "lifebuoy", "Help", "help"]],
  owner: [["fleet", "fleet", "Fleet"], ["drivers", "users", "Drivers", "apps"], ["reports", "clipboard", "Vehicle reports"], ["fleet-trips", "chart", "Trips & earnings"], ["help", "lifebuoy", "Help", "help"]],
  admin: [["admin", "grid", "Overview"], ["live", "map", "Live map"], ["approvals", "shield", "Approvals", "vehicles"], ["safety", "siren", "Safety alerts", "incidents"], ["support", "lifebuoy", "Support", "tickets"], ["users", "users", "Users"], ["rides", "route", "All rides"], ["licences", "card", "Licences", "licences"], ["payouts", "wallet", "Payouts"], ["bonuses", "trophy", "Bonuses"], ["promos", "tag", "Promo codes"], ["gifts", "ticket", "Gift cards"]],
};
export const HOME = { rider: "trips", driver: "drive", owner: "fleet", admin: "admin" };

function Sidebar() {
  const { profile, role, user } = useAuth();
  const [counts, setCounts] = useState({});
  usePoll(async () => {
    try {
      if (role === "owner") { const s = await api(`/stats/owner/${enc(user.email)}`); setCounts((c) => ({ ...c, apps: s.pendingApplications })); }
      if (role === "admin") { const s = await api(`/stats/admin?admin=${enc(user.email)}`); setCounts({ vehicles: s.pendingVehicles, incidents: s.openIncidents, tickets: s.openTickets, licences: s.pendingLicences }); }
      else { const l = await api(`/tickets?email=${enc(user.email)}`); setCounts((c) => ({ ...c, help: l.filter((x) => x.userUnread).length })); }
    } catch { /* counts are optional */ }
  }, 20000, !!role && !!user, [role]);

  const items = [...(MENUS[role] || []), ["profile", "settings", "Profile"]].map(([a, b, label, c]) => [a, b, t(label), c]);
  return (
    <aside className="sidebar">
      <div className="side-profile">
        <Avatar name={profile?.name} photo={profile?.photo || user?.photoURL} />
        <div className="grow">
          <div className="bold ellipsis">{profile?.name}</div>
          <div className="tiny muted">{roleLabel(role)}{profile?.suspended ? ` · ${t("Suspended")}` : ""}</div>
        </div>
      </div>
      {items.map(([to, icon, label, count]) => (
        <NavLink key={to} to={to.startsWith("/") ? to : `/dashboard/${to}`} className={({ isActive }) => `side-link ${isActive ? "active" : ""}`}>
          <Icon name={icon} /><span>{label}</span>
          {count && counts[count] > 0 && <span className="count">{counts[count]}</span>}
        </NavLink>
      ))}
    </aside>
  );
}

export default function DashboardLayout() {
  const { profile } = useAuth();
  if (profile?.role === "admin" && !profile.isAdmin) {
    return (
      <div className="container" style={{ padding: "80px 20px", maxWidth: 600 }}>
        <div className="card stack">
          <span className="badge amber" style={{ alignSelf: "flex-start" }}><span className="dot" />Waiting for activation</span>
          <h2>Admin access isn't active yet</h2>
          <p className="text-2">For security, admin accounts are switched on in the database. In MongoDB Atlas, add the field <span className="mono">security</span> with your admin code to this user, then log out and back in.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="dash">
      <Sidebar />
      <section className="dash-main"><Outlet /></section>
    </div>
  );
}

export function DashboardHome() {
  const { role } = useAuth();
  return <Navigate to={`/dashboard/${HOME[role] || "profile"}`} replace />;
}

export function PageHead({ title, sub, children }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p className="muted" style={{ marginTop: 4 }}>{sub}</p>}
      </div>
      {children && <div className="row wrap">{children}</div>}
    </div>
  );
}
