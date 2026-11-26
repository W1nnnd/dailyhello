import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";

import type { Role } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { homeFor, loginPathFor } from "../auth/RequireRole";
import { BrandMark } from "./Brand";
import DemoClock from "./DemoClock";

const STAFF_NAV: [string, string][] = [
  ["Today", "/staff"],
  ["Seniors", "/staff/seniors"],
  ["Tasks", "/staff/tasks"],
  ["Stock", "/staff/stock"],
  ["Outbox", "/staff/outbox"],
  ["Activity", "/staff/audit"],
];

/** The scale for the signed-in role: big for seniors, dense for staff, comfortable on a phone for the rest. */
function scaleFor(role: Role | undefined): string {
  if (role === "senior") return "senior";
  if (role === "staff") return "staff";
  return role ? "member" : "public";
}

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const role = user?.role;

  function signOut() {
    const to = loginPathFor(role ? [role] : []);
    logout();
    navigate(to);
  }

  return (
    <div className={`shell ${scaleFor(role)}`}>
      <header className="topbar">
        <div className="topbar-inner">
          <Link to={role ? homeFor(role) : "/"} className="brand">
            <BrandMark />
            DailyHello
          </Link>
          {role === "staff" && (
            <nav className="nav" aria-label="Staff">
              {STAFF_NAV.map(([label, to]) => (
                <NavLink key={to} to={to} end={to === "/staff"}>
                  {label}
                </NavLink>
              ))}
            </nav>
          )}
          {role === "staff" && <DemoClock />}
          {user && (
            <div className="whoami">
              <span className="whoami-name">{user.name}</span>
              <button type="button" className={role === "senior" ? "btn btn-secondary" : "btn-link quiet"} onClick={signOut}>
                Sign out
              </button>
            </div>
          )}
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </div>
  );
}
