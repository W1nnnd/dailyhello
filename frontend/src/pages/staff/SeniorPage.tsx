// One senior's record. Opening it is audited by the server, so the record is requested once per visit: today's
// check-in state comes from the board's endpoint and refreshes on its own (after a check-in, when the demo clock
// moves) without asking for the record again. Each card has one job; only one card is in edit mode at a time, and a
// save updates that card in place. `/staff/seniors/new` is the enrolment form.
import { FormEvent, ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";

import { ApiError, apiFetch, postJson } from "../../api/client";
import type {
  CheckinIn,
  ContactIn,
  ContactOut,
  CreateUserIn,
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
import { formatSgtTime } from "../../utils/time";
import EnrolSenior from "./EnrolSenior";
import { Audience, Field, FieldErrors, FormButtons, placeErrors } from "./forms";
import {
  AddressFields,
  coordinate,
  DietFields,
  FIELD_CODES,
  FIELD_WORDS,
  NoteFields,
  SeniorDraft,
  WindowFields,
} from "./seniorFields";
import { Badge, CHECKIN_LOOK, checkinWindow, clockOf, dietWord, formatPhone, LoadFailed } from "./shared";

type Section = "contact" | "care" | "notes" | "contacts" | "pin";

export default function SeniorPage() {
  const { id } = useParams();
  if (id === "new") return <EnrolSenior />;
  return <SeniorRecord key={id} id={Number(id)} />;
}

function draftOf(s: SeniorOut): SeniorDraft {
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
    care_note: s.care_note ?? "",
    staff_notes: s.staff_notes ?? "",
    consent: true,
  };
}

function SeniorRecord({ id }: { id: number }) {
  const location = useLocation();
  const notice = (location.state as { notice?: string } | null)?.notice ?? null;
  const [senior, setSenior] = useState<SeniorDetailOut | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [today, setToday] = useState<TodayRow | null>(null);
  const [editing, setEditing] = useState<Section | null>(null);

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

  function saved(next: SeniorOut) {
    setSenior((s) => (s ? { ...next, contacts: s.contacts } : s));
    setEditing(null);
  }

  if (loadError != null) {
    return (
      <div className="staff-page">
        <BackLink />
        <h1>Senior record</h1>
        <LoadFailed what="this record" error={loadError} onRetry={fetchRecord} />
      </div>
    );
  }
  if (senior === null) {
    return (
      <div className="staff-page">
        <BackLink />
        <h1>Senior record</h1>
        <p className="loading" role="status">
          Loading the record…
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
                  ? `Checked in ${formatSgtTime(today.checked_in_at)}`
                  : look.word}
              </Badge>
            )}
          </div>
          <p className="record-audit">Opening this record is noted in the activity log</p>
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
        onRecorded={loadToday}
      />
      <div className="record-grid">
        <div className="record-col">
          <Card title="Contact and address" editing={editing === "contact"} onEdit={edit("contact")}>
            {editing === "contact" ? (
              <EditForm
                senior={senior}
                onSaved={saved}
                onCancel={done}
                body={(d) => ({ address: d.address, x: coordinate(d.x), y: coordinate(d.y) })}
                fields={(p) => <AddressFields {...p} />}
              />
            ) : (
              <dl className="facts">
                <Fact label="Phone">
                  <span className="num phone">{formatPhone(senior.phone)}</span>
                </Fact>
                <Fact label="Address">{senior.address}</Fact>
                <Fact label="Location">
                  <span className="num">
                    {senior.x}, {senior.y}
                  </span>
                  <span className="fact-note">SVY21, from OneMap</span>
                </Fact>
              </dl>
            )}
          </Card>
          <Card title="Check-in time and diet notes" editing={editing === "care"} onEdit={edit("care")}>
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
                <Fact label="Check-in time">
                  <span className="num">{checkinWindow(senior.checkin_start, senior.checkin_end)}</span>
                </Fact>
                <Fact label="Diet notes">
                  {senior.diet_flags.length ? (
                    <span className="chips">
                      {senior.diet_flags.map((f) => (
                        <span key={f} className="chip">
                          {dietWord(f)}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="dash-word">None</span>
                  )}
                </Fact>
              </dl>
            )}
          </Card>
          <Card title="Notes" editing={editing === "notes"} onEdit={edit("notes")}>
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
                <Note title="Visit note for volunteers" who="volunteers" text={senior.care_note} />
                <Note title="Staff notes" who="staff" text={senior.staff_notes} />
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
          <PinCard seniorId={senior.id} open={editing === "pin"} onOpen={edit("pin")} onClose={done} />
        </div>
      </div>
    </div>
  );
}

function BackLink() {
  return (
    <Link to="/staff/seniors" className="back-link">
      <IconBack />
      Back to seniors
    </Link>
  );
}

/** A card with one job: its title, and "Edit" where editing applies. */
function Card({
  title,
  editing,
  onEdit,
  className,
  children,
}: {
  title: string;
  editing?: boolean;
  onEdit?: () => void;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  const classes = ["card record-card", editing ? "is-editing" : "", className ?? ""].filter(Boolean).join(" ");
  return (
    <section className={classes} aria-labelledby={id}>
      <div className="record-card-head">
        <h2 id={id}>{title}</h2>
        {onEdit && !editing && (
          <button type="button" className="btn btn-ghost btn-small edit-button" onClick={onEdit}>
            Edit
          </button>
        )}
      </div>
      {children}
    </section>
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

function Note({ title, who, text }: { title: string; who: "volunteers" | "staff"; text: string | null }) {
  return (
    <div className="note">
      <div className="note-head">
        <h3>{title}</h3>
        <Audience who={who} />
      </div>
      {text ? <p className="note-text">{text}</p> : <p className="dash-word">None yet</p>}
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
  senior: SeniorOut;
  body: (d: SeniorDraft) => UpdateSeniorIn;
  fields: (p: { draft: SeniorDraft; errors: FieldErrors; set: (c: Partial<SeniorDraft>) => void }) => ReactNode;
  onSaved: (s: SeniorOut) => void;
  onCancel: () => void;
}) {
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
      onSaved(await postJson<SeniorOut>(`/api/seniors/${senior.id}`, body(draft), "PATCH"));
    } catch (err) {
      const placed = placeErrors(err, FIELD_WORDS, FIELD_CODES);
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
      <FormButtons save="Save" saving={saving} savingWord="Saving…" onCancel={onCancel} />
    </form>
  );
}

const MOODS: [Mood, string][] = [
  ["good", "Good"],
  ["okay", "Okay"],
  ["not_good", "Not good"],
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
      setError(`We could not record the check-in for ${name}. ${errorText(err)}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card title="Today" className="today-card">
      {checkedIn ? (
        <p className="today-done">
          <span className="today-done-icon">
            <IconCheck />
          </span>
          {today?.checked_in_at ? `Checked in ${formatSgtTime(today.checked_in_at)}` : "Checked in"}
        </p>
      ) : (
        <form className="card-form" onSubmit={record} noValidate>
          <p className="card-text">For when they call the centre, or staff see them in person</p>
          <fieldset className="choice-group">
            <legend>How are they? (optional)</legend>
            <div className="moods">
              {MOODS.map(([value, word]) => (
                <label key={value} className="segment">
                  <input
                    type="radio"
                    name={moodName}
                    value={value}
                    checked={mood === value}
                    onChange={() => setMood(value)}
                  />
                  {word}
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
              {saving ? "Recording…" : "Record check-in"}
            </button>
          </div>
        </form>
      )}
    </Card>
  );
}

const PLACE_WORD: Record<1 | 2, string> = { 1: "first", 2: "second" };
type Mode = "existing" | "new";

const NEW_WORDS: Record<string, string> = {
  name: "Enter their name",
  email: "Enter an email address, such as name@domain.sg",
  password: "Use at least 8 characters",
};
const NEW_CODES: Record<string, [string, string]> = {
  email_taken: ["email", "An account with this email already exists"],
};
const CONFLICT = "This person is already a contact, or that place is taken";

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
  const taken = senior.contacts.map((c) => c.priority);
  const free = ([1, 2] as const).filter((p) => !taken.includes(p));
  return (
    <Card title="Family contacts" editing={open}>
      {senior.contacts.length > 0 ? (
        <ol className="contacts">
          {senior.contacts.map((c) => (
            <li key={c.family_id}>
              <span className="contact-name">{c.family_name}</span>
              <span className="contact-place">{c.priority === 1 ? "First contact" : "Second contact"}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="dash-word">No family contact yet. The centre is alerted straight away when they miss a check-in</p>
      )}
      {free.length === 0 ? (
        <p className="card-text">Two contacts is the most a senior can have</p>
      ) : open ? (
        <AddContact senior={senior} free={free} onCancel={onClose} onAdded={onAdded} />
      ) : (
        <div className="form-buttons">
          <button type="button" className="btn btn-secondary" onClick={onOpen}>
            <IconPlus />
            Add a family contact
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
  const [mode, setMode] = useState<Mode>("existing");
  const [family, setFamily] = useState<StaffUserOut[] | null>(null);
  const [choice, setChoice] = useState("");
  const [place, setPlace] = useState<1 | 2>(free[0]);
  const [person, setPerson] = useState({ name: "", email: "", password: "" });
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
      setFormError(err instanceof ApiError && err.status === 409 ? CONFLICT : errorText(err));
      return false;
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(null);
    if (mode === "existing") {
      if (!choice) return setErrors({ choice: "Choose a family member" });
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
      const placed = placeErrors(err, NEW_WORDS, NEW_CODES);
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
    <form className="card-form add-contact" onSubmit={submit} noValidate aria-label="Add a family contact">
      <fieldset className="choice-group">
        <legend>Who</legend>
        <div className="segmented">
          {(
            [
              ["existing", "Already registered"],
              ["new", "New family member"],
            ] as [Mode, string][]
          ).map(([value, word]) => (
            <label key={value} className="segment">
              <input type="radio" name={modeName} checked={mode === value} onChange={() => setMode(value)} />
              {word}
            </label>
          ))}
        </div>
      </fieldset>
      {mode === "existing" ? (
        <Field label="Family member" error={errors.choice}>
          {(p) => (
            <select {...p} value={choice} onChange={(e) => setChoice(e.target.value)} disabled={family === null}>
              <option value="">{family === null ? "Loading…" : "Choose"}</option>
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
          <Field label="Name" error={errors.name}>
            {(p) => (
              <input {...p} autoComplete="off" value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} />
            )}
          </Field>
          <Field label="Email" error={errors.email}>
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
          <Field label="Password to give them" hint="At least 8 characters. They sign in with their email and this" error={errors.password}>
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
        </>
      )}
      {free.length === 2 ? (
        <fieldset className="choice-group">
          <legend>Place</legend>
          <div className="segmented">
            {free.map((p) => (
              <label key={p} className="segment">
                <input type="radio" name={placeName} checked={place === p} onChange={() => setPlace(p)} />
                {p === 1 ? "First contact" : "Second contact"}
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <p className="card-text">They will be the {PLACE_WORD[free[0]]} contact</p>
      )}
      {formError && (
        <p className="alert" role="alert">
          {formError}
        </p>
      )}
      <FormButtons save="Add contact" saving={saving} savingWord="Adding…" onCancel={onCancel} />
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
    if (!/^\d{6}$/.test(pin)) return setError("Enter exactly 6 digits");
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
      setError(errorText(err));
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
            PIN changed. Tell them the new one
          </p>
        ) : (
          <p className="card-text">For when they forget it, or it is locked after five wrong tries</p>
        )}
        <div className="form-buttons">
          <button type="button" className="btn btn-secondary" onClick={start}>
            Reset PIN
          </button>
        </div>
      </>
    );
  } else if (!confirming) {
    body = (
      <form className="card-form" onSubmit={next} noValidate>
        <Field label="New PIN" hint="6 digits" error={error ?? undefined}>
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
        <FormButtons save="Continue" saving={false} savingWord="" onCancel={onClose} />
      </form>
    );
  } else {
    body = (
      <div className="card-form">
        <p className="confirm-text" role="alert">
          This replaces the PIN they use now
        </p>
        <p className="card-text">
          The new PIN is <span className="num pin-show">{pin}</span>
        </p>
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        <div className="form-buttons">
          <button type="button" className="btn btn-primary" disabled={saving} onClick={replace}>
            {saving ? "Replacing…" : "Replace PIN"}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setConfirming(false)}>
            Back
          </button>
        </div>
      </div>
    );
  }
  return (
    <Card title="PIN" editing={open}>
      {body}
    </Card>
  );
}
