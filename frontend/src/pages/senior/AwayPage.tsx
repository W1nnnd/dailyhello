// "I will be away": the first and last day away and, if the senior likes, why. Saving goes back to the home, which
// shows the period and takes the focus to it. The dates are checked by the server; its refusals are said in words
// beside the field they are about.
import { FormEvent, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { postJson } from "../../api/client";
import type { AbsenceIn, AbsenceOut } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { absencesPath, AWAY_REASONS, awayRefusal, AwayField, todayOn, withFirstDay } from "../awayDates";
import { IconBack, IconCheck, SeniorPage, useCentreClock } from "./shared";

const LABEL: Record<AwayField, string> = { start_day: "First day away", end_day: "Last day away" };
const MISSING: Record<AwayField, string> = {
  start_day: "Choose your first day away",
  end_day: "Choose your last day away",
};

export default function AwayPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const clock = useCentreClock();
  const [dates, setDates] = useState<Record<AwayField, string> | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<AwayField, string>>>({});
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [focusField, setFocusField] = useState<AwayField | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // A new page: the focus starts on its heading, so a screen reader reads where the senior is (the browser would
  // otherwise leave it on <body> after the link from the home).
  useEffect(() => headingRef.current?.focus(), []);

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
      const body: AbsenceIn = { ...dates, reason };
      const out = await postJson<AbsenceOut>(absencesPath(user.id), body);
      navigate("/senior", { state: { awaySaved: out.id } });
    } catch (err) {
      const refusal = awayRefusal(err, {
        overlaps: "You are already marked away on some of these days",
        case_open: "Check in first. Then you can add your away dates",
      });
      if (refusal) {
        setErrors({ [refusal[0]]: refusal[1] });
        setFocusField(refusal[0]);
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
        Back
      </button>
      <header className="senior-head">
        <h1 ref={headingRef} className="away-title" tabIndex={-1}>
          I will be away
        </h1>
        <p className="sub">We will not ask you to check in on these days</p>
      </header>
      {dates === null ? (
        <p className="loading" role="status">
          Loading…
        </p>
      ) : (
        <form ref={formRef} className="senior-step away-step" aria-labelledby="step-title" onSubmit={save} noValidate>
          <h2 id="step-title" tabIndex={-1}>
            When will you be away?
          </h2>
          <div className="card away-form">
            {(["start_day", "end_day"] as AwayField[]).map((field) => (
              <div key={field} className="away-field">
                <label className="field-label" htmlFor={`away-${field}`}>
                  {LABEL[field]}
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
                    {errors[field]}
                  </p>
                )}
              </div>
            ))}
            <div className="away-reasons" role="group" aria-labelledby="away-why">
              <p id="away-why" className="field-label away-why">
                Why? You can leave this out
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
                        <span className="pick-title">{r}</span>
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
                We could not save your away dates. Please try again
              </p>
            )}
            <button type="submit" className="btn btn-primary btn-block" disabled={saving}>
              {saving ? "Saving…" : "Save away dates"}
            </button>
          </div>
        </form>
      )}
    </SeniorPage>
  );
}
