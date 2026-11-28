// "I will be away": the first and last day away and, if the senior likes, why. Saving goes back to the home, which
// shows the period and takes the focus to it. The dates are checked by the server; its refusals are said in words
// beside the field they are about.
import { FormEvent, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { postJson } from "../../api/client";
import type { AbsenceIn, AbsenceOut } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { Words } from "../../components/Keep";
import { PageBand, Suitcase } from "../../components/pictures";
import { Key, useI18n } from "../../i18n";
import { absencesPath, AWAY_REASONS, awayRefusal, AwayField, reasonToSend, todayOn, withFirstDay } from "../awayDates";
import { IconBack, IconCheck, SeniorPage, useCentreClock, useStepFocus } from "./shared";

const LABEL: Record<AwayField, Key> = { start_day: "common.away.first_day", end_day: "common.away.last_day" };
const MISSING: Record<AwayField, Key> = {
  start_day: "senior.away.missing_first",
  end_day: "senior.away.missing_last",
};
// The senior's own words for two refusals; the rest are said as on every away-date screen.
const REFUSAL_WORDS: Record<string, Key> = {
  overlaps: "senior.away.overlaps",
  case_open: "senior.away.case_open",
};

export default function AwayPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t } = useI18n();
  const clock = useCentreClock();
  const [dates, setDates] = useState<Record<AwayField, string> | null>(null);
  const [reason, setReason] = useState<Key | null>(null);
  // Each refused field holds the words' key, so a switch of language rewrites the sentence on show.
  const [errors, setErrors] = useState<Partial<Record<AwayField, Key>>>({});
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [focusField, setFocusField] = useState<AwayField | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // The step's heading takes the focus once the form is drawn (the browser would otherwise leave it on <body> after
  // the link from the home): the same rule as every senior step.
  useStepFocus(dates === null ? "loading" : "dates", "step-title");

  // The first day starts as today on the centre's clock, once the clock is known.
  useEffect(() => {
    if (clock !== undefined) setDates((d) => d ?? { start_day: todayOn(clock), end_day: todayOn(clock) });
  }, [clock]);

  // A refused field takes the focus, so the words beside it are read out next.
  useEffect(() => {
    if (focusField) formRef.current?.querySelector<HTMLElement>(`[name="${focusField}"]`)?.focus();
    setFocusField(null);
  }, [focusField]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!dates || !user) return;
    setFailed(false);
    const missing = (["start_day", "end_day"] as AwayField[]).filter((f) => !dates[f]);
    if (missing.length) {
      setErrors(Object.fromEntries(missing.map((f) => [f, MISSING[f]])));
      setFocusField(missing[0]);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const body: AbsenceIn = { ...dates, reason: reason ? reasonToSend(reason) : null };
      const out = await postJson<AbsenceOut>(absencesPath(user.id), body);
      navigate("/senior", { state: { awaySaved: out.id } });
    } catch (err) {
      const refusal = awayRefusal(err);
      if (refusal) {
        setErrors({ [refusal.field]: REFUSAL_WORDS[refusal.code] ?? refusal.key });
        setFocusField(refusal.field);
      } else {
        setFailed(true);
      }
      setSaving(false);
    }
  }

  return (
    <SeniorPage>
      <button type="button" className="btn btn-secondary btn-back" onClick={() => navigate("/senior")}>
        <IconBack />
        {t("common.back")}
      </button>
      <PageBand
        tone="away"
        title={t("senior.away.title")}
        lead={<Words text={t("senior.away.sub")} />}
        picture={<Suitcase />}
      />
      {dates === null ? (
        <p className="loading" role="status">
          {t("common.loading")}
        </p>
      ) : (
        <form ref={formRef} className="senior-step away-step" aria-labelledby="step-title" onSubmit={save} noValidate>
          <h2 id="step-title" tabIndex={-1}>
            {t("senior.away.step")}
          </h2>
          <div className="card away-form">
            {(["start_day", "end_day"] as AwayField[]).map((field) => (
              <div key={field} className="away-field">
                <label className="field-label" htmlFor={`away-${field}`}>
                  {t(LABEL[field])}
                </label>
                <input
                  id={`away-${field}`}
                  name={field}
                  type="date"
                  min={todayOn(clock)}
                  value={dates[field]}
                  aria-invalid={errors[field] ? true : undefined}
                  aria-describedby={errors[field] ? `away-${field}-error` : undefined}
                  onChange={(e) =>
                    setDates(
                      field === "start_day" ? withFirstDay(dates, e.target.value) : { ...dates, end_day: e.target.value },
                    )
                  }
                />
                {errors[field] && (
                  <p id={`away-${field}-error`} className="away-error" role="alert">
                    {t(errors[field]!)}
                  </p>
                )}
              </div>
            ))}
            <div className="away-reasons" role="group" aria-labelledby="away-why">
              <p id="away-why" className="field-label away-why">
                {t("senior.away.why")}
              </p>
              <ul className="pick-list">
                {AWAY_REASONS.map((r) => (
                  <li key={r}>
                    <button
                      type="button"
                      className="pick-row"
                      aria-pressed={reason === r}
                      onClick={() => setReason(reason === r ? null : r)}
                    >
                      <span className="pick-text">
                        <span className="pick-title">{t(r)}</span>
                      </span>
                      {reason === r && <IconCheck />}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="senior-stack">
            {failed && (
              <p className="alert" role="alert">
                {t("senior.away.save_failed")}
              </p>
            )}
            <button type="submit" className="btn btn-primary btn-block" disabled={saving}>
              {t(saving ? "common.saving" : "common.away.save")}
            </button>
          </div>
        </form>
      )}
    </SeniorPage>
  );
}
