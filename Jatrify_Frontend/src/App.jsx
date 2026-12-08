import { RouterProvider, createBrowserRouter } from "react-router-dom";
import { LangProvider, useLang } from "./lib/i18n";
import { ThemeProvider, useTheme } from "./lib/theme";
import AuthProvider from "./auth/AuthProvider";
import { ToastProvider } from "./components/ui";
import { PublicLayout, RequireAuth, RequireRole } from "./components/Layout";
import Home from "./pages/Home";
import Ride from "./pages/Ride";
import { Login, Signup, Welcome } from "./pages/Auth";
import NotFound from "./pages/NotFound";
import DashboardLayout, { DashboardHome } from "./pages/dashboard/DashboardLayout";
import Trips from "./pages/dashboard/Trips";
import Profile from "./pages/dashboard/Profile";
import { Drive, DriverVehicle, Earnings } from "./pages/dashboard/Driver";
import { Fleet, FleetDrivers, FleetReports, FleetTrips } from "./pages/dashboard/Owner";
import { AdminOverview, Approvals, Users, AllRides, Promos, SafetyAlerts, Payouts, LiveMap, Licences, Bonuses, GiftCards } from "./pages/dashboard/Admin";
import { Help, Support } from "./pages/dashboard/Help";
import { Plus, Groups } from "./pages/dashboard/Accounts";
import ShareTrip from "./pages/ShareTrip";

const only = (roles, el) => <RequireRole roles={roles}>{el}</RequireRole>;

const router = createBrowserRouter([
  {
    element: <PublicLayout />,
    children: [
      { index: true, element: <Home /> },
    ],
  },
  {
    element: <PublicLayout footer={false} />,
    children: [
      { path: "/ride", element: <Ride /> },
      { path: "/login", element: <Login /> },
      { path: "/signup", element: <Signup /> },
      { path: "/welcome", element: <RequireAuth><Welcome /></RequireAuth> },
      {
        path: "/dashboard",
        element: <RequireAuth><DashboardLayout /></RequireAuth>,
        children: [
          { index: true, element: <DashboardHome /> },
          { path: "trips", element: <Trips /> },
          { path: "profile", element: <Profile /> },
          { path: "drive", element: only(["driver"], <Drive />) },
          { path: "vehicle", element: only(["driver"], <DriverVehicle />) },
          { path: "earnings", element: only(["driver"], <Earnings />) },
          { path: "fleet", element: only(["owner"], <Fleet />) },
          { path: "drivers", element: only(["owner"], <FleetDrivers />) },
          { path: "reports", element: only(["owner"], <FleetReports />) },
          { path: "fleet-trips", element: only(["owner"], <FleetTrips />) },
          { path: "admin", element: only(["admin"], <AdminOverview />) },
          { path: "approvals", element: only(["admin"], <Approvals />) },
          { path: "users", element: only(["admin"], <Users />) },
          { path: "rides", element: only(["admin"], <AllRides />) },
          { path: "promos", element: only(["admin"], <Promos />) },
          { path: "safety", element: only(["admin"], <SafetyAlerts />) },
          { path: "support", element: only(["admin"], <Support />) },
          { path: "payouts", element: only(["admin"], <Payouts />) },
          { path: "live", element: only(["admin"], <LiveMap />) },
          { path: "licences", element: only(["admin"], <Licences />) },
          { path: "bonuses", element: only(["admin"], <Bonuses />) },
          { path: "gifts", element: only(["admin"], <GiftCards />) },
          { path: "help", element: <Help /> },
          { path: "plus", element: <Plus /> },
          { path: "groups", element: <Groups /> },
        ],
      },
      { path: "/trip/:token", element: <ShareTrip /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);

// Switching language redraws every page in the new language
function Routes() {
  const { lang } = useLang();
  const { theme } = useTheme();
  return <RouterProvider key={`${lang}-${theme}`} router={router} />;
}

export default function App() {
  return (
    <ThemeProvider>
    <LangProvider>
      <ToastProvider>
        <AuthProvider>
          <Routes />
        </AuthProvider>
      </ToastProvider>
    </LangProvider>
    </ThemeProvider>
  );
}
