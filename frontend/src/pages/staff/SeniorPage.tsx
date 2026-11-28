// One senior's record. Opening it is audited by the server, so the record is requested once per visit: today's
// check-in state comes from the board's endpoint, and the check-in history from its own, and both refresh on their
// own (after a check-in, when the demo clock moves) without asking for the record again. Each card has one job; only
// one card is in edit mode at a time, and a save updates that card in place. `/staff/seniors/new` is the enrolment
// form.
import { FormEvent, ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";

import { ApiError, apiFetch, postJson } from "../../api/client";
import type {
  CheckinIn,
  ContactIn,
  ContactOut,
  CreateUserIn,
  Language,
  Mood,
  SeniorDetailOut,
  SeniorOut,
  StaffUserOut,
  TodayOut,
  TodayRow,
  UpdateSeniorIn,
  UserOut,
} from "../../api/types";
import { DEMO_CLOCK_EVENT } from "../../components/DemoClock";
import { errorText } from "../../components/ErrorMessage";
import { IconBack, IconCheck, IconPlus } from "../../components/icons";
import { Key, LANGS, useI18n } from "../../i18n";
import { formatSgtTime } from "../../utils/time";
import EnrolSenior from "./EnrolSenior";
import { Audience, Field, FieldErrors, FormButtons, placeErrors } from "./forms";
import {
  AddressFields,
  coordinate,
  DietFields,
  FIELD_CODES,
  FIELD_WORDS,
  LanguageField,
  NoteFields,
  SeniorDraft,
  WindowFields,
} from "./seniorFields";
import AwayCard from "./AwayCard";
import CheckinsCard from "./CheckinsCard";
import { Card } from "./RecordCard";
import { Badge, CHECKIN_LOOK, checkinWindow, clockOf, dietWord, formatPhone, LoadFailed } from "./shared";

type Section = "contact" | "care" | "notes" | "contacts" | "away" | "pin";

export default function SeniorPage() {
  const { id } = useParams();
  if (id === "new") return <EnrolSenior />;
  return <SeniorRecord key={id} id={Number(id)} />;
}

function draftOf(s: SeniorDetailOut): SeniorDraft {
  return {
    name: s.name,
    phone: s.phone,
    pin: "",
    address: s.address,
    x: String(s.x),
    y: String(s.y),
    checkin_start: clockOf(s.checkin_start),
    checkin_end: clockOf(s.checkin_end),
    diet_flags: s.diet_flags,
    language: s.language ?? "en",
    care_note: s.care_note ?? "",
    staff_notes: s.staff_notes ?? "",
    consent: true,
  };
}

function SeniorRecord({ id }: { id: number }) {
  const { t } = useI18n();
  const location = useLocation();
  const notice = (location.state as { notice?: string } | null)?.notice ?? null;
  const [senior, setSenior] = useState<SeniorDetailOut | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [today, setToday] = useState<TodayRow | null>(null);
  const [editing, setEditing] = useState<Section | null>(null);
  const [checkinsKey, setCheckinsKey] = useState(0); // a check-in recorded here: the history loads again

  // The record: once per visit. The guard holds across React's development double-run of effects, so a second
  // `senior.viewed` entry is never written for one opening.
  const requested = useRef(false);
  const fetchRecord = useCallback(async () => {
    setLoadError(null);
    try {
      setSenior(await apiFetch<SeniorDetailOut>(`/api/seniors/${id}`));
    } catch (err) {
      setLoadError(err);
    }
  }, [id]);
  useEffect(() => {
    if (requested.current) return;
    requested.current = true;
    fetchRecord();
  }, [fetchRecord]);

  // Today's check-in: other data, refreshed freely.
  const latestToday = useRef(0);
  const loadToday = useCallback(async () => {
    const n = ++latestToday.current;
    try {
      const board = await apiFetch<TodayOut>("/api/today");
      if (n === latestToday.current) setToday(board.rows.find((r) => r.senior_id === id) ?? null);
    } catch {
      // the badge keeps its last state; the record does not depend on it
    }
  }, [id]);
  useEffect(() => {
    loadToday();
    window.addEventListener(DEMO_CLOCK_EVENT, loadToday);
    return () => window.removeEventListener(DEMO_CLOCK_EVENT, loadToday);
  }, [loadToday]);

  // The update's answer does not carry the language: what was sent is the saved value.
  function saved(next: SeniorOut, sent: UpdateSeniorIn) {
    setSenior((s) => (s ? { ...next, language: sent.language ?? s.language, contacts: s.contacts } : s));
    setEditing(null);
  }

  if (loadError != null) {
    return (
      <div className="staff-page">
        <BackLink />
        <h1>{t("staff.record.title")}</h1>
        <LoadFailed what={t("staff.what.record")} error={loadError} onRetry={fetchRecord} />
      </div>
    );
  }
  if (senior === null) {
    return (
      <div className="staff-page">
        <BackLink />
        <h1>{t("staff.record.title")}</h1>
        <p className="loading" role="status">
          {t("staff.record.loading")}
        </p>
      </div>
    );
  }

  const look = today ? CHECKIN_LOOK[today.state] : null;
  const edit = (section: Section) => () => setEditing(section);
  const done = () => setEditing(null);

  return (
    <div className="staff-page">
      <BackLink />
      <header className="staff-head">
        <div className="staff-answer">
          <div className="record-title">
            <h1>{senior.name}</h1>
            {look && today && (
              <Badge look={look}>
                {today.state === "CHECKED_IN" && today.checked_in_at
                  ? t("staff.today.checked_in_at", { time: formatSgtTime(today.checked_in_at) })
                  : undefined}
              </Badge>
            )}
          </div>
          <p className="record-audit">{t("staff.record.audit")}</p>
        </div>
      </header>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      <TodayCard
        seniorId={senior.id}
        name={senior.name}
        today={today}
        quiet={editing !== null}
        onRecorded={async () => {
          await loadToday();
          setCheckinsKey((k) => k + 1);
        }}
      />
      <div className="record-grid">
        <div className="record-col">
          <Card title={t("staff.record.contact_card")} editing={editing === "contact"} onEdit={edit("contact")}>
            {editing === "contact" ? (
              <EditForm
                senior={senior}
                onSaved={saved}
                onCancel={done}
                body={(d) => ({
                  address: d.address,
                  x: coordinate(d.x),
                  y: coordinate(d.y),
                  ...(d.language !== (senior.language ?? "en") ? { language: d.language } : {}), // only when it changed
                })}
                fields={(p) => (
                  <>
                    <AddressFields {...p} />
                    <LanguageField value={p.draft.language} onChange={(language) => p.set({ language })} />
                  </>
                )}
              />
            ) : (
              <dl className="facts">
                <Fact label={t("staff.case.phone")}>
                  <span className="num phone">{formatPhone(senior.phone)}</span>
                </Fact>
                <Fact label={t("staff.case.address")}>{senior.address}</Fact>
                <Fact label={t("staff.record.location")}>
                  <span className="num">
                    {senior.x}, {senior.y}
                  </span>
                  <span className="fact-note">{t("staff.record.location_note")}</span>
                </Fact>
                <Fact label={t("staff.language.title")}>
                  <LanguageName code={senior.language ?? "en"} />
                </Fact>
              </dl>
            )}
          </Card>
          <Card title={t("staff.record.care_card")} editing={editing === "care"} onEdit={edit("care")}>
            {editing === "care" ? (
              <EditForm
                senior={senior}
                onSaved={saved}
                onCancel={done}
                body={(d) => ({ checkin_start: d.checkin_start, checkin_end: d.checkin_end, diet_flags: d.diet_flags })}
                fields={(p) => (
                  <>
                    <WindowFields {...p} />
                    <DietFields {...p} />
                  </>
                )}
              />
            ) : (
              <dl className="facts">
                <Fact label={t("staff.field.checkin_time")}>
                  <span className="num">{checkinWindow(senior.checkin_start, senior.checkin_end, t)}</span>
                </Fact>
                <Fact label={t("staff.diet.title")}>
                  {senior.diet_flags.length ? (
                    <span className="chips">
                      {senior.diet_flags.map((f) => (
                        <span key={f} className="chip">
                          {dietWord(f, t)}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="dash-word">{t("common.none")}</span>
                  )}
                </Fact>
              </dl>
            )}
          </Card>
          <Card title={t("staff.notes.title")} editing={editing === "notes"} onEdit={edit("notes")}>
            {editing === "notes" ? (
              <EditForm
                senior={senior}
                onSaved={saved}
                onCancel={done}
                body={(d) => ({ care_note: d.care_note.trim() || null, staff_notes: d.staff_notes.trim() || null })}
                fields={(p) => <NoteFields {...p} />}
              />
            ) : (
              <div className="notes">
                <Note title={t("staff.notes.visit")} who="volunteers" text={senior.care_note} />
                <Note title={t("staff.notes.staff")} who="staff" text={senior.staff_notes} />
              </div>
            )}
          </Card>
        </div>
        <div className="record-col">
          <ContactsCard
            senior={senior}
            open={editing === "contacts"}
            onOpen={edit("contacts")}
            onClose={done}
            onAdded={(c) => {
              setSenior((s) => (s ? { ...s, contacts: [...s.contacts, c].sort((a, b) => a.priority - b.priority) } : s));
              setEditing(null);
            }}
          />
          <AwayCard seniorId={senior.id} open={editing === "away"} onOpen={edit("away")} onClose={done} />
          <PinCard seniorId={senior.id} open={editing === "pin"} onOpen={edit("pin")} onClose={done} />
        </div>
      </div>
      <CheckinsCard seniorId={senior.id} refreshKey={checkinsKey} />
    </div>
  );
}

function BackLink() {
  const { t } = useI18n();
  return (
    <Link to="/staff/seniors" className="back-link">
      <IconBack />
      {t("staff.enrol.back")}
    </Link>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** A language named in itself, whatever the page's language (so a reader of one can find the other). */
function LanguageName({ code }: { code: Language }) {
  const l = LANGS.find((x) => x.code === code);
  return <span lang={l?.htmlLang}>{l?.name ?? code}</span>;
}

function Note({ title, who, text }: { title: string; who: "volunteers" | "staff"; text: string | null }) {
  const { t } = useI18n();
  return (
    <div className="note">
      <div className="note-head">
        <h3>{title}</h3>
        <Audience who={who} />
      </div>
      {text ? <p className="note-text">{text}</p> : <p className="dash-word">{t("staff.notes.none_yet")}</p>}
    </div>
  );
}

/** One card's edit form: the card's fields, prefilled from the record; Save sends only those fields. */
function EditForm({
  senior,
  body,
  fields,
  onSaved,
  onCancel,
}: {
  senior: SeniorDetailOut;
  body: (d: SeniorDraft) => UpdateSeniorIn;
  fields: (p: { draft: SeniorDraft; errors: FieldErrors; set: (c: Partial<SeniorDraft>) => void }) => ReactNode;
  onSaved: (s: SeniorOut, sent: UpdateSeniorIn) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(() => draftOf(senior));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>("input, textarea, select")?.focus(); // edit mode starts on its first field
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setFormError(null);
    try {
      const sent = body(draft);
      onSaved(await postJson<SeniorOut>(`/api/seniors/${senior.id}`, sent, "PATCH"), sent);
    } catch (err) {
      const placed = placeErrors(err, t, FIELD_WORDS, FIELD_CODES);
      setErrors(placed.fields);
      setFormError(placed.rest);
      setSaving(false);
    }
  }

  return (
    <form ref={formRef} className="card-form" onSubmit={submit} noValidate>
      {fields({ draft, errors, set: (c) => setDraft((d) => ({ ...d, ...c })) })}
      {formError && (
        <p className="alert" role="alert">
          {formError}
        </p>
      )}
      <FormButtons save={t("common.save")} saving={saving} savingWord={t("common.saving")} onCancel={onCancel} />
    </form>
  );
}

const MOODS: [Mood, Key][] = [
  ["good", "staff.record.mood.good"],
  ["okay", "staff.record.mood.okay"],
  ["not_good", "staff.record.mood.not_good"],
];

/** Today's check-in, and recording it on the senior's behalf with an optional mood. */
function TodayCard({
  seniorId,
  name,
  today,
  quiet,
  onRecorded,
}: {
  seniorId: number;
  name: string;
  today: TodayRow | null;
  quiet: boolean; // another card is being edited: its Save is the screen's one primary button
  onRecorded: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [mood, setMood] = useState<Mood | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const moodName = useId();
  const checkedIn = today?.state === "CHECKED_IN";

  async function record(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body: CheckinIn = mood ? { mood } : {};
      await postJson(`/api/seniors/${seniorId}/checkins`, body);
      await onRecorded();
    } catch (err) {
      setError(t("staff.today.record_failed", { name, error: errorText(err, t) }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card title={t("shell.nav.today")} className="today-card">
      {checkedIn ? (
        <p className="today-done">
          <span className="today-done-icon">
            <IconCheck />
          </span>
          {today?.checked_in_at ? t("staff.today.checked_in_at", { time: formatSgtTime(today.checked_in_at) }) : t("family.state.checked_in")}
        </p>
      ) : (
        <form className="card-form" onSubmit={record} noValidate>
          <p className="card-text">{t("staff.record.today_text")}</p>
          <fieldset className="choice-group">
            <legend>{t("staff.record.how_are_they")}</legend>
            <div className="moods">
              {MOODS.map(([value, key]) => (
                <label key={value} className="segment">
                  <input
                    type="radio"
                    name={moodName}
                    value={value}
                    checked={mood === value}
                    onChange={() => setMood(value)}
                  />
                  {t(key)}
                </label>
              ))}
            </div>
          </fieldset>
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
          <div className="form-buttons">
            <button type="submit" className={quiet ? "btn btn-secondary" : "btn btn-primary"} disabled={saving}>
              {t(saving ? "staff.record.recording" : "staff.case.record_checkin")}
            </button>
          </div>
        </form>
      )}
    </Card>
  );
}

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
function ContactsCard({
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
        <p className="dash-word">{t("staff.record.no_contacts")}</p>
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

/** Reset PIN: the new PIN, then a confirmation in words, then the reminder to tell them. */
function PinCard({
  seniorId,
  open,
  onOpen,
  onClose,
}: {
  seniorId: number;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [pin, setPin] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [changed, setChanged] = useState(false);

  function start() {
    setPin("");
    setConfirming(false);
    setError(null);
    setChanged(false);
    onOpen();
  }

  function next(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(pin)) return setError(t("staff.err.pin"));
    setError(null);
    setConfirming(true);
  }

  async function replace() {
    setSaving(true);
    setError(null);
    try {
      await postJson(`/api/seniors/${seniorId}/reset-pin`, { pin });
      setPin(""); // saved: the new PIN is not kept on the page
      setConfirming(false);
      setChanged(true);
      onClose();
    } catch (err) {
      setError(errorText(err, t));
    } finally {
      setSaving(false);
    }
  }

  let body: ReactNode;
  if (!open) {
    body = (
      <>
        {changed ? (
          <p className="today-done" role="status">
            <span className="today-done-icon">
              <IconCheck />
            </span>
            {t("staff.pin.changed")}
          </p>
        ) : (
          <p className="card-text">{t("staff.pin.text")}</p>
        )}
        <div className="form-buttons">
          <button type="button" className="btn btn-secondary" onClick={start}>
            {t("staff.pin.reset")}
          </button>
        </div>
      </>
    );
  } else if (!confirming) {
    body = (
      <form className="card-form" onSubmit={next} noValidate>
        <Field label={t("staff.pin.new")} hint={t("staff.pin.new_hint")} error={error ?? undefined}>
          {(p) => (
            <input
              {...p}
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              className="num pin-input"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              autoFocus
            />
          )}
        </Field>
        <FormButtons save={t("common.continue")} saving={false} savingWord="" onCancel={onClose} />
      </form>
    );
  } else {
    body = (
      <div className="card-form">
        <p className="confirm-text" role="alert">
          {t("staff.pin.replaces")}
        </p>
        <p className="card-text">
          {t("staff.pin.new_is")} <span className="num pin-show">{pin}</span>
        </p>
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        <div className="form-buttons">
          <button type="button" className="btn btn-primary" disabled={saving} onClick={replace}>
            {t(saving ? "staff.pin.replacing" : "staff.pin.replace")}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setConfirming(false)}>
            {t("common.back")}
          </button>
        </div>
      </div>
    );
  }
  return (
    <Card title={t("auth.pin")} editing={open}>
      {body}
    </Card>
  );
}
