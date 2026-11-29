// The record's "Family contacts" card: who is told, in which order, and adding a contact (a family member registered
// already, or a new account made here). With no contact yet, the card says so beside the telephone; the way to add one
// stays at the card's foot.
import { FormEvent, useEffect, useId, useState } from "react";

import { ApiError, apiFetch, postJson } from "../../api/client";
import type { ContactIn, ContactOut, CreateUserIn, Language, SeniorDetailOut, StaffUserOut, UserOut } from "../../api/types";
import { errorText } from "../../components/ErrorMessage";
import { IconPlus } from "../../components/icons";
import { EmptyState } from "../../components/MemberPage";
import { Telephone } from "../../components/pictures";
import { Key, useI18n } from "../../i18n";
import { Field, FieldErrors, FormButtons, placeErrors } from "./forms";
import { Card } from "./RecordCard";
import { LanguageField } from "./seniorFields";

const PLACE_WORD: Record<1 | 2, Key> = { 1: "staff.contact.will_be_first", 2: "staff.contact.will_be_second" };
type Mode = "existing" | "new";

const NEW_WORDS: Record<string, Key> = {
  name: "staff.err.name",
  email: "staff.err.email",
  password: "staff.err.password",
};
const NEW_CODES: Record<string, [string, Key]> = {
  email_taken: ["email", "staff.err.email_taken"],
};

/** Who is told, in which order; and adding a contact, registered already or new. */
export default function ContactsCard({
  senior,
  open,
  onOpen,
  onClose,
  onAdded,
}: {
  senior: SeniorDetailOut;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onAdded: (c: ContactOut) => void;
}) {
  const { t } = useI18n();
  const taken = senior.contacts.map((c) => c.priority);
  const free = ([1, 2] as const).filter((p) => !taken.includes(p));
  return (
    <Card title={t("staff.contacts.title")} editing={open}>
      {senior.contacts.length > 0 ? (
        <ol className="contacts">
          {senior.contacts.map((c) => (
            <li key={c.family_id}>
              <span className="contact-name">{c.family_name}</span>
              <span className="contact-place">{t(c.priority === 1 ? "staff.case.first_contact" : "staff.case.second_contact")}</span>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState picture={<Telephone className="empty-state-picture" />} title={t("staff.record.no_contacts")} />
      )}
      {free.length === 0 ? (
        <p className="card-text">{t("staff.record.contacts_full")}</p>
      ) : open ? (
        <AddContact senior={senior} free={free} onCancel={onClose} onAdded={onAdded} />
      ) : (
        <div className="form-buttons">
          <button type="button" className="btn btn-secondary" onClick={onOpen}>
            <IconPlus />
            {t("staff.record.add_contact")}
          </button>
        </div>
      )}
    </Card>
  );
}

function AddContact({
  senior,
  free,
  onCancel,
  onAdded,
}: {
  senior: SeniorDetailOut;
  free: (1 | 2)[];
  onCancel: () => void;
  onAdded: (c: ContactOut) => void;
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState<Mode>("existing");
  const [family, setFamily] = useState<StaffUserOut[] | null>(null);
  const [choice, setChoice] = useState("");
  const [place, setPlace] = useState<1 | 2>(free[0]);
  const [person, setPerson] = useState({ name: "", email: "", password: "", language: "en" as Language });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const modeName = useId();
  const placeName = useId();

  useEffect(() => {
    apiFetch<StaffUserOut[]>("/api/users?role=family")
      .then(setFamily)
      .catch(() => setFamily([]));
  }, []);

  const linked = senior.contacts.map((c) => c.family_id);
  const offered = (family ?? []).filter((f) => !linked.includes(f.id));

  async function link(familyId: number): Promise<boolean> {
    try {
      const body: ContactIn = { family_id: familyId, priority: place };
      onAdded(await postJson<ContactOut>(`/api/seniors/${senior.id}/contacts`, body));
      return true;
    } catch (err) {
      setFormError(err instanceof ApiError && err.status === 409 ? t("staff.err.contact_conflict") : errorText(err, t));
      return false;
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(null);
    if (mode === "existing") {
      if (!choice) return setErrors({ choice: t("staff.err.choose_family") });
      setSaving(true);
      await link(Number(choice));
      setSaving(false);
      return;
    }
    setSaving(true);
    let created: UserOut;
    try {
      const body: CreateUserIn = { role: "family", ...person };
      created = await postJson<UserOut>("/api/users", body);
    } catch (err) {
      const placed = placeErrors(err, t, NEW_WORDS, NEW_CODES);
      setErrors(placed.fields);
      setFormError(placed.rest);
      setSaving(false);
      return;
    }
    if (!(await link(created.id))) {
      // The account exists now: offer it in the list, chosen, so the link can be tried again.
      setFamily((list) => [...(list ?? []), { id: created.id, name: created.name, email: person.email, role: "family" }]);
      setChoice(String(created.id));
      setMode("existing");
    }
    setSaving(false);
  }

  return (
    <form className="card-form add-contact" onSubmit={submit} noValidate aria-label={t("staff.record.add_contact")}>
      <fieldset className="choice-group">
        <legend>{t("staff.contact.who")}</legend>
        <div className="segmented">
          {(
            [
              ["existing", "staff.contact.existing"],
              ["new", "staff.contact.new"],
            ] as [Mode, Key][]
          ).map(([value, key]) => (
            <label key={value} className="segment">
              <input type="radio" name={modeName} checked={mode === value} onChange={() => setMode(value)} />
              {t(key)}
            </label>
          ))}
        </div>
      </fieldset>
      {mode === "existing" ? (
        <Field label={t("staff.contact.member")} error={errors.choice}>
          {(p) => (
            <select {...p} value={choice} onChange={(e) => setChoice(e.target.value)} disabled={family === null}>
              <option value="">{t(family === null ? "common.loading" : "staff.contact.choose")}</option>
              {offered.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      ) : (
        <>
          <Field label={t("staff.field.name")} error={errors.name}>
            {(p) => (
              <input {...p} autoComplete="off" value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} />
            )}
          </Field>
          <Field label={t("auth.email")} error={errors.email}>
            {(p) => (
              <input
                {...p}
                type="email"
                autoComplete="off"
                value={person.email}
                onChange={(e) => setPerson({ ...person, email: e.target.value })}
              />
            )}
          </Field>
          <Field label={t("staff.contact.password")} hint={t("staff.contact.password_hint")} error={errors.password}>
            {(p) => (
              <input
                {...p}
                type="text"
                autoComplete="off"
                value={person.password}
                onChange={(e) => setPerson({ ...person, password: e.target.value })}
              />
            )}
          </Field>
          <LanguageField value={person.language} onChange={(language) => setPerson({ ...person, language })} />
        </>
      )}
      {free.length === 2 ? (
        <fieldset className="choice-group">
          <legend>{t("staff.contact.place")}</legend>
          <div className="segmented">
            {free.map((p) => (
              <label key={p} className="segment">
                <input type="radio" name={placeName} checked={place === p} onChange={() => setPlace(p)} />
                {t(p === 1 ? "staff.case.first_contact" : "staff.case.second_contact")}
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <p className="card-text">{t(PLACE_WORD[free[0]])}</p>
      )}
      {formError && (
        <p className="alert" role="alert">
          {formError}
        </p>
      )}
      <FormButtons save={t("staff.contact.add")} saving={saving} savingWord={t("staff.contact.adding")} onCancel={onCancel} />
    </form>
  );
}
