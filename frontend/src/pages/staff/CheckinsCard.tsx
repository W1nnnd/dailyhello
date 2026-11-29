// The record's "Check-ins" card: the senior's last 14 days, newest first, one line a day, across the record's grid.
// Read only. The date, the day's state as the board's chip, the time (and who recorded it when it was not the
// senior), and the mood in words: mood is for staff. It has its own route, so it refreshes freely (after a check-in,
// when the demo clock moves) without the record being asked for again: each request for the record is logged as a
// view. No day yet: the card says what will appear, beside the door.
import { useCallback, useEffect, useRef, useState } from "react";

import { apiFetch } from "../../api/client";
import type { CheckinDayOut, Mood } from "../../api/types";
import { DEMO_CLOCK_EVENT } from "../../components/DemoClock";
import { EmptyState } from "../../components/MemberPage";
import { Door } from "../../components/pictures";
import { Key, Translate, useI18n } from "../../i18n";
import { formatSgtTime } from "../../utils/time";
import { Card } from "./RecordCard";
import { Badge, CHECKIN_LOOK, LoadFailed } from "./shared";

const MOOD_WORDS: Record<Mood, Key> = {
  good: "staff.checkins.mood.good",
  okay: "staff.checkins.mood.okay",
  not_good: "staff.checkins.mood.not_good",
};

/** The time, and after it who recorded the check-in when it was not the senior: "09:40, recorded by staff". */
function timeAndWho(at: string, source: CheckinDayOut["source"], t: Translate): string {
  const time = formatSgtTime(at);
  if (source === "staff") return t("staff.checkins.time_staff", { time });
  if (source === "volunteer") return t("staff.checkins.time_volunteer", { time });
  return time;
}

export default function CheckinsCard({ seniorId, refreshKey }: { seniorId: number; refreshKey: number }) {
  const { t, fmt } = useI18n();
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
        what={t("staff.what.checkins")}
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
        {t("staff.checkins.loading")}
      </p>
    );
  } else if (days.length === 0) {
    body = (
      <EmptyState picture={<Door className="empty-state-picture" />} title={t("family.state.none")}>
        {t("staff.checkins.empty_text")}
      </EmptyState>
    );
  } else {
    body = (
      <>
        <p className="card-text">{t("staff.checkins.intro")}</p>
        <ol className="checkin-days" aria-label={t("staff.checkins.list")}>
          {days.map((d) => (
            <li key={d.day} className="checkin-day">
              <span className="checkin-date">{fmt.dayParts(d.day).full}</span>
              <Badge look={CHECKIN_LOOK[d.state]} />
              {d.at && (
                <span className="checkin-detail">
                  <span className="checkin-when num">
                    {timeAndWho(d.at, d.source, t)}
                  </span>
                  {d.mood && (
                    <span className={d.mood === "not_good" ? "checkin-mood mood-low" : "checkin-mood"}>
                      {t(MOOD_WORDS[d.mood])}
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

  return (
    <Card title={t("staff.checkins.title")} className="record-wide">
      {body}
    </Card>
  );
}
