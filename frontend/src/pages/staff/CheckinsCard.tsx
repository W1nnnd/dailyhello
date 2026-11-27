// The record's "Check-ins" card: the senior's last 14 days, newest first, one line a day. Read only. The date, the
// day's state as the board's chip, the time (and who recorded it when it was not the senior), and the mood in words:
// mood is for staff. It has its own route, so it refreshes freely (after a check-in, when the demo clock moves)
// without the record being asked for again: each request for the record is logged as a view.
import { useCallback, useEffect, useRef, useState } from "react";

import { apiFetch } from "../../api/client";
import type { CheckinDayOut, Mood } from "../../api/types";
import { DEMO_CLOCK_EVENT } from "../../components/DemoClock";
import { dayParts, formatSgtTime } from "../../utils/time";
import { Card } from "./RecordCard";
import { Badge, CHECKIN_LOOK, LoadFailed } from "./shared";

const MOOD_WORDS: Record<Mood, string> = {
  good: "Felt good",
  okay: "Felt okay",
  not_good: "Did not feel well",
};

/** Said after the time when the senior did not check in themself: "09:40, recorded by staff". */
const WHO: Record<NonNullable<CheckinDayOut["source"]>, string> = {
  self: "",
  staff: ", recorded by staff",
  volunteer: ", seen by a volunteer",
};

export default function CheckinsCard({ seniorId, refreshKey }: { seniorId: number; refreshKey: number }) {
  const [days, setDays] = useState<CheckinDayOut[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const latest = useRef(0); // only the newest load may land

  const load = useCallback(async () => {
    const n = ++latest.current;
    try {
      const rows = await apiFetch<CheckinDayOut[]>(`/api/seniors/${seniorId}/checkins`);
      if (n !== latest.current) return;
      setDays(rows);
      setError(null);
    } catch (err) {
      if (n === latest.current) setError(err);
    }
  }, [seniorId]);

  useEffect(() => {
    load();
    window.addEventListener(DEMO_CLOCK_EVENT, load);
    return () => window.removeEventListener(DEMO_CLOCK_EVENT, load);
  }, [load, refreshKey]);

  let body;
  if (days === null && error != null) {
    body = (
      <LoadFailed
        what="the check-ins"
        error={error}
        onRetry={() => {
          setError(null);
          load();
        }}
      />
    );
  } else if (days === null) {
    body = (
      <p className="loading" role="status">
        Loading the check-ins…
      </p>
    );
  } else if (days.length === 0) {
    body = (
      <div className="away-empty">
        <p className="away-empty-title">No check-ins yet</p>
        <p className="card-text">Each day shows here, from the day they were enrolled</p>
      </div>
    );
  } else {
    body = (
      <>
        <p className="card-text">The last 14 days, newest first</p>
        <ol className="checkin-days" aria-label="Check-ins, newest first">
          {days.map((d) => (
            <li key={d.day} className="checkin-day">
              <span className="checkin-date">{dayParts(d.day).full}</span>
              <Badge look={CHECKIN_LOOK[d.state]} />
              {d.at && (
                <span className="checkin-detail">
                  <span className="checkin-when num">
                    {formatSgtTime(d.at)}
                    {d.source ? WHO[d.source] : ""}
                  </span>
                  {d.mood && (
                    <span className={d.mood === "not_good" ? "checkin-mood mood-low" : "checkin-mood"}>
                      {MOOD_WORDS[d.mood]}
                    </span>
                  )}
                </span>
              )}
            </li>
          ))}
        </ol>
      </>
    );
  }

  return <Card title="Check-ins">{body}</Card>;
}
