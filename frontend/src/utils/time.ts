// Singapore has no daylight saving, so Singapore time is always UTC+8.
const SGT_OFFSET_HOURS = 8;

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

/** "2026-12-01T17:00:00Z" → "2 Dec 2026" (the Singapore date). */
export function formatSgtDay(iso: string): string {
  return dayFormatter.format(new Date(iso));
}

/** "2026-12-01T11:00:00Z" → "1 Dec 2026, 19:00" (Singapore time). */
export function formatSgt(iso: string): string {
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
  const shifted = new Date(new Date(iso).getTime() + SGT_OFFSET_HOURS * 3600_000);
  return shifted.toISOString().slice(0, 16);
}
