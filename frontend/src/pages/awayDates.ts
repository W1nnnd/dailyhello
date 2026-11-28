// What the senior, family and staff away-date screens share: the reasons, the server's refusals in words, the day
// the centre is on, and the period's words.
import { ApiError } from "../api/client";
import type { AbsenceOut } from "../api/types";
import { Key, Lang, translate, Translate } from "../i18n";
import { awayDays, sgtDate } from "../utils/time";
import type { CentreClock } from "./senior/shared";

/** The same words on every page, as dictionary keys; the chosen one is sent as the reason, in the reader's language. */
export const AWAY_REASONS: readonly Key[] = [
  "common.away.reason.hospital",
  "common.away.reason.travelling",
  "common.away.reason.family",
  "common.away.reason.other",
];

/** What is stored for a chosen reason: always its English sentence, whoever chooses it, so the data is one set of words. */
export function reasonToSend(reason: Key): string {
  return translate("en", reason);
}

/** A saved reason as the reader sees it: one of the four English sentences reads in the reader's language; any other
 *  text (typed by a person, or older data) is shown as it is. */
export function reasonLabel(saved: string, t: Translate): string {
  const key = AWAY_REASONS.find((r) => translate("en", r) === saved);
  return key ? t(key) : saved;
}

export type AwayField = "start_day" | "end_day";

/** The server's refusals, said beside the field each is about. An overlap is said under the last day, below both
 *  dates; an open case for today under the first day. Each page may say a refusal in its own words. */
const AWAY_REFUSALS: Record<string, [AwayField, Key]> = {
  start_in_past: ["start_day", "common.away.refused.start_in_past"],
  bad_range: ["end_day", "common.away.refused.bad_range"],
  too_long: ["end_day", "common.away.refused.too_long"],
  overlaps: ["end_day", "common.away.refused.overlaps"],
  case_open: ["start_day", "common.away.refused.case_open"],
};

/** The refusal's code, the field it is about and the words for it, or null for any other failure. */
export function awayRefusal(err: unknown): { code: string; field: AwayField; key: Key } | null {
  if (!(err instanceof ApiError) || !AWAY_REFUSALS[err.error]) return null;
  const [field, key] = AWAY_REFUSALS[err.error];
  return { code: err.error, field, key };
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

/** "5 Dec to 8 Dec"; in Chinese "12月5日至12月8日". */
export function periodWords(a: AbsenceOut, today: string, lang: Lang): string {
  return awayDays(a.start_day, a.end_day, today, lang);
}

/** "3 Dec": the last day away. */
export function lastDayWords(a: AbsenceOut, today: string, lang: Lang): string {
  return awayDays(a.end_day, a.end_day, today, lang);
}
