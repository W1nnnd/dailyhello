// The follow-up panel: one missed check-in as staff work it. Who (phone, address, care note), the contacts, what has
// happened so far as a short timeline, and the three ways forward: send a visit, record a check-in, or close the
// case with one of the five outcomes. Beside the board on a desktop; a full-width sheet below 1024px.
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { ApiError, apiFetch, postJson } from "../api/client";
import type {
  CloseEscalationIn,
  EscalationDetailOut,
  SeniorDetailOut,
  StaffOutcome,
  StaffUserOut,
} from "../api/types";
import {
  Badge,
  closedWords,
  formatPhone,
  outcomeWords,
  plural,
  STAFF_OUTCOMES,
  timeOn,
} from "../pages/staff/shared";
import { dayParts, formatSgtTime, sgtDate } from "../utils/time";
import { errorText } from "./ErrorMessage";
import { IconAlert, IconClose, IconInfo, IconPhone, IconSettled } from "./icons";

const VISIT_HOURS = 2; // a visit is due within 2 hours of being sent (spec §5.2)
const CLOSED_ELSEWHERE = "This case has already been closed";

interface Step {
  at: string;
  text: string;
  note?: string | null;
}

/** The case in plain words with times, oldest first. */
export function timeline(c: EscalationDetailOut, checkinEnd: string | null): Step[] {
  const steps: Step[] = [];
  const who = c.family_contact_name ?? "Family";
  // The window's end on the case's day, in Singapore time: when the check-in was missed.
  const missed = checkinEnd ? new Date(`${c.day}T${checkinEnd.slice(0, 5)}:00+08:00`).toISOString() : c.opened_at;
  steps.push({ at: missed, text: "No check-in" });
  if (c.family_notified_at) steps.push({ at: c.family_notified_at, text: `${who} asked by SMS` });
  if (c.family_reply_at && c.family_reply) {
    steps.push({
      at: c.family_reply_at,
      text: c.family_reply === "reached_ok" ? `${who} reached them. They are safe` : `${who} could not reach them`,
    });
  }
  if (c.centre_alerted_at) {
    const lead =
      c.family_reply === "not_reached"
        ? ""
        : !c.family_notified_at
          ? "No family contact. "
          : "No reply. ";
    steps.push({ at: c.centre_alerted_at, text: `${lead}Centre alerted` });
  }
  for (const v of c.visits) {
    const name = v.volunteer_name ?? "A volunteer";
    if (v.window_end) {
      const sent = new Date(Date.parse(v.window_end) - VISIT_HOURS * 3600_000).toISOString();
      steps.push({ at: sent, text: `${name} sent to visit, due by ${formatSgtTime(v.window_end)}` });
    }
    if (v.status === "done" && v.completed_at) {
      steps.push({
        at: v.completed_at,
        text: v.seen_well ? `${name} saw them and they are well` : `${name} visited but did not see them`,
        note: v.note,
      });
    } else if (v.status === "failed" && v.completed_at) {
      steps.push({ at: v.completed_at, text: `${name} could not visit`, note: v.note });
    } else if (v.status === "cancelled" && c.closed_at) {
      steps.push({ at: c.closed_at, text: `${name}'s visit was called off` });
    }
  }
  if (c.closed_at) {
    steps.push({ at: c.closed_at, text: c.outcome ? `Closed: ${outcomeWords(c.outcome)}` : "Closed", note: c.note });
  }
  return steps
    .map((s, i) => ({ s, i }))
    .sort((a, b) => Date.parse(a.s.at) - Date.parse(b.s.at) || a.i - b.i)
    .map(({ s }) => s);
}

type Mode = "idle" | "closing";

export default function EscalationPanel({
  escalationId,
  seniorId,
  seniorName,
  today,
  refreshKey,
  onChanged,
  onClose,
}: {
  escalationId: number;
  seniorId: number;
  seniorName: string;
  today: string | null; // the centre's Singapore date, when known
  refreshKey: number; // changes when the board refetches
  onChanged: () => void; // something changed: the board reloads
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<EscalationDetailOut | null>(null);
  const [senior, setSenior] = useState<SeniorDetailOut | null>(null);
  const [volunteers, setVolunteers] = useState<StaffUserOut[]>([]);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [volunteerId, setVolunteerId] = useState("");
  const [mode, setMode] = useState<Mode>("idle");
  const [outcome, setOutcome] = useState<StaffOutcome | null>(null);
  const [note, setNote] = useState("");
  // An error shows beside the action that caused it.
  const [error, setError] = useState<{ text: string; at: "send" | "close" | "case" } | null>(null);
  const [busy, setBusy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const closingRef = useRef<HTMLFormElement>(null);
  const titleId = `case-${escalationId}-title`;

  const loadCase = useCallback(async () => {
    try {
      setDetail(await apiFetch<EscalationDetailOut>(`/api/escalations/${escalationId}`));
      setLoadError(null);
    } catch (err) {
      setLoadError(err);
    }
  }, [escalationId]);

  // The senior's record and the volunteers once per opening: reading a senior's record is audited.
  const loadOnce = useCallback(async () => {
    setLoadError(null);
    try {
      const [s, v] = await Promise.all([
        apiFetch<SeniorDetailOut>(`/api/seniors/${seniorId}`),
        apiFetch<StaffUserOut[]>("/api/users?role=volunteer"),
      ]);
      setSenior(s);
      setVolunteers(v);
    } catch (err) {
      setLoadError(err);
    }
  }, [seniorId]);

  useEffect(() => {
    loadOnce();
  }, [loadOnce]);

  useEffect(() => {
    loadCase();
  }, [loadCase, refreshKey]);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Opening the close step puts focus on the first outcome, which also brings the step into view.
  useEffect(() => {
    if (mode === "closing") closingRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [mode]);

  /** Run one action; afterwards the panel and the board both reload. */
  async function act(at: "send" | "close" | "case", request: () => Promise<unknown>, after?: () => void) {
    setBusy(true);
    setError(null);
    try {
      await request();
      after?.();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setError({ text: CLOSED_ELSEWHERE, at: "case" });
      else setError({ text: errorText(err), at });
    } finally {
      setBusy(false);
      await loadCase();
      onChanged();
    }
  }

  function sendVisit(e: FormEvent) {
    e.preventDefault();
    if (!volunteerId) return setError({ text: "Choose a volunteer to send", at: "send" });
    act(
      "send",
      () => postJson(`/api/escalations/${escalationId}/visit`, { volunteer_id: Number(volunteerId) }),
      () => setVolunteerId(""),
    );
  }

  function recordCheckin() {
    act("case", () => postJson(`/api/seniors/${seniorId}/checkins`, {}));
  }

  function closeCase(e: FormEvent) {
    e.preventDefault();
    if (outcome === null) return setError({ text: "Choose what happened", at: "close" });
    const body: CloseEscalationIn = { outcome };
    if (note.trim()) body.note = note.trim();
    act(
      "close",
      () => postJson(`/api/escalations/${escalationId}/close`, body),
      () => setMode("idle"),
    );
  }

  const closed = detail?.closed_at != null;
  const onItsWay = detail?.visits.some((v) => v.status === "open" || v.status === "assigned") ?? false;
  const sendIsPrimary = !onItsWay && mode === "idle";
  const earlierDay = detail && today && detail.day !== today ? dayParts(detail.day).full : null;
  const steps = detail ? timeline(detail, senior?.checkin_end ?? null) : [];

  return (
    <aside className="case-panel" aria-labelledby={titleId} role="region">
      <div className="case-head">
        <div className="case-title">
          <h2 id={titleId} ref={headingRef} tabIndex={-1} aria-label={`Follow up: ${seniorName}`}>
            {seniorName}
          </h2>
        </div>
        <button type="button" className="btn btn-ghost btn-small case-close" onClick={onClose}>
          <IconClose />
          Close
        </button>
      </div>

      {loadError != null && detail === null ? (
        <div className="staff-stack">
          <p className="alert" role="alert">
            We cannot load this case. {errorText(loadError)}
          </p>
          <button
            type="button"
            className="btn btn-secondary staff-retry"
            onClick={() => {
              loadOnce();
              loadCase();
            }}
          >
            Try again
          </button>
        </div>
      ) : detail === null ? (
        <p className="loading" role="status">
          Loading the case…
        </p>
      ) : (
        <>
          <div className="case-status">
            {closed ? (
              <Badge look={{ word: "Closed", tint: "state-away", icon: IconSettled }} />
            ) : detail.centre_alerted_at ? (
              <Badge look={{ word: "Centre alerted", tint: "state-centre", icon: IconAlert }} />
            ) : (
              <Badge look={{ word: "Family asked", tint: "state-family", icon: IconPhone }} />
            )}
            {earlierDay && <span className="case-day">Case from {earlierDay}</span>}
          </div>

          {senior && (
            <section className="case-section" aria-label="Who">
              <dl className="case-facts">
                <div>
                  <dt>Phone</dt>
                  <dd>
                    <a href={`tel:${senior.phone}`}>{formatPhone(senior.phone)}</a>
                  </dd>
                </div>
                <div>
                  <dt>Address</dt>
                  <dd>{senior.address}</dd>
                </div>
                <div>
                  <dt>{plural(senior.contacts.length, "Contact", "Contacts")}</dt>
                  <dd>
                    {senior.contacts.length === 0 ? (
                      <span className="muted">No family contact</span>
                    ) : (
                      <ul className="case-contacts">
                        {senior.contacts.map((c) => (
                          <li key={c.family_id}>
                            <span>{c.family_name}</span>
                            <span className="muted">{c.priority === 1 ? "First contact" : "Second contact"}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </dd>
                </div>
              </dl>
              {senior.care_note && (
                <div className="care-note" role="note">
                  <IconInfo />
                  <div>
                    <p className="case-label">Care note</p>
                    <p>{senior.care_note}</p>
                  </div>
                </div>
              )}
            </section>
          )}

          <section className="case-section" aria-labelledby={`${titleId}-steps`}>
            <h3 id={`${titleId}-steps`} className="case-label">
              What has happened
            </h3>
            <ol
              className={steps.some((st) => sgtDate(st.at) !== detail.day) ? "case-steps case-steps-dated" : "case-steps"}
              aria-labelledby={`${titleId}-steps`}
            >
              {steps.map((s, i) => (
                <li key={i}>
                  <time dateTime={s.at}>{timeOn(s.at, detail.day)}</time>
                  <span className="case-step-text">
                    {s.text}
                    {s.note && <span className="case-step-note">{s.note}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </section>

          {error?.at === "case" && (
            <p className="alert" role="alert">
              {error.text}
            </p>
          )}

          {closed ? (
            <section className="case-section case-done">
              <p className="case-outcome state-away">
                <IconSettled />
                {closedWords(detail.outcome)}
              </p>
              <button type="button" className="btn btn-secondary case-dismiss" onClick={onClose}>
                Done
              </button>
            </section>
          ) : (
            <section className="case-section case-actions" aria-label="What to do">
              <form className="case-send" onSubmit={sendVisit} noValidate>
                <label htmlFor={`${titleId}-volunteer`} className="case-label">
                  Send a visit
                </label>
                <div className="case-send-row">
                  <select
                    id={`${titleId}-volunteer`}
                    value={volunteerId}
                    onChange={(e) => setVolunteerId(e.target.value)}
                  >
                    <option value="">Choose a volunteer</option>
                    {volunteers.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                  <button type="submit" className={sendIsPrimary ? "btn btn-primary" : "btn btn-secondary"} disabled={busy}>
                    Send
                  </button>
                </div>
                {onItsWay && <p className="hint">A visit is on its way. Send another only if it cannot happen</p>}
                {error?.at === "send" && (
                  <p className="alert" role="alert">
                    {error.text}
                  </p>
                )}
              </form>

              {mode === "idle" ? (
                <div className="case-buttons">
                  <button type="button" className="btn btn-secondary" disabled={busy} onClick={recordCheckin}>
                    Record check-in
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busy}
                    onClick={() => {
                      setError(null);
                      setMode("closing");
                    }}
                  >
                    Close with outcome
                  </button>
                </div>
              ) : (
                <form ref={closingRef} className="case-closing" onSubmit={closeCase} noValidate>
                  <fieldset className="answer-group" aria-invalid={error?.at === "close"}>
                    <legend className="case-label">What happened?</legend>
                    <div className="answers">
                      {STAFF_OUTCOMES.map(([value, label]) => (
                        <label key={value} className="answer">
                          <input
                            type="radio"
                            name={`${titleId}-outcome`}
                            value={value}
                            checked={outcome === value}
                            onChange={() => setOutcome(value)}
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="field">
                    <label htmlFor={`${titleId}-note`}>Note (optional)</label>
                    <textarea
                      id={`${titleId}-note`}
                      value={note}
                      maxLength={1000}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </div>
                  {error?.at === "close" && (
                    <p className="alert" role="alert">
                      {error.text}
                    </p>
                  )}
                  <div className="case-buttons">
                    <button type="submit" className="btn btn-primary" disabled={busy}>
                      {busy ? "Closing…" : "Close case"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={busy}
                      onClick={() => {
                        setError(null);
                        setMode("idle");
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}
        </>
      )}
    </aside>
  );
}
