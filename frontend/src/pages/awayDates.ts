// What the senior, family and staff away-date screens share: the reasons, the server's refusals in words, the day
// the centre is on, and the period's words.
import { ApiError } from "../api/client";
import type { AbsenceOut } from "../api/types";
import { awayDays, sgtDate } from "../utils/time";
import type { CentreClock } from "./senior/shared";

/** The same words on every page; the chosen one is sent as the reason. */
export const AWAY_REASONS = ["In hospital", "Travelling", "Staying with family", "Something else"] as const;

export type AwayField = "start_day" | "end_day";

/** The server's refusals, said beside the field each is about. An overlap is said under the last day, below both
 *  dates; an open case for today under the first day. Each page may say a refusal in its own words. */
export const AWAY_REFUSALS: Record<string, [AwayField, string]> = {
  start_in_past: ["start_day", "The first day cannot be in the past"],
  bad_range: ["end_day", "The last day must be on or after the first day"],
  too_long: ["end_day", "Choose 60 days or fewer"],
  overlaps: ["end_day", "These dates overlap an away period that is already saved"],
  case_open: ["start_day", "Today's missed check-in is still open"],
};

/** The refusal's field and words (`words` replaces the words for a code), or null for any other failure. */
export function awayRefusal(err: unknown, words: Record<string, string> = {}): [AwayField, string] | null {
  if (!(err instanceof ApiError) || !AWAY_REFUSALS[err.error]) return null;
  const [field, text] = AWAY_REFUSALS[err.error];
  return [field, words[err.error] ?? text];
}

/** The two dates after the first day moves: the last day is never before it. */
export function withFirstDay(dates: Record<AwayField, string>, first: string): Record<AwayField, string> {
  return { start_day: first, end_day: first && dates.end_day && dates.end_day < first ? first : dates.end_day };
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
