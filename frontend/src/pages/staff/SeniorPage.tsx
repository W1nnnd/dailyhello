// One senior's record. Opening it is audited by the server, so the record is requested once per visit: today's
// check-in state comes from the board's endpoint, and the check-in history from its own, and both refresh on their
// own (after a check-in, when the demo clock moves) without asking for the record again. The page opens on the senior
// as one card with today's check-in at its right (RecordHead); then the cards, in rows of two on one grid, each with
// one job; only one card is in edit mode at a time, and a save updates that card in place. `/staff/seniors/new` is the
// enrolment form.
import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";

import { apiFetch, postJson } from "../../api/client";
import type { Language, SeniorDetailOut, SeniorOut, TodayOut, TodayRow, UpdateSeniorIn } from "../../api/types";
import { DEMO_CLOCK_EVENT } from "../../components/DemoClock";
import { IconBack } from "../../components/icons";
import { LANGS, useI18n } from "../../i18n";
import ContactsCard from "./ContactsCard";
import EnrolSenior from "./EnrolSenior";
import { Audience, FieldErrors, FormButtons, placeErrors } from "./forms";
import PinCard from "./PinCard";
import RecordHead from "./RecordHead";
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
import { checkinWindow, clockOf, dietWord, formatPhone, LoadFailed } from "./shared";
import StaffHead from "./StaffHead";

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
        <StaffHead title={t("staff.record.title")} />
        <LoadFailed what={t("staff.what.record")} error={loadError} onRetry={fetchRecord} />
      </div>
    );
  }
  if (senior === null) {
    return (
      <div className="staff-page">
        <BackLink />
        <StaffHead title={t("staff.record.title")} />
        <p className="loading" role="status">
          {t("staff.record.loading")}
        </p>
      </div>
    );
  }

  const edit = (section: Section) => () => setEditing(section);
  const done = () => setEditing(null);

  return (
    <div className="staff-page record-page">
      <BackLink />
      <RecordHead
        senior={senior}
        today={today}
        quiet={editing !== null}
        onRecorded={async () => {
          await loadToday();
          setCheckinsKey((k) => k + 1);
        }}
      />
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {/* Rows of two on one grid: where they live beside what to know when visiting; who is told beside when no one is
          (away dates); when they check in and what they eat beside their PIN; then the history across the grid */}
      <div className="record-grid">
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
        <PinCard seniorId={senior.id} open={editing === "pin"} onOpen={edit("pin")} onClose={done} />
        <CheckinsCard seniorId={senior.id} refreshKey={checkinsKey} />
      </div>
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
