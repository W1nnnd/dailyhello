// The senior's away periods on their home: the one in progress ("You are marked away until 3 Dec" and "I am back"),
// then each one still to come ("Away 5 Dec to 8 Dec" and "Remove"). Both ask first, in words, inside the card.
import { useState } from "react";

import { apiFetch } from "../../api/client";
import type { AbsenceOut } from "../../api/types";
import { DaysSentence } from "../../components/AwayDates";
import { IconAway, IconCheck } from "../../components/icons";
import { useI18n } from "../../i18n";
import { absencesPath, lastDayWords, periodWords, reasonLabel } from "../awayDates";

/** The element id of a period's card, so the home can move the focus to it. */
export const awayCardId = (id: number) => `away-${id}`;
export const AWAY_DONE_ID = "away-done";

export function AwayStatus({
  seniorId,
  absences,
  today,
  confirming,
  onConfirm,
  onChanged,
  removed,
}: {
  seniorId: number;
  absences: AbsenceOut[];
  today: string;
  confirming: number | null; // the period whose "I am back" or "Remove" is being asked about
  onConfirm: (id: number | null, focusAfter?: string) => void;
  onChanged: (focusAfter: string) => Promise<void>; // reload, then move the focus
  removed: boolean; // a period was just removed: say so
}) {
  const { t, lang } = useI18n();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<number | null>(null);

  async function change(a: AbsenceOut) {
    setBusy(true);
    setFailed(null);
    try {
      await apiFetch(`${absencesPath(seniorId)}/${a.id}`, { method: "DELETE" });
      await onChanged(a.in_progress ? awayCardId(a.id) : AWAY_DONE_ID);
    } catch {
      setFailed(a.id);
    } finally {
      setBusy(false);
    }
  }

  const alert = (a: AbsenceOut) =>
    failed === a.id && (
      <p className="alert" role="alert">
        {t("senior.away.change_failed")}
      </p>
    );

  return (
    <>
      {removed && (
        <p id={AWAY_DONE_ID} className="away-done" role="status" tabIndex={-1}>
          <IconCheck />
          {t("senior.away.removed")}
        </p>
      )}
      {absences.map((a) => {
        const titleId = `${awayCardId(a.id)}-title`;
        const asking = confirming === a.id;
        const endsToday = a.end_day === today;
        const back = () => onConfirm(null, `${awayCardId(a.id)}-action`);
        if (a.in_progress) {
          return (
            <section
              key={a.id}
              id={awayCardId(a.id)}
              className="checked-in state-away away-card"
              aria-labelledby={titleId}
              tabIndex={-1}
            >
              <span className="checked-in-icon">
                <IconAway />
              </span>
              <div className="checked-in-text">
                <h2 id={titleId} className="checked-in-title">
                  {endsToday ? (
                    t("senior.away.today")
                  ) : (
                    <DaysSentence template={t("senior.away.until")} days={lastDayWords(a, today, lang)} />
                  )}
                </h2>
                {/* while "I am back" is asked about, its own line says when check-ins start: one line, not two */}
                {!asking && <p>{t(endsToday ? "common.away.resumes_tomorrow" : "common.away.resumes_after")}</p>}
                {!endsToday &&
                  (asking ? (
                    <div className="away-ask">
                      <p className="away-confirm">{t("common.away.resumes_tomorrow")}</p>
                      {alert(a)}
                      <div className="away-actions">
                        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => change(a)}>
                          {t(busy ? "common.saving" : "senior.away.yes_back")}
                        </button>
                        <button type="button" className="btn btn-secondary" disabled={busy} onClick={back}>
                          {t("senior.away.not_yet")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="away-actions">
                      <button
                        id={`${awayCardId(a.id)}-action`}
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => onConfirm(a.id)}
                      >
                        {t("senior.away.back")}
                      </button>
                    </div>
                  ))}
              </div>
            </section>
          );
        }
        return (
          <section key={a.id} id={awayCardId(a.id)} className="away-card away-later" aria-labelledby={titleId} tabIndex={-1}>
            <span className="checked-in-icon">
              <IconAway />
            </span>
            <div className="checked-in-text">
              <h2 id={titleId} className="checked-in-title">
                <DaysSentence template={t("senior.away.later")} days={periodWords(a, today, lang)} />
              </h2>
              {a.reason && <p>{reasonLabel(a.reason, t)}</p>}
              {asking ? (
                <div className="away-ask">
                  <p className="away-confirm">{t("senior.away.later_ask")}</p>
                  {alert(a)}
                  <div className="away-actions">
                    <button type="button" className="btn btn-primary" disabled={busy} onClick={() => change(a)}>
                      {t(busy ? "senior.away.removing" : "common.away.yes_remove")}
                    </button>
                    <button type="button" className="btn btn-secondary" disabled={busy} onClick={back}>
                      {t("senior.away.keep_them")}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="away-actions">
                  <button
                    id={`${awayCardId(a.id)}-action`}
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => onConfirm(a.id)}
                  >
                    {t("common.away.remove")}
                  </button>
                </div>
              )}
            </div>
          </section>
        );
      })}
    </>
  );
}
