// The senior's away periods on their home: the one in progress ("You are marked away until 3 Dec" and "I am back"),
// then each one still to come ("Away 5 Dec to 8 Dec" and "Remove"). Both ask first, in words, inside the card.
import { useState } from "react";

import { apiFetch } from "../../api/client";
import type { AbsenceOut } from "../../api/types";
import { DaysWords } from "../../components/AwayDates";
import { IconAway, IconCheck } from "../../components/icons";
import { absencesPath, lastDayWords, periodWords } from "../awayDates";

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
        We could not change your away dates. Please try again
      </p>
    );

  return (
    <>
      {removed && (
        <p id={AWAY_DONE_ID} className="away-done" role="status" tabIndex={-1}>
          <IconCheck />
          Your away dates are removed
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
                    "You are marked away today"
                  ) : (
                    <>
                      You are marked away until <DaysWords text={lastDayWords(a, today)} />
                    </>
                  )}
                </h2>
                {/* while "I am back" is asked about, its own line says when check-ins start: one line, not two */}
                {!asking && <p>{endsToday ? "Check-ins start again tomorrow" : "Check-ins start again the day after"}</p>}
                {!endsToday &&
                  (asking ? (
                    <div className="away-ask">
                      <p className="away-confirm">Check-ins start again tomorrow</p>
                      {alert(a)}
                      <div className="away-actions">
                        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => change(a)}>
                          {busy ? "Saving…" : "Yes, I am back"}
                        </button>
                        <button type="button" className="btn btn-secondary" disabled={busy} onClick={back}>
                          Not yet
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
                        I am back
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
                Away <DaysWords text={periodWords(a, today)} />
              </h2>
              {a.reason && <p>{a.reason}</p>}
              {asking ? (
                <div className="away-ask">
                  <p className="away-confirm">We will ask you to check in on these days again</p>
                  {alert(a)}
                  <div className="away-actions">
                    <button type="button" className="btn btn-primary" disabled={busy} onClick={() => change(a)}>
                      {busy ? "Removing…" : "Yes, remove"}
                    </button>
                    <button type="button" className="btn btn-secondary" disabled={busy} onClick={back}>
                      Keep them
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
                    Remove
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
