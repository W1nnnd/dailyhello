// Test helpers for the senior pages: a signed-in senior, the centre's clock at a Singapore time, and the day's
// meal cut-offs. The day is 1 Dec 2026; Singapore is UTC+8, so 08:30 SGT is 00:30 UTC.
import { TOKEN_KEY } from "../api/client";
import type { DemoClockOut, MealOptionsOut, SeniorTodayOut } from "../api/types";
import { me } from "./app";
import { mockApi } from "./mockApi";
import { testUser } from "./users";

// No `language`: the screen keeps the language a test renders in (`renderAt(path, { lang: "zh" })`).
export const SENIOR = testUser({ id: 114, name: "Tan Ah Mei", role: "senior", centre_id: 6 });

/** "08:30" → the UTC instant of 08:30 on 1 Dec 2026 in Singapore. */
export function sgt(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(2026, 11, 1, h - 8, m)).toISOString();
}

export function clockAt(hhmm: string): DemoClockOut {
  return { now: sgt(hhmm), offset_minutes: 0, is_demo: true };
}

export const CENTRES = [
  { id: "redhill-85", name: "Redhill Food Centre", address: "Blk 85, Redhill Lane", distance_m: 80 },
  { id: "redhill-79", name: "Redhill Market", address: "Blk 79, Redhill Lane", distance_m: 150 },
  { id: "bmv-115", name: "Bukit Merah View Food Centre", address: "Blk 115, Bukit Merah View", distance_m: 374 },
];

export function mealOptions(meal: "lunch" | "dinner", creditCents = 2150): MealOptionsOut {
  return {
    centres: CENTRES,
    credit_left_cents: creditCents,
    order_closes_at: sgt(meal === "lunch" ? "10:30" : "15:30"),
  };
}

export const EMPTY_DAY: SeniorTodayOut = { checked_in_at: null, mood: null, visits: [], meals: [], goods: [] };
export const CHECKED_IN_DAY: SeniorTodayOut = { ...EMPTY_DAY, checked_in_at: sgt("08:31") };

/** Signs a senior in and answers the shell's and the centre clock's calls; `routes` add or override the rest. */
export function signedInAsSenior(time: string, routes: Record<string, unknown> = {}) {
  sessionStorage.setItem(TOKEN_KEY, "token");
  return mockApi({
    "GET /api/auth/me": me(SENIOR),
    "GET /api/demo-clock": clockAt(time),
    "GET /api/me/meal-options?meal=lunch": mealOptions("lunch"),
    "GET /api/me/meal-options?meal=dinner": mealOptions("dinner"),
    "GET /api/seniors/114/absences": [],
    ...routes,
  });
}

export { renderAt } from "./app";
