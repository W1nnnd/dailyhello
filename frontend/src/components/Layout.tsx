import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";

import { apiFetch } from "../api/client";
import type { CentreOut, Role, UserOut } from "../api/types";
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

/** The scale for the signed-in role: big for seniors, the design system's own scale for everyone else. */
function scaleFor(role: Role | undefined): string {
  if (role === "senior") return "senior";
  if (role === "staff") return "staff";
  return role ? "member" : "public";
}

/** The name of the staff member's centre, from the public list of centres. */
function useCentreName(user: UserOut | null): string | null {
  const [name, setName] = useState<string | null>(null);
  const centreId = user?.role === "staff" ? user.centre_id : null;
  useEffect(() => {
    if (centreId === null) return;
    apiFetch<CentreOut[]>("/api/centres")
      .then((list) => setName(list.find((c) => c.id === centreId)?.name ?? null))
      .catch(() => setName(null));
  }, [centreId]);
  return name;
}

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const role = user?.role;
  const isStaff = role === "staff";
  const centreName = useCentreName(user);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => setMenuOpen(false), [location.pathname]); // a chosen page closes the collapsed menu

  function signOut() {
    const to = loginPathFor(role ? [role] : []);
    logout();
    navigate(to);
  }

  const wordmark = (
    <Link to={role ? homeFor(role) : "/"} className="brand">
      <BrandMark />
      DailyHello
    </Link>
  );

  return (
    <div className={`shell ${scaleFor(role)} ${menuOpen ? "menu-open" : ""}`}>
      {user && role ? (
        <header className="topbar">
          <div className="topbar-inner">
            {wordmark}
            {isStaff && (
              <nav className="nav" id="staff-menu" aria-label="Staff">
                {STAFF_NAV.map(([label, to]) => (
                  <NavLink key={to} to={to} end={to === "/staff"} className="nav-link">
                    {label}
                  </NavLink>
                ))}
              </nav>
            )}
            <div className="whoami">
              <span className="whoami-name">
                {user.name}
                {centreName && <span className="whoami-scope">{centreName}</span>}
              </span>
              <button type="button" className={role === "senior" ? "btn btn-secondary" : "btn btn-ghost"} onClick={signOut}>
                Sign out
              </button>
            </div>
            {isStaff && (
              <button
                type="button"
                className="btn btn-ghost menu-toggle"
                aria-expanded={menuOpen}
                aria-controls="staff-menu"
                onClick={() => setMenuOpen((open) => !open)}
              >
                Menu
              </button>
            )}
          </div>
          {isStaff && <DemoClock />}
        </header>
      ) : null}
      <main className="column">
        {!user && <div className="column-brand">{wordmark}</div>}
        <Outlet />
      </main>
    </div>
  );
}
