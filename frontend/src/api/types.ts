// Mirrors services/core-api/app/schemas.py. Times are UTC ISO strings.

export type Role = "staff" | "volunteer" | "senior" | "family" | "donor";

export interface UserOut {
  id: number;
  name: string;
  role: Role;
}

export interface TokenOut {
  access_token: string;
  token_type: "bearer";
  user: UserOut;
}
