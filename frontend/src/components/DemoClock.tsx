import { useCallback, useEffect, useState } from "react";

import { apiFetch, postJson } from "../api/client";
import type { DemoClockIn, DemoClockOut } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { useI18n } from "../i18n";
import { formatSgtTime, sgtDate } from "../utils/time";
import { errorText } from "./ErrorMessage";

/** Fired on window after the demo clock moves, so open pages can reload what depends on the time. */
export const DEMO_CLOCK_EVENT = "dh:demo-clock-changed";

// The demo script: Mdm Tan checks in at 08:30; Mr Lim's daughter is alerted at 10:00; the centre at 11:00.
const QUICK_TIMES = ["08:30", "10:00", "11:00"];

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

  const load = useCallback(async () => {
    const out = await apiFetch<DemoClockOut>("/api/demo-clock");
    setReading({ out, fetchedAt: Date.now() });
  }, []);

  useEffect(() => {
    if (isStaff) load().catch(() => setReading(null)); // no clock if it cannot be read
  }, [isStaff, load]);

  const isDemo = reading?.out.is_demo ?? false;
  useEffect(() => {
    if (!isDemo) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 15_000); // keep HH:MM current
    return () => window.clearInterval(id);
  }, [isDemo]);

  if (!isStaff || !reading || !isDemo) return null;

  // The centre's time keeps running from the last reading.
  const now = new Date(new Date(reading.out.now).getTime() + (Date.now() - reading.fetchedAt)).toISOString();

  async function change(request: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await request();
      await load();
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
          {t("shell.demo_time")} <time dateTime={now}>{formatSgtTime(now)}</time>
        </span>
        <span className="demo-clock-actions">
          {QUICK_TIMES.map((hhmm) => (
            <button key={hhmm} type="button" className="btn btn-secondary btn-small" disabled={busy} onClick={() => setTo(hhmm)}>
              {hhmm}
            </button>
          ))}
          <button
            type="button"
            className="btn btn-secondary btn-small"
            disabled={busy}
            onClick={() => change(() => apiFetch<DemoClockOut>("/api/demo-clock", { method: "DELETE" }))}
          >
            {t("shell.real_time")}
          </button>
        </span>
        {error != null && (
          <span className="demo-clock-error" role="alert">
            {errorText(error, t)}
          </span>
        )}
      </div>
    </div>
  );
}
