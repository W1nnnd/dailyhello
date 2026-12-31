import { useCallback, useEffect, useRef, useState } from "react";

import { apiFetch, postJson } from "../api/client";
import type { DemoClockIn, DemoClockOut } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { Key, useI18n } from "../i18n";
import { formatSgtTime, sgtDate } from "../utils/time";
import { errorText } from "./ErrorMessage";

/** Fired on window after the demo clock moves, so open pages can reload what depends on the time. */
export const DEMO_CLOCK_EVENT = "dh:demo-clock-changed";

// These are the moments in the rehearsal, not assertions that the corresponding actions took place.
const QUICK_TIMES: [string, Key][] = [
  ["08:30", "staff.today.col.checkin"],
  ["10:00", "staff.case.family"],
  ["11:00", "donor.register.centre"],
  ["12:00", "common.meal.lunch"],
];

interface Reading {
  out: DemoClockOut;
  fetchedAt: number;
}

/** Staff of the demo centre only: shows the centre's time and moves it for the demo. */
export default function DemoClock() {
  const { user } = useAuth();
  const { t } = useI18n();
  const isStaff = user?.role === "staff";
  const [reading, setReading] = useState<Reading | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [, setTick] = useState(0);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const id = ++latest.current;
    const out = await apiFetch<DemoClockOut>("/api/demo-clock");
    if (id === latest.current) setReading({ out, fetchedAt: Date.now() });
  }, []);

  useEffect(() => {
    if (!isStaff || busy) return;
    const sync = () => load().catch(() => undefined);
    if (!reading) sync();
    window.addEventListener("focus", sync);
    return () => window.removeEventListener("focus", sync);
  }, [isStaff, busy, load, reading]);

  const isDemo = reading?.out.is_demo ?? false;
  useEffect(() => {
    if (!isDemo) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 15_000); // keep HH:MM current
    return () => window.clearInterval(id);
  }, [isDemo]);

  if (!isStaff || !reading || !isDemo) return null;

  // The centre's time keeps running from the last reading.
  const now = new Date(new Date(reading.out.now).getTime() + (Date.now() - reading.fetchedAt)).toISOString();

  const time = formatSgtTime(now);
  async function change(request: () => Promise<DemoClockOut>) {
    ++latest.current;
    setBusy(true);
    setError(null);
    try {
      // Both commands return the updated clock. Losing a second GET must not hide a successful change.
      const out = await request();
      setReading({ out, fetchedAt: Date.now() });
      window.dispatchEvent(new Event(DEMO_CLOCK_EVENT));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  function setTo(hhmm: string) {
    const body: DemoClockIn = { set_to: `${sgtDate(now)}T${hhmm}:00+08:00` };
    return change(() => postJson<DemoClockOut>("/api/demo-clock", body));
  }

  return (
    <div className="demo-band">
      <div className="demo-clock" role="group" aria-label={t("shell.demo_clock")}>
        <span className="demo-clock-now">
          {t("shell.demo_time")} <time dateTime={now}>{time}</time>
        </span>
        <span className="demo-clock-actions">
          {QUICK_TIMES.map(([hhmm, label], i) => {
            const next = QUICK_TIMES[i + 1]?.[0] ?? "13:00";
            const current = time >= hhmm && time < next;
            return (
              <button key={hhmm} type="button" className="btn btn-secondary btn-small"
                aria-current={current ? "step" : undefined} aria-labelledby={`time-${i}`}
                aria-describedby={`phase-${i}`} disabled={busy} onClick={() => setTo(hhmm)}>
                <span id={`time-${i}`}>{hhmm}</span>
                <span className="demo-phase" id={`phase-${i}`}>{t(label)}</span>
              </button>
            );
          })}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-small demo-real"
          disabled={busy}
          onClick={() => change(() => apiFetch<DemoClockOut>("/api/demo-clock", { method: "DELETE" }))}
        >
          {t("shell.real_time")}
        </button>
        {error != null && (
          <span className="demo-clock-error" role="alert">
            {errorText(error, t)}
          </span>
        )}
      </div>
    </div>
  );
}
