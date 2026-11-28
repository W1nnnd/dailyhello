// The groups of fields a senior's record is made of, shared by the enrolment form and the record's own edit forms,
// so a field looks, reads and fails the same way in both.
import { useId } from "react";

import type { DietFlag, Language } from "../../api/types";
import { Key, LANGS, useI18n } from "../../i18n";
import { Audience, Field, FieldErrors } from "./forms";
import { DIET_WORDS } from "./shared";

export interface SeniorDraft {
  name: string;
  phone: string; // the 8 digits after +65, as typed
  pin: string;
  address: string;
  x: string;
  y: string;
  checkin_start: string; // "07:00"
  checkin_end: string;
  diet_flags: DietFlag[];
  language: Language; // the language they read and are texted in
  care_note: string;
  staff_notes: string;
  consent: boolean;
}

export const EMPTY_DRAFT: SeniorDraft = {
  name: "",
  phone: "",
  pin: "",
  address: "",
  x: "",
  y: "",
  checkin_start: "07:00",
  checkin_end: "10:00",
  diet_flags: [],
  language: "en",
  care_note: "",
  staff_notes: "",
  consent: false,
};

/** What each field's server error means, in words that say what to do (dictionary keys). */
export const FIELD_WORDS: Record<string, Key> = {
  name: "staff.err.name",
  phone: "staff.err.phone",
  pin: "staff.err.pin",
  address: "staff.err.address",
  x: "staff.err.x",
  y: "staff.err.y",
  checkin_start: "staff.err.checkin_start",
  checkin_end: "staff.err.checkin_end",
  diet_flags: "staff.err.diet_flags",
  care_note: "staff.err.care_note",
  staff_notes: "staff.err.staff_notes",
};

/** Domain errors that belong to one field. "" is a validation error about the whole form: the window. */
export const FIELD_CODES: Record<string, [string, Key]> = {
  "": ["checkin_end", "staff.err.window"],
  invalid_window: ["checkin_end", "staff.err.window"],
  phone_taken: ["phone", "staff.err.phone_taken"],
  consent_required: ["consent", "staff.err.consent"],
};

/** "26300" → 26300; "" or not a number → null, which the server refuses beside the field. */
export function coordinate(value: string): number | null {
  const n = Number(value.trim());
  return value.trim() === "" || Number.isNaN(n) ? null : n;
}

interface Props {
  draft: SeniorDraft;
  errors: FieldErrors;
  set: (change: Partial<SeniorDraft>) => void;
}

export function AddressFields({ draft, errors, set }: Props) {
  const { t } = useI18n();
  const helpId = useId();
  return (
    <>
      <Field label={t("staff.case.address")} error={errors.address}>
        {(p) => (
          <input {...p} autoComplete="off" value={draft.address} onChange={(e) => set({ address: e.target.value })} />
        )}
      </Field>
      <div className="field-row">
        <Field label={t("staff.field.x")} error={errors.x} describedBy={helpId}>
          {(p) => (
            <input
              {...p}
              inputMode="decimal"
              autoComplete="off"
              className="num"
              value={draft.x}
              onChange={(e) => set({ x: e.target.value })}
            />
          )}
        </Field>
        <Field label={t("staff.field.y")} error={errors.y} describedBy={helpId}>
          {(p) => (
            <input
              {...p}
              inputMode="decimal"
              autoComplete="off"
              className="num"
              value={draft.y}
              onChange={(e) => set({ y: e.target.value })}
            />
          )}
        </Field>
        <p className="hint field-row-hint" id={helpId}>
          {t("staff.field.coordinates_hint")}
        </p>
      </div>
    </>
  );
}

export function WindowFields({ draft, errors, set }: Props) {
  const { t } = useI18n();
  return (
    <div className="field-row">
      <Field label={t("staff.field.starts")} error={errors.checkin_start}>
        {(p) => (
          <input {...p} type="time" value={draft.checkin_start} onChange={(e) => set({ checkin_start: e.target.value })} />
        )}
      </Field>
      <Field label={t("staff.field.ends")} error={errors.checkin_end}>
        {(p) => <input {...p} type="time" value={draft.checkin_end} onChange={(e) => set({ checkin_end: e.target.value })} />}
      </Field>
    </div>
  );
}

export function DietFields({ draft, errors, set }: Props) {
  const { t } = useI18n();
  function toggle(flag: DietFlag, on: boolean) {
    const next = on ? [...draft.diet_flags, flag] : draft.diet_flags.filter((f) => f !== flag);
    set({ diet_flags: DIET_WORDS.map(([f]) => f).filter((f) => next.includes(f)) }); // always in the same order
  }
  return (
    <fieldset className="choice-group">
      <legend>{t("staff.diet.title")}</legend>
      <div className="choices">
        {DIET_WORDS.map(([flag, key]) => (
          <label key={flag} className="answer">
            <input
              type="checkbox"
              checked={draft.diet_flags.includes(flag)}
              onChange={(e) => toggle(flag, e.target.checked)}
            />
            {t(key)}
          </label>
        ))}
      </div>
      {errors.diet_flags && <p className="field-error">{errors.diet_flags}</p>}
    </fieldset>
  );
}

export function NoteFields({ draft, errors, set }: Props) {
  const { t } = useI18n();
  return (
    <>
      <Field
        label={t("staff.notes.visit")}
        hint={t("staff.notes.visit_hint")}
        tag={<Audience who="volunteers" />}
        error={errors.care_note}
      >
        {(p) => <textarea {...p} rows={2} value={draft.care_note} onChange={(e) => set({ care_note: e.target.value })} />}
      </Field>
      <Field label={t("staff.notes.staff")} tag={<Audience who="staff" />} error={errors.staff_notes}>
        {(p) => (
          <textarea {...p} rows={3} value={draft.staff_notes} onChange={(e) => set({ staff_notes: e.target.value })} />
        )}
      </Field>
    </>
  );
}

/** Which language a person reads and is texted in. Each language is named in itself, whatever the page's language. */
export function LanguageField({ value, onChange }: { value: Language; onChange: (language: Language) => void }) {
  const { t } = useI18n();
  const name = useId();
  const hintId = useId();
  return (
    <fieldset className="choice-group" aria-describedby={hintId}>
      <legend>{t("staff.language.title")}</legend>
      <div className="segmented">
        {LANGS.map((l) => (
          <label key={l.code} className="segment">
            <input type="radio" name={name} checked={value === l.code} onChange={() => onChange(l.code)} />
            <span lang={l.htmlLang}>{l.name}</span>
          </label>
        ))}
      </div>
      <p className="hint" id={hintId}>
        {t("staff.language.hint")}
      </p>
    </fieldset>
  );
}
