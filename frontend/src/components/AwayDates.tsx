// Away dates on the standard scale, shared by the family page and the staff record: the list of periods that have not
// ended (dates, reason, "Remove" or "End today", each asking first in words), and the form that adds one. Each page
// puts them in its own card and decides when the form is open.
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { apiFetch, postJson } from "../api/client";
import type { AbsenceIn, AbsenceOut } from "../api/types";
import { Key, useI18n } from "../i18n";
import {
  absencesPath,
  AWAY_REASONS,
  awayRefusal,
  AwayField,
  periodWords,
  reasonLabel,
  reasonToSend,
  withFirstDay,
} from "../pages/awayDates";
import { errorText } from "./ErrorMessage";
import { IconAway } from "./icons";
import { Words } from "./Keep";

/** "30 Nov to 3 Dec" (in Chinese "11月30日至12月3日") with each date kept whole: a line may break around the "to",
 *  never inside "30 Nov". */
export function DaysWords({ text }: { text: string }) {
  const parts = text.split(/( to |至)/); // the odd ones are the joiners
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>{i % 2 === 1 ? p : <span className="nobreak">{p}</span>}</span>
      ))}
    </>
  );
}

/** A sentence with `{days}` in it, the days set in `DaysWords`: "You are marked away until {days}". */
export function DaysSentence({ template, days }: { template: string; days: string }) {
  const [before, after] = template.split("{days}");
  return (
    <>
      {before}
      <DaysWords text={days} />
      {after}
    </>
  );
}

/** The senior's periods that have not ended, soonest first; null while loading. */
export function useAbsences(seniorId: number) {
  const [absences, setAbsences] = useState<AbsenceOut[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setAbsences(await apiFetch<AbsenceOut[]>(absencesPath(seniorId)));
    } catch (err) {
      setLoadError(err);
    }
  }, [seniorId]);
  useEffect(() => {
    load();
  }, [load]);
  return { absences, loadError, load };
}

/** The list, or the empty state. `asking` is the period whose removal is being confirmed. */
export function AwayList({
  seniorId,
  absences,
  today,
  asking,
  onAsk,
  onChanged,
  quiet = false,
}: {
  seniorId: number;
  absences: AbsenceOut[];
  today: string;
  asking: number | null;
  onAsk: (id: number | null) => void;
  onChanged: () => Promise<void>;
  quiet?: boolean; // another action on the screen is the one primary: "Yes" takes the secondary style
}) {
  const { t, lang } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ id: number; text: string } | null>(null);
  const [refocus, setRefocus] = useState<number | null>(null);

  // "Keep" puts the focus back on the row's own button, which comes back as the question goes.
  useEffect(() => {
    if (refocus !== null) document.getElementById(`away-action-${refocus}`)?.focus();
    setRefocus(null);
  }, [refocus]);

  if (absences.length === 0) {
    return (
      <div className="away-empty">
        <p className="away-empty-title">{t("common.away.empty")}</p>
        <p className="card-text">
          <Words text={t("common.away.empty_text")} />
        </p>
      </div>
    );
  }

  async function change(a: AbsenceOut) {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`${absencesPath(seniorId)}/${a.id}`, { method: "DELETE" });
      await onChanged();
      onAsk(null);
    } catch (err) {
      setError({ id: a.id, text: t("common.away.change_failed", { error: errorText(err, t) }) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <ul className="away-list">
      {absences.map((a) => {
        const ending = a.in_progress;
        const endsToday = a.in_progress && a.end_day === today;
        const word = t(ending ? "common.away.end_today" : "common.away.remove");
        return (
          <li key={a.id} className="away-row">
            <div className="away-row-main">
              <div className="away-row-text">
                <span className="away-days">
                  <DaysWords text={periodWords(a, today, lang)} />
                </span>
                {a.reason && <span className="away-reason">{reasonLabel(a.reason, t)}</span>}
              </div>
              {a.in_progress && (
                <span className="badge state-away away-now">
                  <IconAway />
                  {t(endsToday ? "common.away.ends_today" : "common.away.now")}
                </span>
              )}
              {!endsToday && asking !== a.id && (
                <button
                  id={`away-action-${a.id}`}
                  type="button"
                  className="btn btn-secondary btn-small away-row-action"
                  aria-label={t(ending ? "common.away.end_today_for" : "common.away.remove_for", { period: periodWords(a, today, lang) })}
                  onClick={() => onAsk(a.id)}
                >
                  {word}
                </button>
              )}
            </div>
            {asking === a.id && (
              <div className="away-row-ask">
                <p className="away-confirm-std">
                  {t(ending ? "common.away.resumes_tomorrow" : "common.away.will_ask")}
                </p>
                {error?.id === a.id && (
                  <p className="alert" role="alert">
                    {error.text}
                  </p>
                )}
                <div className="form-buttons">
                  <button
                    type="button"
                    className={quiet ? "btn btn-secondary" : "btn btn-primary"}
                    disabled={busy}
                    onClick={() => change(a)}
                  >
                    {busy ? t("common.saving") : t(ending ? "common.away.yes_end_today" : "common.away.yes_remove")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busy}
                    onClick={() => {
                      onAsk(null);
                      setRefocus(a.id);
                    }}
                  >
                    {t("common.away.keep")}
                  </button>
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const LABEL: Record<AwayField, Key> = { start_day: "common.away.first_day", end_day: "common.away.last_day" };
const MISSING: Record<AwayField, Key> = { start_day: "common.away.missing_first", end_day: "common.away.missing_last" };

/** Adding a period: two dates (the first starts as today) and an optional reason. */
export function AwayForm({
  seniorId,
  today,
  onSaved,
  onCancel,
  quiet = false,
  refusalWords = {},
}: {
  seniorId: number;
  today: string;
  onSaved: (a: AbsenceOut) => void;
  onCancel: () => void;
  quiet?: boolean; // another action on the screen is the one primary: Save takes the secondary style
  refusalWords?: Record<string, Key>; // a refusal said in this page's own words (a dictionary key), by its code
}) {
  const { t } = useI18n();
  const [dates, setDates] = useState<Record<AwayField, string>>({ start_day: today, end_day: today });
  const [reason, setReason] = useState<Key | "">("");
  const [errors, setErrors] = useState<Partial<Record<AwayField, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const focus = (field: AwayField) => formRef.current?.querySelector<HTMLElement>(`[name="${field}"]`)?.focus();

  useEffect(() => focus("start_day"), []); // the form opens on its first field

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const missing = (["start_day", "end_day"] as AwayField[]).filter((f) => !dates[f]);
    if (missing.length) {
      setErrors(Object.fromEntries(missing.map((f) => [f, t(MISSING[f])])));
      return focus(missing[0]);
    }
    setErrors({});
    setSaving(true);
    try {
      const body: AbsenceIn = { ...dates, reason: reason ? reasonToSend(reason) : null };
      onSaved(await postJson<AbsenceOut>(absencesPath(seniorId), body));
    } catch (err) {
      const refusal = awayRefusal(err);
      if (refusal) {
        setErrors({ [refusal.field]: t(refusalWords[refusal.code] ?? refusal.key) });
        focus(refusal.field);
      } else {
        setFormError(t("common.away.save_failed", { error: errorText(err, t) }));
      }
      setSaving(false);
    }
  }

  return (
    <form ref={formRef} className="away-form-std" onSubmit={submit} noValidate aria-label={t("common.away.add")}>
      <div className="away-dates">
        {(["start_day", "end_day"] as AwayField[]).map((field) => {
          const id = `away-${seniorId}-${field}`;
          return (
            <div key={field} className="field">
              <label htmlFor={id}>{t(LABEL[field])}</label>
              <input
                id={id}
                name={field}
                type="date"
                min={today}
                value={dates[field]}
                aria-invalid={errors[field] ? true : undefined}
                aria-describedby={errors[field] ? `${id}-error` : undefined}
                onChange={(e) =>
                  setDates(
                    field === "start_day" ? withFirstDay(dates, e.target.value) : { ...dates, end_day: e.target.value },
                  )
                }
              />
              {errors[field] && (
                <p className="field-error" id={`${id}-error`} role="alert">
                  {errors[field]}
                </p>
              )}
            </div>
          );
        })}
      </div>
      <div className="field">
        <label htmlFor={`away-${seniorId}-reason`}>{t("common.away.reason_label")}</label>
        <select id={`away-${seniorId}-reason`} value={reason} onChange={(e) => setReason(e.target.value as Key | "")}>
          <option value="">{t("common.away.no_reason")}</option>
          {AWAY_REASONS.map((r) => (
            <option key={r} value={r}>
              {t(r)}
            </option>
          ))}
        </select>
      </div>
      {formError && (
        <p className="alert" role="alert">
          {formError}
        </p>
      )}
      <div className="form-buttons">
        <button type="submit" className={quiet ? "btn btn-secondary" : "btn btn-primary"} disabled={saving}>
          {t(saving ? "common.saving" : "common.away.save")}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          {t("common.cancel")}
        </button>
      </div>
    </form>
  );
}
