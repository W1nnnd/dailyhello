import { ReactNode } from "react";
import { Navigate } from "react-router-dom";

import type { Role } from "../api/types";
import { useI18n } from "../i18n";
import { useAuth } from "./AuthContext";

export const HOME_BY_ROLE: Record<Role, string> = {
  senior: "/senior",
  family: "/family",
  volunteer: "/volunteer",
  donor: "/donor",
  staff: "/staff",
};

export function homeFor(role: Role): string {
  return HOME_BY_ROLE[role];
}

/** Where a signed-out visitor signs in; a senior page opens the phone-and-PIN form. */
export function loginPathFor(roles: Role[]): string {
  return roles.length === 1 && roles[0] === "senior" ? "/login?mode=senior" : "/login";
}

export function Loading() {
  const { t } = useI18n();
  return <p className="muted loading">{t("common.loading")}</p>;
}

/** Signed out → sign in; signed in with another role → that person's own home. */
export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  if (!user) return <Navigate to={loginPathFor(roles)} replace />;
  if (!roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return <>{children}</>;
}

/** `/`: each role's home. */
export function RoleHome() {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  return <Navigate to={user ? homeFor(user.role) : "/login"} replace />;
}
