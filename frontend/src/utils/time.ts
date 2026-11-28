// Singapore has no daylight saving, so Singapore time is always UTC+8.
// Each function that writes words for a reader takes the reader's language last ("en" when left out). Chinese
// dates are written from the calendar fields, so they read the same on every device: 2026年12月1日, 12月1日 周二.
import type { Lang } from "../i18n";

const SGT_OFFSET_HOURS = 8;

const ZH_WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

/** A date's UTC calendar fields in Chinese: "12月1日", or "2026年12月1日" with the year. */
function zhDate(d: Date, withYear: boolean): string {
  const monthDay = `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
  return withYear ? `${d.getUTCFullYear()}年${monthDay}` : monthDay;
}

const formatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Singapore",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const dayFormatter = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Singapore", day: "numeric", month: "short", year: "numeric" });

/** "2026-12-01T17:00:00Z" → "2 Dec 2026" (the Singapore date); in Chinese "2026年12月2日". */
export function formatSgtDay(iso: string, lang: Lang = "en"): string {
  if (lang === "zh") return zhDate(sgtWall(iso), true);
  return dayFormatter.format(new Date(iso));
}

/** "2026-12-01T11:00:00Z" → "1 Dec 2026, 19:00" (Singapore time); in Chinese "2026年12月1日 19:00". */
export function formatSgt(iso: string, lang: Lang = "en"): string {
  if (lang === "zh") return `${zhDate(sgtWall(iso), true)} ${formatSgtTime(iso)}`;
  return formatter.format(new Date(iso));
}

/** Value of <input type="datetime-local">, read as Singapore time → UTC ISO string. */
export function sgtLocalToIso(local: string): string {
  const [date, time] = local.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh - SGT_OFFSET_HOURS, mm)).toISOString();
}

/** UTC ISO string → value for <input type="datetime-local"> in Singapore time. */
export function isoToSgtLocal(iso: string): string {
  return sgtWall(iso).toISOString().slice(0, 16);
}

/** The instant shifted so its UTC fields read as Singapore wall-clock time. */
function sgtWall(iso: string): Date {
  return new Date(new Date(iso).getTime() + SGT_OFFSET_HOURS * 3600_000);
}

/** "2026-12-01T00:30:00Z" → "08:30" (Singapore time). */
export function formatSgtTime(iso: string): string {
  return sgtWall(iso).toISOString().slice(11, 16);
}

/** "2026-11-30T23:30:00Z" → "2026-12-01": the Singapore calendar date, a senior's "day". */
export function sgtDate(iso: string): string {
  return sgtWall(iso).toISOString().slice(0, 10);
}

/** "2026-11-30T23:30:00Z" → 7. */
export function sgtHour(iso: string): number {
  return sgtWall(iso).getUTCHours();
}

/** The part of the Singapore day: the greetings and the block scene (components/pictures) share it. */
export type TimeOfDay = "morning" | "day" | "evening";

/** Morning before 12:00, day until 18:00, evening after, by the Singapore clock. */
export function sgtTimeOfDay(iso: string): TimeOfDay {
  const hour = sgtHour(iso);
  if (hour < 12) return "morning";
  return hour < 18 ? "day" : "evening";
}

const dateOnly = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const weekdayOnly = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short" });
const dateNoYear = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });

function calendarDay(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

/** "2026-12-01" (a calendar date, no time) → "1 Dec 2026"; in Chinese "2026年12月1日". */
export function formatDay(day: string, lang: Lang = "en"): string {
  if (lang === "zh") return zhDate(calendarDay(day), true);
  return dateOnly.format(calendarDay(day));
}

/** "2026-12-01" → { weekday: "Tue", date: "1", short: "1 Dec", full: "Tue 1 Dec" };
 *  in Chinese { weekday: "周二", date: "1", short: "12月1日", full: "12月1日 周二" }. */
export function dayParts(day: string, lang: Lang = "en"): { weekday: string; date: string; short: string; full: string } {
  const d = calendarDay(day);
  if (lang === "zh") {
    const weekday = ZH_WEEKDAYS[d.getUTCDay()];
    const short = zhDate(d, false);
    return { weekday, date: String(d.getUTCDate()), short, full: `${short} ${weekday}` };
  }
  const weekday = weekdayOnly.format(d);
  const short = dateNoYear.format(d);
  return { weekday, date: String(d.getUTCDate()), short, full: `${weekday} ${short}` };
}

/** "26 Nov to 3 Dec", or "26 Nov" for one day: an away period's calendar dates. A date carries its year only when it
 *  is not the year of `today` ("2026-11-27"). In Chinese "11月26日至12月3日". */
export function awayDays(start: string, end: string, today: string, lang: Lang = "en"): string {
  const year = today.slice(0, 4);
  if (lang === "zh") {
    const one = (day: string) => zhDate(calendarDay(day), !day.startsWith(year));
    return start === end ? one(start) : `${one(start)}至${one(end)}`;
  }
  const one = (day: string) => (day.startsWith(year) ? dateNoYear : dateOnly).format(calendarDay(day));
  return start === end ? one(start) : `${one(start)} to ${one(end)}`;
}
