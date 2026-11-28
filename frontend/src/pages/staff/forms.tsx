// Form parts the staff record pages share: a labelled field with its hint and its error under it, and the turning of
// a server's answer into plain words beside the field it is about.
import { ReactNode, useId } from "react";

import { ApiError } from "../../api/client";
import { errorText } from "../../components/ErrorMessage";
import { Key, Translate, useI18n } from "../../i18n";

export type FieldErrors = Record<string, string>;

/** Server errors in plain words, keyed by field, in the reader's language. `words` gives each field's sentence (a
 *  dictionary key); `codes` places a domain error (a 409 `phone_taken`, a 422 `consent_required`) beside a field; a
 *  body-wide validation error ("") goes to `codes[""]`. Anything else is returned as `rest`, to show above the
 *  buttons. */
export function placeErrors(
  err: unknown,
  t: Translate,
  words: Record<string, Key>,
  codes: Record<string, [string, Key]> = {},
): { fields: FieldErrors; rest: string | null } {
  const fields: FieldErrors = {};
  if (err instanceof ApiError && err.error === "validation_error") {
    let unplaced = false;
    for (const name of Object.keys(err.fields)) {
      if (name in words) fields[name] = t(words[name]);
      else if (name === "" && codes[""]) fields[codes[""][0]] = t(codes[""][1]);
      else unplaced = true;
    }
    return { fields, rest: unplaced || Object.keys(fields).length === 0 ? t("staff.err.check_details") : null };
  }
  if (err instanceof ApiError && codes[err.error]) {
    const [field, text] = codes[err.error];
    return { fields: { [field]: t(text) }, rest: null };
  }
  return { fields, rest: errorText(err, t) };
}

/** A label above its control, an optional hint, and the error under the control, all tied to it for screen readers.
 *  `children` gets the control's id and the ids that describe it. */
export function Field({
  label,
  hint,
  error,
  tag,
  className,
  describedBy,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  tag?: ReactNode; // a quiet note beside the label: who sees this
  className?: string;
  describedBy?: string; // a line shared by several fields, such as the one under x and y
  children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: true }) => ReactNode;
}) {
  const id = useId();
  const described = [error ? `${id}-error` : null, hint ? `${id}-hint` : null, describedBy ?? null]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={["field", className].filter(Boolean).join(" ")}>
      <div className="field-label">
        <label htmlFor={id}>{label}</label>
        {tag}
      </div>
      {children({ id, "aria-describedby": described || undefined, "aria-invalid": error ? true : undefined })}
      {error && (
        <p className="field-error" id={`${id}-error`}>
          {error}
        </p>
      )}
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </div>
  );
}

/** "Volunteers see this" / "Only staff see this": who reads a note, said beside its label. */
export function Audience({ who }: { who: "volunteers" | "staff" }) {
  const { t } = useI18n();
  return (
    <span className={who === "volunteers" ? "audience audience-shared" : "audience"}>
      {t(who === "volunteers" ? "staff.audience.volunteers" : "staff.audience.staff")}
    </span>
  );
}

/** The form's own buttons: the one primary action first, then a way out. Same place on every form. */
export function FormButtons({ save, saving, savingWord, onCancel }: {
  save: string;
  saving: boolean;
  savingWord: string;
  onCancel?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="form-buttons">
      <button type="submit" className="btn btn-primary" disabled={saving}>
        {saving ? savingWord : save}
      </button>
      {onCancel && (
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          {t("common.cancel")}
        </button>
      )}
    </div>
  );
}
