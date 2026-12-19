import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import BottomNav from "./components/BottomNav.jsx";
import Home from "./pages/Home.jsx";
import Landing from "./pages/Landing.jsx";
import SportPage from "./pages/SportPage.jsx";
import Register from "./pages/Register.jsx";
import Auth from "./pages/Auth.jsx";
import { Privacy, DeleteAccount } from "./pages/Legal.jsx";
import Profile from "./pages/Profile.jsx";
import AdminHome from "./pages/admin/AdminHome.jsx";
import Tournaments from "./pages/admin/Tournaments.jsx";
import TournamentPage from "./pages/admin/TournamentPage.jsx";
import CategoryPage from "./pages/admin/CategoryPage.jsx";
import Players from "./pages/admin/Players.jsx";
import Settings from "./pages/admin/Settings.jsx";
import Organisers from "./pages/admin/Organisers.jsx";
import Password from "./pages/admin/Password.jsx";
import MyMatches from "./pages/MyMatches.jsx";
import Records from "./pages/Records.jsx";
import Desk from "./pages/admin/Desk.jsx";
import Import from "./pages/admin/Import.jsx";
import Reports from "./pages/admin/Reports.jsx";
import Announcements from "./pages/admin/Announcements.jsx";
import Activity from "./pages/admin/Activity.jsx";
import Config from "./pages/admin/Config.jsx";
import Placeholder from "./pages/Placeholder.jsx";
import { useDb, me, isAdmin, isStaff, isStaffAccount, can, canManage } from "./lib/db.js";

// Anyone who runs part of a tournament (setup, draws or scores) can open the tournament screens; each control checks its own permission.
const SETUP = ["categories", "draws", "scores"];
const AUTH_PATHS = ["/login", "/signup", "/staff"];
// Readable by anyone, signed in or not (Google Play requires a public privacy policy and a way to delete the account).
const PUBLIC_PATHS = ["/privacy", "/delete-account"];

// The app opens on the Tracklex landing page (logo, Sign in, New registration) at "/". Visitors who choose
// "Continue without signing in" can browse read-only. Any other page needs an account or guest browsing.
function Gate({ children }) {
  const db = useDb();
  const loc = useLocation();
  const signedIn = !!me(db);
  const onAuth = AUTH_PATHS.includes(loc.pathname);
  // Staff pages send signed-out visitors to the staff sign-in; everything else goes to the player sign-in.
  if (!signedIn && !db.guest && !onAuth && !PUBLIC_PATHS.includes(loc.pathname) && loc.pathname !== "/")
    return <Navigate to={loc.pathname.startsWith("/admin") ? "/staff" : "/login"} state={{ from: loc.pathname }} replace />;
  if (signedIn && onAuth) return <Navigate to={isStaffAccount(db) ? "/admin" : "/"} replace />;
  return children;
}

// Staff = admin or organiser. adminOnly pages send organisers back to their dashboard.
function StaffOnly({ children, adminOnly = false, need = null, accountOnly = false }) {
  const db = useDb();
  const loc = useLocation();
  if (!me(db)) return <Navigate to="/staff" state={{ from: loc.pathname }} replace />;
  if (!isStaff(db)) return <Navigate to="/" replace />;
  if (accountOnly && !isStaffAccount(db)) return <Navigate to="/admin" replace />;
  if (adminOnly && !isAdmin(db)) return <Navigate to="/admin" replace />;
  // need: one permission key, or a list of which any one is enough
  const needs = need ? [].concat(need) : [];
  if (needs.length && !needs.some((k) => can(db, "table-tennis", k))) return <Navigate to="/admin" replace />;
  return children;
}

export default function App() {
  const loc = useLocation();
  const db = useDb();
  // Signed out and not browsing as a guest: "/" shows the landing page, without the bottom bar.
  const welcome = loc.pathname === "/" && !me(db) && !db.guest;
  return (
    <div className="min-h-screen pb-32">
      {db.error && (
        <p role="alert" className="bg-warn-bg px-4 py-2 text-center text-xs font-bold text-warn">{db.error}</p>
      )}
      <Gate>
        <Routes>
          <Route path="/" element={welcome ? <Landing /> : <Home />} />
          <Route path="/sport/table-tennis/register" element={<Register />} />
          <Route path="/sport/:slug" element={<SportPage />} />
          <Route path="/sport/:slug/t/:tid" element={<SportPage />} />
          <Route path="/register" element={<Navigate to="/sport/table-tennis/register" replace />} />
          <Route path="/login" element={<Auth initialMode="login" />} />
          <Route path="/signup" element={<Auth initialMode="register" />} />
          <Route path="/staff" element={<Auth initialMode="staff" />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/delete-account" element={<DeleteAccount />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/my-matches" element={<MyMatches />} />
          <Route path="/records" element={<Records />} />
          <Route path="/admin" element={<StaffOnly><AdminHome /></StaffOnly>} />
          <Route path="/admin/tournaments" element={<StaffOnly need={SETUP}><Tournaments /></StaffOnly>} />
          <Route path="/admin/tournaments/:tid" element={<StaffOnly need={SETUP}><TournamentPage /></StaffOnly>} />
          <Route path="/admin/categories/:cid" element={<StaffOnly need={SETUP}><CategoryPage /></StaffOnly>} />
          <Route path="/admin/players" element={<StaffOnly need="entries"><Players /></StaffOnly>} />
          <Route path="/admin/desk" element={<StaffOnly need="entries"><Desk /></StaffOnly>} />
          <Route path="/admin/import" element={<StaffOnly need="entries"><Import /></StaffOnly>} />
          <Route path="/admin/reports" element={<StaffOnly><Reports /></StaffOnly>} />
          <Route path="/admin/announcements" element={<StaffOnly><Announcements /></StaffOnly>} />
          <Route path="/admin/activity" element={<StaffOnly adminOnly><Activity /></StaffOnly>} />
          <Route path="/admin/config" element={<StaffOnly adminOnly><Config /></StaffOnly>} />
          <Route path="/admin/settings" element={<StaffOnly adminOnly><Settings /></StaffOnly>} />
          <Route path="/admin/organisers" element={<StaffOnly adminOnly><Organisers /></StaffOnly>} />
          <Route path="/admin/password" element={<StaffOnly accountOnly><Password /></StaffOnly>} />
          <Route path="*" element={<Placeholder title="Not found" note="Use the tabs below to get back on track." />} />
        </Routes>
      </Gate>
      {!AUTH_PATHS.includes(loc.pathname) && !welcome && !(PUBLIC_PATHS.includes(loc.pathname) && !me(db) && !db.guest) && <BottomNav />}
    </div>
  );
}
