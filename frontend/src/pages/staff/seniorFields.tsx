// The groups of fields a senior's record is made of, shared by the enrolment form and the record's own edit forms,
// so a field looks, reads and fails the same way in both.
import { useId } from "react";

import type { DietFlag } from "../../api/types";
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
  care_note: "",
  staff_notes: "",
  consent: false,
};

/** What each field's server error means, in words that say what to do. */
export const FIELD_WORDS: Record<string, string> = {
  name: "Enter their name",
  phone: "Enter the 8 digits after +65",
  pin: "Enter exactly 6 digits",
  address: "Enter their address",
  x: "Enter x as a number from 2000 to 50000",
  y: "Enter y as a number from 21000 to 51000",
  checkin_start: "Enter a start time",
  checkin_end: "Enter an end time",
  diet_flags: "Choose from the four diet notes",
  care_note: "Shorten the visit note",
  staff_notes: "Shorten the staff notes",
};

/** Domain errors that belong to one field. "" is a validation error about the whole form: the window. */
export const FIELD_CODES: Record<string, [string, string]> = {
  "": ["checkin_end", "Make the end later than the start"],
  invalid_window: ["checkin_end", "Make the end later than the start"],
  phone_taken: ["phone", "Someone is already enrolled with this phone number"],
  consent_required: ["consent", "Tick the consent box before saving"],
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
  const helpId = useId();
  return (
    <>
      <Field label="Address" error={errors.address}>
        {(p) => (
          <input {...p} autoComplete="off" value={draft.address} onChange={(e) => set({ address: e.target.value })} />
        )}
      </Field>
      <div className="field-row">
        <Field label="x" error={errors.x} describedBy={helpId}>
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
        <Field label="y" error={errors.y} describedBy={helpId}>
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
          SVY21 coordinates of the block, from OneMap
        </p>
      </div>
    </>
  );
}

export function WindowFields({ draft, errors, set }: Props) {
  return (
    <div className="field-row">
      <Field label="Starts" error={errors.checkin_start}>
        {(p) => (
          <input {...p} type="time" value={draft.checkin_start} onChange={(e) => set({ checkin_start: e.target.value })} />
        )}
      </Field>
      <Field label="Ends" error={errors.checkin_end}>
        {(p) => <input {...p} type="time" value={draft.checkin_end} onChange={(e) => set({ checkin_end: e.target.value })} />}
      </Field>
    </div>
  );
}

export function DietFields({ draft, errors, set }: Props) {
  function toggle(flag: DietFlag, on: boolean) {
    const next = on ? [...draft.diet_flags, flag] : draft.diet_flags.filter((f) => f !== flag);
    set({ diet_flags: DIET_WORDS.map(([f]) => f).filter((f) => next.includes(f)) }); // always in the same order
  }
  return (
    <fieldset className="choice-group">
      <legend>Diet notes</legend>
      <div className="choices">
        {DIET_WORDS.map(([flag, word]) => (
          <label key={flag} className="answer">
            <input
              type="checkbox"
              checked={draft.diet_flags.includes(flag)}
              onChange={(e) => toggle(flag, e.target.checked)}
            />
            {word}
          </label>
        ))}
      </div>
      {errors.diet_flags && <p className="field-error">{errors.diet_flags}</p>}
    </fieldset>
  );
}

export function NoteFields({ draft, errors, set }: Props) {
  return (
    <>
      <Field
        label="Visit note for volunteers"
        hint="What helps on the doorstep, such as “ring twice and wait”"
        tag={<Audience who="volunteers" />}
        error={errors.care_note}
      >
        {(p) => <textarea {...p} rows={2} value={draft.care_note} onChange={(e) => set({ care_note: e.target.value })} />}
      </Field>
      <Field label="Staff notes" tag={<Audience who="staff" />} error={errors.staff_notes}>
        {(p) => (
          <textarea {...p} rows={3} value={draft.staff_notes} onChange={(e) => set({ staff_notes: e.target.value })} />
        )}
      </Field>
    </>
  );
}
