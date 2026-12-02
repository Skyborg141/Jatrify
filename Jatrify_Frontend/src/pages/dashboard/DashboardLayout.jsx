import { useState } from "react";
import { Navigate, NavLink, Outlet } from "react-router-dom";
import Icon from "../../components/Icons";
import { Avatar } from "../../components/ui";
import { useAuth } from "../../auth/AuthProvider";
import { api, enc } from "../../lib/api";
import { roleLabel } from "../../lib/format";
import usePoll from "../../hooks/usePoll";

const MENUS = {
  rider: [["trips", "list", "My trips"], ["/ride", "car", "Book a ride"]],
  driver: [["drive", "steering", "Drive"], ["vehicle", "car", "My vehicle"], ["earnings", "wallet", "Earnings"], ["trips", "list", "Trips I took"]],
  owner: [["fleet", "fleet", "Fleet"], ["drivers", "users", "Drivers", "apps"], ["reports", "clipboard", "Vehicle reports"], ["fleet-trips", "chart", "Trips & earnings"]],
  admin: [["admin", "grid", "Overview"], ["approvals", "shield", "Approvals", "vehicles"], ["safety", "siren", "Safety alerts", "incidents"], ["users", "users", "Users"], ["rides", "route", "All rides"], ["promos", "tag", "Promo codes"]],
};
export const HOME = { rider: "trips", driver: "drive", owner: "fleet", admin: "admin" };

function Sidebar() {
  const { profile, role, user } = useAuth();
  const [counts, setCounts] = useState({});
  usePoll(async () => {
    try {
      if (role === "owner") { const s = await api(`/stats/owner/${enc(user.email)}`); setCounts({ apps: s.pendingApplications }); }
      if (role === "admin") { const s = await api(`/stats/admin?admin=${enc(user.email)}`); setCounts({ vehicles: s.pendingVehicles, incidents: s.openIncidents }); }
    } catch { /* counts are optional */ }
  }, 15000, role === "owner" || role === "admin", [role]);

  const items = [...(MENUS[role] || []), ["profile", "settings", "Profile"]];
  return (
    <aside className="sidebar">
      <div className="side-profile">
        <Avatar name={profile?.name} photo={profile?.photo || user?.photoURL} />
        <div className="grow">
          <div className="bold ellipsis">{profile?.name}</div>
          <div className="tiny muted">{roleLabel(role)}</div>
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
          <p className="text-2">For security, admin accounts are switched on in the database. Add the field <span className="mono">security</span> with the value <span className="mono">adminTrueForTaxiManagement</span> to this user in MongoDB Atlas, then refresh this page.</p>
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
