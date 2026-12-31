import { ReactNode, useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";

import { apiFetch } from "../api/client";
import type { CentreOut, Role, UserOut } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { homeFor, loginPathFor } from "../auth/RequireRole";
import { Key, useI18n } from "../i18n";
import type { TimeOfDay } from "../utils/time";
import { BrandMark } from "./Brand";
import DemoClock from "./DemoClock";
import { Words } from "./Keep";
import LanguageSwitch from "./LanguageSwitch";
import { BlockSunrise } from "./pictures";
import { roleLabels } from "../demoRoles";

const STAFF_NAV: [Key, string][] = [
  ["shell.nav.today", "/staff"],
  ["shell.nav.seniors", "/staff/seniors"],
  ["shell.nav.tasks", "/staff/tasks"],
  ["shell.nav.stock", "/staff/stock"],
  ["shell.nav.outbox", "/staff/outbox"],
  ["shell.nav.activity", "/staff/audit"],
];

/** The scale: big for seniors (signed in, or on the senior sign-in), the design system's own for everyone else. */
function scaleFor(role: Role | undefined, seniorSignIn: boolean): string {
  if (role === "senior" || (!role && seniorSignIn)) return "senior";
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

/** The wordmark: the mark and the product's name, a link home. `size` is the mark's, in px. */
function Wordmark({ to, size }: { to: string; size: number }) {
  const { t } = useI18n();
  return (
    <Link to={to} className={size > 32 ? "brand brand-large" : "brand"}>
      <BrandMark size={size} />
      <span className="brand-name">{t("common.product")}</span>
    </Link>
  );
}

interface SignedOutPageProps {
  /** The Singapore time of day, read once by the page: it draws the sky and the scene, and the page's greeting. */
  time: TimeOfDay;
  /** The page's h1, set in the sky. */
  title: string;
  lead: string;
  /** The large scale: the senior sign-in. */
  senior?: boolean;
  /** The form card, then the panel that goes with the picture (the day's timetable, what a donor will see). */
  children: ReactNode;
}

/** The frame of the sign-in and registration pages: the sky of the Singapore time of day with the wordmark, the
 *  title and the block scene, over the ground that carries the rest. Wide, the picture and its panel stand beside
 *  the form card; on a phone the sky is a short band above the form (auth.css). */
export function SignedOutPage({ time, title, lead, senior = false, children }: SignedOutPageProps) {
  return (
    <div className={`auth auth-${time} ${senior ? "senior" : ""}`}>
      <div className="auth-sky" />
      <div className="auth-brand">
        <Wordmark to="/" size={64} />
        <LanguageSwitch senior={senior} />
      </div>
      <header className="auth-hello">
        <h1 className="hello">{title}</h1>
        {/* Chinese breaks only between words here (auth.css: keep-all), so a long clause is never cut inside one */}
        <p className="sub">
          <Words text={lead} />
        </p>
      </header>
      <BlockSunrise className="auth-scene" time={time} />
      {children}
    </div>
  );
}

export default function Layout() {
  const { user, loading, logout } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const role = user?.role;
  const isStaff = role === "staff";
  const centreName = useCentreName(user);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => setMenuOpen(false), [location.pathname]); // a chosen page closes the collapsed menu
  // Only the role is needed to distinguish tabs on a projector. Names stay out of browser history.
  useEffect(() => {
    const product = t("common.product");
    document.title = role ? `${t(roleLabels[role])} · ${product}` : product;
  }, [role, t]);

  const seniorSignIn = location.pathname === "/login" && new URLSearchParams(location.search).get("mode") === "senior";

  // A stored session is still being checked: an empty bar, never a flash of the signed-out page.
  if (loading) {
    return (
      <div className="shell member" aria-busy="true">
        <header className="topbar">
          <div className="topbar-inner" />
        </header>
        <main className="column">
          <p className="loading" role="status">
            {t("common.loading")}
          </p>
        </main>
      </div>
    );
  }

  function signOut() {
    const to = loginPathFor(role ? [role] : []);
    logout();
    navigate(to);
  }

  return (
    <div className={`shell ${scaleFor(role, seniorSignIn)} ${menuOpen ? "menu-open" : ""}`}>
      {user && role ? (
        <header className="topbar">
          <div className="topbar-inner">
            <Wordmark to={homeFor(role)} size={32} />
            {isStaff && (
              <nav className="nav" id="staff-menu" aria-label={t("shell.staff_nav")}>
                {STAFF_NAV.map(([label, to]) => (
                  <NavLink key={to} to={to} end={to === "/staff"} className="nav-link">
                    {t(label)}
                  </NavLink>
                ))}
              </nav>
            )}
            <div className="whoami">
              <span className="whoami-name">
                {user.name}
                {centreName && <span className="whoami-scope">{centreName}</span>}
              </span>
              <LanguageSwitch senior={role === "senior"} />
              <button type="button" className="btn btn-ghost sign-out" onClick={signOut}>
                {t("shell.sign_out")}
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
                {t("shell.menu")}
              </button>
            )}
          </div>
          {isStaff && <DemoClock />}
        </header>
      ) : null}
      {/* Signed out, the page brings its own frame (SignedOutPage): the sky runs to the edges of the screen. */}
      <main className={user ? "column" : "signed-out"}>
        <Outlet />
      </main>
    </div>
  );
}
