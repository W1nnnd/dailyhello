// Enrolment: who, where, when they check in, what they eat, the notes, and their consent. Labels sit above the
// inputs; each group is one row of the form, its title on the left and its fields on one grid on the right.
// Consent is required: the button stays enabled and pressing it without the box ticked says so beside the box.
import { FormEvent, ReactNode, useId, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { postJson } from "../../api/client";
import type { CreateSeniorIn, SeniorOut, UpdateSeniorIn } from "../../api/types";
import { IconBack } from "../../components/icons";
import { useI18n } from "../../i18n";
import { Field, FieldErrors, FormButtons, placeErrors } from "./forms";
import {
  AddressFields,
  coordinate,
  DietFields,
  EMPTY_DRAFT,
  FIELD_CODES,
  FIELD_WORDS,
  LanguageField,
  NoteFields,
  SeniorDraft,
  WindowFields,
} from "./seniorFields";

function Group({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="form-section" aria-labelledby={id}>
      <div className="form-section-head">
        <h2 id={id}>{title}</h2>
        {text && <p className="form-section-text">{text}</p>}
      </div>
      <div className="form-section-body">{children}</div>
    </section>
  );
}

export default function EnrolSenior() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<SeniorDraft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const consentId = useId();
  const set = (change: Partial<SeniorDraft>) => setDraft((d) => ({ ...d, ...change }));

  /** After a refused save, the first field in error takes focus, so a keyboard user lands on it. */
  function focusFirstError() {
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft.consent) {
      setErrors({ consent: t(FIELD_CODES.consent_required[1]) });
      setFormError(null);
      focusFirstError();
      return;
    }
    setErrors({});
    setFormError(null);
    setSaving(true);
    const body: CreateSeniorIn = {
      name: draft.name,
      phone: `+65${draft.phone.replace(/\s+/g, "")}`,
      pin: draft.pin,
      address: draft.address,
      x: coordinate(draft.x),
      y: coordinate(draft.y),
      checkin_start: draft.checkin_start,
      checkin_end: draft.checkin_end,
      diet_flags: draft.diet_flags,
      language: draft.language,
      consent: true,
    };
    let created: SeniorOut;
    try {
      created = await postJson<SeniorOut>("/api/seniors", body);
    } catch (err) {
      const placed = placeErrors(err, t, FIELD_WORDS, FIELD_CODES);
      setErrors(placed.fields);
      setFormError(placed.rest);
      setSaving(false);
      focusFirstError();
      return;
    }
    // Enrolment takes no notes; they are saved on the new record straight after.
    const notes: UpdateSeniorIn = {};
    if (draft.care_note.trim()) notes.care_note = draft.care_note.trim();
    if (draft.staff_notes.trim()) notes.staff_notes = draft.staff_notes.trim();
    let notice: string | null = null;
    if (Object.keys(notes).length > 0) {
      try {
        await postJson(`/api/seniors/${created.id}`, notes, "PATCH");
      } catch {
        notice = t("staff.enrol.notes_lost");
      }
    }
    navigate(`/staff/seniors/${created.id}`, { state: notice ? { notice } : null });
  }

  return (
    <div className="staff-page">
      <Link to="/staff/seniors" className="back-link">
        <IconBack />
        {t("staff.enrol.back")}
      </Link>
      <header className="staff-head">
        <div className="staff-answer">
          <h1>{t("staff.enrol.title")}</h1>
          <p className="staff-answer-rest">{t("staff.enrol.sub")}</p>
        </div>
      </header>
      <form ref={formRef} className="record-form" aria-label={t("staff.enrol.title")} onSubmit={submit} noValidate>
        <Group title={t("staff.enrol.who")} text={t("staff.enrol.who_text")}>
          <Field label={t("staff.field.name")} error={errors.name}>
            {(p) => <input {...p} autoComplete="off" value={draft.name} onChange={(e) => set({ name: e.target.value })} />}
          </Field>
          <div className="field-row">
            <Field label={t("staff.case.phone")} error={errors.phone}>
              {(p) => (
                <div className="input-prefix">
                  <span aria-hidden="true">+65</span>
                  <input
                    {...p}
                    inputMode="numeric"
                    autoComplete="off"
                    className="num"
                    value={draft.phone}
                    onChange={(e) => set({ phone: e.target.value })}
                  />
                </div>
              )}
            </Field>
            <Field label={t("staff.enrol.pin")} hint={t("staff.enrol.pin_hint")} error={errors.pin}>
              {(p) => (
                <input
                  {...p}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={6}
                  className="num"
                  value={draft.pin}
                  onChange={(e) => set({ pin: e.target.value })}
                />
              )}
            </Field>
          </div>
          <LanguageField value={draft.language} onChange={(language) => set({ language })} />
        </Group>
        <Group title={t("staff.enrol.where")} text={t("staff.enrol.where_text")}>
          <AddressFields draft={draft} errors={errors} set={set} />
        </Group>
        <Group title={t("staff.field.checkin_time")} text={t("staff.enrol.window_text")}>
          <WindowFields draft={draft} errors={errors} set={set} />
        </Group>
        <Group title={t("staff.enrol.food")}>
          <DietFields draft={draft} errors={errors} set={set} />
        </Group>
        <Group title={t("staff.notes.title")}>
          <NoteFields draft={draft} errors={errors} set={set} />
        </Group>
        <Group title={t("staff.enrol.consent_title")}>
          <div className="consent">
            <label className="answer">
              <input
                id={consentId}
                type="checkbox"
                checked={draft.consent}
                aria-invalid={errors.consent ? true : undefined}
                aria-describedby={errors.consent ? `${consentId}-error` : undefined}
                onChange={(e) => {
                  set({ consent: e.target.checked });
                  if (e.target.checked) setErrors(({ consent: _, ...rest }) => rest);
                }}
              />
              {t("staff.enrol.consent")}
            </label>
            {errors.consent && (
              <p className="field-error" id={`${consentId}-error`} role="alert">
                {errors.consent}
              </p>
            )}
          </div>
          {formError && (
            <p className="alert" role="alert">
              {formError}
            </p>
          )}
          <FormButtons save={t("staff.enrol.save")} saving={saving} savingWord={t("staff.enrol.saving")} onCancel={() => navigate("/staff/seniors")} />
        </Group>
      </form>
    </div>
  );
}
