// Mirrors services/core-api/app/schemas.py (same names). Times are UTC ISO strings; dates are "YYYY-MM-DD".

export type Role = "staff" | "volunteer" | "senior" | "family" | "donor";

export interface UserOut {
  id: number;
  name: string;
  role: Role;
  centre_id: number;
}

export interface CentreOut {
  id: number;
  name: string;
}

export interface LoginIn {
  email: string;
  password: string;
}

/** `phone` is +65 followed by 8 digits; `pin` is exactly 6 digits. */
export interface SeniorLoginIn {
  phone: string;
  pin: string;
}

export interface TokenOut {
  access_token: string;
  token_type: "bearer";
  user: UserOut;
}

export interface RegisterDonorIn {
  name: string;
  email: string;
  password: string;
  centre_id: number;
}

/** `set_to` must carry a timezone, e.g. "2026-12-01T10:00:00+08:00". */
export interface DemoClockIn {
  set_to: string;
}

export interface DemoClockOut {
  now: string;
  offset_minutes: number;
  is_demo: boolean;
}
