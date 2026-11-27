// What the senior, family and staff away-date screens share: the reasons, the server's refusals in words, the day
// the centre is on, and the period's words.
import { ApiError } from "../api/client";
import type { AbsenceOut } from "../api/types";
import { awayDays, sgtDate } from "../utils/time";
import type { CentreClock } from "./senior/shared";

/** The same words on every page; the chosen one is sent as the reason. */
export const AWAY_REASONS = ["In hospital", "Travelling", "Staying with family", "Something else"] as const;

export type AwayField = "start_day" | "end_day";

/** The server's date rules, said beside the field each is about. An overlap is said under the last day, below both
 *  dates; the senior page says it in its own words (`overlapWords`). */
export const AWAY_REFUSALS: Record<string, [AwayField, string]> = {
  start_in_past: ["start_day", "The first day cannot be in the past"],
  bad_range: ["end_day", "The last day must be on or after the first day"],
  too_long: ["end_day", "Choose 60 days or fewer"],
  overlaps: ["end_day", "These dates overlap an away period that is already saved"],
};

/** The refusal's field and words, or null for any other failure. */
export function awayRefusal(err: unknown, overlapWords?: string): [AwayField, string] | null {
  if (!(err instanceof ApiError)) return null;
  if (err.error === "overlaps" && overlapWords) return ["end_day", overlapWords];
  return AWAY_REFUSALS[err.error] ?? null;
}

export function absencesPath(seniorId: number): string {
  return `/api/seniors/${seniorId}/absences`;
}

/** Today's Singapore date ("2026-12-01") on the centre's clock; on the browser's if the clock could not be read. */
export function todayOn(clock: CentreClock | null | undefined): string {
  return sgtDate(new Date(clock ? clock.now() : Date.now()).toISOString());
}

/** "5 Dec to 8 Dec" */
export function periodWords(a: AbsenceOut, today: string): string {
  return awayDays(a.start_day, a.end_day, today);
}

/** "3 Dec": the last day away. */
export function lastDayWords(a: AbsenceOut, today: string): string {
  return awayDays(a.end_day, a.end_day, today);
}
