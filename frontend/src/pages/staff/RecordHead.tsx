// A senior's record opens on the senior as one card (the taste skill's dealt `detail` pattern, the object header): the
// name as the page's h1; how to reach them, where they live and when they check in, one to a line; the note that
// opening the record is logged; at its right the record's main action, today's check-in (recorded on the senior's
// behalf, with an optional mood), under today's state. Narrow, today's check-in stands under the senior.
import { FormEvent, useId, useState } from "react";

import { postJson } from "../../api/client";
import type { CheckinIn, Mood, SeniorDetailOut, TodayRow } from "../../api/types";
import { errorText } from "../../components/ErrorMessage";
import { IconCheck, IconClock, IconHome, IconPhone } from "../../components/icons";
import { Words } from "../../components/Keep";
import { Key, useI18n } from "../../i18n";
import { formatSgtTime } from "../../utils/time";
import { Badge, CHECKIN_LOOK, checkinWindow, formatPhone } from "./shared";

export default function RecordHead({
  senior,
  today,
  quiet,
  onRecorded,
}: {
  senior: SeniorDetailOut;
  today: TodayRow | null;
  quiet: boolean; // another card is being edited: its Save is the screen's one primary button
  onRecorded: () => Promise<void>;
}) {
  const { t } = useI18n();
  const nameId = useId();
  return (
    <header className="card record-head">
      <div className="record-who">
        <h1 id={nameId}>{senior.name}</h1>
        <ul className="record-meta" aria-labelledby={nameId}>
          <li>
            <IconPhone />
            <a href={`tel:${senior.phone}`} className="phone">
              {formatPhone(senior.phone)}
            </a>
          </li>
          <li>
            <IconHome />
            {/* Balanced lines: a wrapped address breaks at a space ("Blk 79 Redhill / Lane, #02-75"), not after the
                hyphen of its unit number */}
            <span className="record-address">{senior.address}</span>
          </li>
          <li>
            <IconClock />
            {/* One run of words: the label, then the window, which moves to the next line whole */}
            <span>
              <span className="record-meta-label">{t("staff.field.checkin_time")}</span>{" "}
              <span className="num nobreak">{checkinWindow(senior.checkin_start, senior.checkin_end, t)}</span>
            </span>
          </li>
        </ul>
        <p className="record-audit">{t("staff.record.audit")}</p>
      </div>
      <TodayCheckin seniorId={senior.id} name={senior.name} today={today} quiet={quiet} onRecorded={onRecorded} />
    </header>
  );
}

const MOODS: [Mood, Key][] = [
  ["good", "staff.record.mood.good"],
  ["okay", "staff.record.mood.okay"],
  ["not_good", "staff.record.mood.not_good"],
];

/** Today: its state beside the title, and recording the check-in; once checked in, when, said once. */
function TodayCheckin({
  seniorId,
  name,
  today,
  quiet,
  onRecorded,
}: {
  seniorId: number;
  name: string;
  today: TodayRow | null;
  quiet: boolean;
  onRecorded: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [mood, setMood] = useState<Mood | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const moodName = useId();
  const titleId = useId();
  const checkedIn = today?.state === "CHECKED_IN";

  async function record(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body: CheckinIn = mood ? { mood } : {};
      await postJson(`/api/seniors/${seniorId}/checkins`, body);
      await onRecorded();
    } catch (err) {
      setError(t("staff.today.record_failed", { name, error: errorText(err, t) }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="record-today" aria-labelledby={titleId}>
      <div className="record-today-head">
        <h2 id={titleId}>{t("shell.nav.today")}</h2>
        {today && !checkedIn && <Badge look={CHECKIN_LOOK[today.state]} />}
      </div>
      {checkedIn ? (
        <p className="today-done">
          <span className="today-done-icon">
            <IconCheck />
          </span>
          {today?.checked_in_at ? t("staff.today.checked_in_at", { time: formatSgtTime(today.checked_in_at) }) : t("family.state.checked_in")}
        </p>
      ) : (
        <form className="card-form" onSubmit={record} noValidate>
          <p className="card-text record-today-text">
            <Words text={t("staff.record.today_text")} />
          </p>
          <fieldset className="choice-group">
            <legend>{t("staff.record.how_are_they")}</legend>
            <div className="moods">
              {MOODS.map(([value, key]) => (
                <label key={value} className="segment">
                  <input
                    type="radio"
                    name={moodName}
                    value={value}
                    checked={mood === value}
                    onChange={() => setMood(value)}
                  />
                  {t(key)}
                </label>
              ))}
            </div>
          </fieldset>
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
          <div className="form-buttons">
            <button type="submit" className={quiet ? "btn btn-secondary" : "btn btn-primary"} disabled={saving}>
              {t(saving ? "staff.record.recording" : "staff.case.record_checkin")}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
