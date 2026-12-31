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
  LoadFailed,
  outcomeWords,
  STAFF_OUTCOMES,
  timeOn,
} from "../pages/staff/shared";
import { Translate, useI18n } from "../i18n";
import { formatSgtTime, sgtDate } from "../utils/time";
import { errorText } from "./ErrorMessage";
import {
  IconAlert,
  IconClose,
  IconInfo,
  IconPhone,
  IconSettled,
} from "./icons";

const STICKY_TOP = 16; // px: the panel's sticky offset, var(--space-md)
const FOCUSABLE =
  "a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1'])";

/** Whether a media query holds now; `fallback` where the browser cannot say. */
function useMedia(query: string, fallback: boolean): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window.matchMedia === "function"
      ? window.matchMedia(query).matches
      : fallback,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const list = window.matchMedia(query);
    const onChange = () => setMatches(list.matches);
    list.addEventListener?.("change", onChange);
    return () => list.removeEventListener?.("change", onChange);
  }, [query]);
  return matches;
}

/** True below 1024px, where the panel is a full-screen sheet. */
function useNarrow(): boolean {
  return useMedia("(max-width: 1024px)", false);
}

/** True from 1025px, where an open panel sits beside the board instead of covering it: the query of the CSS that
 *  lays the two side by side (staff.css). The board folds a column away only then, so the page asks here. */
export function usePanelBeside(): boolean {
  return useMedia("(min-width: 1025px)", true);
}

const VISIT_HOURS = 2; // a visit is due within 2 hours of being sent (spec §5.2)
interface Step {
  at: string;
  text: string;
  note?: string | null;
}

/** The case in plain words with times, oldest first. `hasContact` is whether the senior has a family contact, when
 *  that is known: "No family contact" is said only of a senior who has none. A case the tick opened a day late
 *  (the centre alerted straight away, the family never asked) for a senior who has a contact just reads "Centre
 *  alerted". */
export function timeline(
  c: EscalationDetailOut,
  checkinEnd: string | null,
  t: Translate,
  hasContact: boolean | null,
): Step[] {
  const steps: Step[] = [];
  const who = c.family_contact_name ?? t("staff.case.family");
  // The window's end on the case's day, in Singapore time: when the check-in was missed.
  const missed = checkinEnd
    ? new Date(`${c.day}T${checkinEnd.slice(0, 5)}:00+08:00`).toISOString()
    : c.opened_at;
  steps.push({ at: missed, text: t("staff.case.step.no_checkin") });
  if (c.family_notified_at)
    steps.push({ at: c.family_notified_at, text: t("staff.case.step.family_asked", { who }) });
  if (c.family_reply_at && c.family_reply) {
    steps.push({
      at: c.family_reply_at,
      text:
        c.family_reply === "reached_ok"
          ? t("staff.case.step.reached", { who })
          : t("staff.case.step.not_reached", { who }),
    });
  }
  if (c.centre_alerted_at) {
    const text =
      c.family_reply === "not_reached"
        ? t("staff.state.centre_alerted")
        : !c.family_notified_at
          ? hasContact === false
            ? t("staff.case.step.centre_no_contact")
            : t("staff.state.centre_alerted")
          : t("staff.case.step.centre_no_reply");
    steps.push({ at: c.centre_alerted_at, text });
  }
  for (const v of c.visits) {
    const name = v.volunteer_name ?? t("staff.case.a_volunteer");
    if (v.window_end) {
      const sent = new Date(
        Date.parse(v.window_end) - VISIT_HOURS * 3600_000,
      ).toISOString();
      steps.push({
        at: sent,
        text: t("staff.case.step.visit_sent", { name, time: formatSgtTime(v.window_end) }),
      });
    }
    if (v.status === "done" && v.completed_at) {
      steps.push({
        at: v.completed_at,
        text: v.seen_well
          ? t("staff.case.step.visit_well", { name })
          : t("staff.case.step.visit_not_well", { name }),
        // The volunteer's own words, quoted
        note: v.seen_well || !v.note ? v.note : `“${v.note}”`,
      });
    } else if (v.status === "failed" && v.completed_at) {
      steps.push({
        at: v.completed_at,
        text: t("staff.case.step.visit_failed", { name }),
        note: v.note,
      });
    } else if (v.status === "cancelled" && c.closed_at) {
      steps.push({ at: c.closed_at, text: t("staff.case.step.visit_called_off", { name }) });
    }
  }
  if (c.closed_at) {
    steps.push({
      at: c.closed_at,
      text: c.outcome
        ? t("staff.case.step.closed_with", { outcome: outcomeWords(c.outcome, t) })
        : t("staff.case.closed"),
      note: c.note,
    });
  }
  return steps
    .map((s, i) => ({ s, i }))
    .sort((a, b) => Date.parse(a.s.at) - Date.parse(b.s.at) || a.i - b.i)
    .map(({ s }) => s);
}

type Mode = "idle" | "closing";

/** Each part of the panel keeps its own last good data and retries independently. */
function usePanelRead<T>(path: string, refreshKey = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const latest = useRef(0);
  const load = useCallback(async () => {
    const request = ++latest.current;
    setError(null);
    try {
      const result = await apiFetch<T>(path);
      if (request === latest.current) setData(result);
    } catch (err) {
      if (request === latest.current) setError(err);
    }
  }, [path]);

  // A senior record read is audited. StrictMode may run the same opening effect twice.
  const lastRead = useRef<{ path: string; refreshKey: number }>();
  useEffect(() => {
    if (lastRead.current?.path === path && lastRead.current.refreshKey === refreshKey) return;
    lastRead.current = { path, refreshKey };
    load();
  }, [load, path, refreshKey]);
  return { data, error, load };
}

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
  const { t, tn, fmt, lang } = useI18n();
  // Only the case follows board refreshes. The record and roster are read once per opening.
  const { data: detail, error: caseError, load: loadCase } = usePanelRead<EscalationDetailOut>(
    `/api/escalations/${escalationId}`, refreshKey,
  );
  const { data: senior, error: recordError, load: loadRecord } = usePanelRead<SeniorDetailOut>(`/api/seniors/${seniorId}`);
  const { data: volunteers, error: rosterError, load: loadRoster } = usePanelRead<StaffUserOut[]>("/api/users?role=volunteer");
  const [volunteerId, setVolunteerId] = useState("");
  const [mode, setMode] = useState<Mode>("idle");
  const [outcome, setOutcome] = useState<StaffOutcome | null>(null);
  const [note, setNote] = useState("");
  // An error shows beside the action that caused it.
  const [error, setError] = useState<{
    text: string;
    at: "send" | "close" | "case";
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const closingRef = useRef<HTMLFormElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false); // the case scrolls on under the pinned actions: its foot fades (staff.css)

  const markMore = useCallback(() => {
    const el = bodyRef.current;
    setMore(!!el && el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  }, []);
  const sheet = useNarrow();
  const titleId = `case-${escalationId}-title`;

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  // Escape closes the panel, but never from inside a field: a stray key must not throw away a typed note.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest("input, textarea, select") &&
        panelRef.current?.contains(target)
      )
        return;
      onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Below 1024px the panel is a full-screen sheet: a modal dialog, the page behind it still.
  useEffect(() => {
    if (!sheet) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function trap(e: KeyboardEvent) {
      if (e.key !== "Tab" || !panelRef.current) return;
      const items = [
        ...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE),
      ].filter((el) => !el.hasAttribute("disabled"));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const inside = panelRef.current.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", trap);
    return () => {
      document.body.style.overflow = before;
      document.removeEventListener("keydown", trap);
    };
  }, [sheet]);

  // Beside the board the panel never runs past the bottom of the window, so its pinned actions stay in view.
  useEffect(() => {
    if (sheet) return;
    let frame = 0;
    function fit() {
      const el = panelRef.current;
      if (!el) return;
      const top = Math.max(STICKY_TOP, el.getBoundingClientRect().top);
      el.style.setProperty(
        "--panel-max",
        `${Math.max(320, window.innerHeight - top - STICKY_TOP)}px`,
      );
    }
    function onChange() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    }
    fit();
    window.addEventListener("scroll", onChange, { passive: true });
    window.addEventListener("resize", onChange);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onChange);
      window.removeEventListener("resize", onChange);
    };
  }, [sheet]);

  // Beside the board, opening the panel (and opening its close step) brings it to the top of the window, so the
  // case has room above the pinned actions and the five outcomes and Close case are in view together.
  const bringIntoView = useCallback(() => {
    const el = panelRef.current;
    if (!el || sheet || typeof window.scrollBy !== "function") return;
    const top = el.getBoundingClientRect().top;
    if (top > STICKY_TOP) {
      const reduce = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      window.scrollBy({
        top: top - STICKY_TOP,
        behavior: reduce ? "auto" : "smooth",
      });
    }
  }, [sheet]);

  useEffect(() => {
    bringIntoView();
  }, [bringIntoView]);

  useEffect(() => {
    markMore();
    window.addEventListener("resize", markMore);
    return () => window.removeEventListener("resize", markMore);
  });

  useEffect(() => {
    if (mode !== "closing") return;
    bringIntoView();
    closingRef.current
      ?.querySelector<HTMLInputElement>("input")
      ?.focus({ preventScroll: true });
  }, [mode, bringIntoView]);

  /** Run one action; afterwards the panel and the board both reload. */
  async function act(
    at: "send" | "close" | "case",
    request: () => Promise<unknown>,
    after?: () => void,
  ) {
    setBusy(true);
    setError(null);
    try {
      await request();
      after?.();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409)
        setError({ text: t("staff.case.closed_elsewhere"), at: "case" });
      else setError({ text: errorText(err, t), at });
    } finally {
      setBusy(false);
      await loadCase();
      onChanged();
    }
  }

  function sendVisit(e: FormEvent) {
    e.preventDefault();
    if (!volunteerId)
      return setError({ text: t("staff.case.choose_volunteer_error"), at: "send" });
    act(
      "send",
      () =>
        postJson(`/api/escalations/${escalationId}/visit`, {
          volunteer_id: Number(volunteerId),
        }),
      () => setVolunteerId(""),
    );
  }

  function recordCheckin() {
    act("case", () => postJson(`/api/seniors/${seniorId}/checkins`, {}));
  }

  function closeCase(e: FormEvent) {
    e.preventDefault();
    if (outcome === null)
      return setError({ text: t("staff.case.choose_outcome"), at: "close" });
    const body: CloseEscalationIn = { outcome };
    if (note.trim()) body.note = note.trim();
    act(
      "close",
      () => postJson(`/api/escalations/${escalationId}/close`, body),
      () => setMode("idle"),
    );
  }

  const closed = detail?.closed_at != null;
  const onItsWay =
    detail?.visits.some(
      (v) => v.status === "open" || v.status === "assigned",
    ) ?? false;
  const sendIsPrimary = !onItsWay && mode === "idle";
  const earlierDay =
    detail && today && detail.day !== today ? fmt.dayParts(detail.day).full : null;
  // The case's own first contact decides while the senior's detail is absent (loading or failed); once it is there,
  // a contact in either place counts
  const hasContact = detail ? detail.family_contact_name !== null || (senior?.contacts.length ?? 0) > 0 : null;
  const steps = detail ? timeline(detail, senior?.checkin_end ?? null, t, hasContact) : [];

  const caseWarning = caseError != null && (
    <div className="staff-stack">
      <p className="alert" role="alert">
        {t(detail ? "staff.case.refresh_failed" : "staff.case.load_failed", { error: errorText(caseError, t) })}
      </p>
      <button type="button" className="btn btn-secondary staff-retry" onClick={loadCase}>
        {t("common.try_again")}
      </button>
    </div>
  );

  const actions = closed ? (
    <div className="case-done">
      <p className="case-outcome state-away">
        <IconSettled />
        {closedWords(detail!.outcome, t)}
      </p>
      <button
        type="button"
        className="btn btn-secondary case-dismiss"
        onClick={onClose}
      >
        {t("volunteer.done")}
      </button>
    </div>
  ) : mode === "idle" ? (
    <div className="case-actions" aria-label={t("staff.case.what_to_do")} role="group">
      <form className="case-send" onSubmit={sendVisit} noValidate>
        <label htmlFor={`${titleId}-volunteer`} className="case-label">
          {t("staff.case.send_visit")}
        </label>
        <div className="case-send-row">
          <select
            id={`${titleId}-volunteer`}
            disabled={!volunteers?.length}
            value={volunteerId}
            onChange={(e) => setVolunteerId(e.target.value)}
          >
            <option value="">{t(volunteers?.length === 0 ? "staff.case.no_volunteers" : "staff.case.choose_volunteer")}</option>
            {volunteers?.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className={sendIsPrimary ? "btn btn-primary" : "btn btn-secondary"}
            disabled={busy || !volunteers?.length}
          >
            {t("staff.case.send")}
          </button>
        </div>
        {rosterError != null && (
          <LoadFailed what={t("staff.what.volunteers")} error={rosterError} onRetry={loadRoster} />
        )}
        {onItsWay && (
          <p className="hint">
            {t("staff.case.on_its_way")}
          </p>
        )}
        {error?.at === "send" && (
          <p className="alert" role="alert">
            {error.text}
          </p>
        )}
      </form>
      <div className="case-buttons">
        {/* It records today's check-in, which closes today's case. It cannot close a case from an earlier day,
            so it is not offered there: "Close with outcome" is that case's way out */}
        {!earlierDay && (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={recordCheckin}
          >
            {t("staff.case.record_checkin")}
          </button>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy}
          onClick={() => {
            setError(null);
            setMode("closing");
          }}
        >
          {t("staff.case.close_with_outcome")}
        </button>
      </div>
    </div>
  ) : (
    <form
      ref={closingRef}
      className="case-closing"
      onSubmit={closeCase}
      noValidate
    >
      <fieldset className="answer-group" aria-invalid={error?.at === "close"}>
        <legend className="case-label">{t("volunteer.what_happened")}</legend>
        <div className="answers">
          {STAFF_OUTCOMES.map(([value, labelKey]) => (
            <label key={value} className="answer">
              <input
                type="radio"
                name={`${titleId}-outcome`}
                value={value}
                checked={outcome === value}
                onChange={() => setOutcome(value)}
              />
              {t(labelKey)}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="field">
        <label htmlFor={`${titleId}-note`} className="case-label">
          {t("volunteer.note_optional")}
        </label>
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
          {t(busy ? "staff.case.closing" : "staff.case.close_case")}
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
          {t("common.cancel")}
        </button>
      </div>
    </form>
  );

  return (
    <aside
      ref={panelRef}
      className={sheet ? "case-panel case-sheet" : "case-panel"}
      aria-labelledby={titleId}
      role={sheet ? "dialog" : "region"}
      aria-modal={sheet ? true : undefined}
    >
      <div className="case-head">
        <div className="case-title">
          <h2
            id={titleId}
            ref={headingRef}
            tabIndex={-1}
            aria-label={t("staff.case.aria_title", { name: seniorName })}
          >
            {seniorName}
          </h2>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-small case-close"
          onClick={onClose}
        >
          <IconClose />
          {t("staff.case.close_panel")}
        </button>
      </div>

      {detail === null ? (
        <div className="case-body">
          {caseWarning || <p className="loading" role="status">{t("staff.case.loading")}</p>}
        </div>
      ) : (
        <>
          <div
            className={mode === "closing" ? "case-body case-body-status" : "case-body"}
            ref={bodyRef}
            onScroll={markMore}
            data-more={more}
          >
            <div className="case-status">
              {closed ? (
                <Badge
                  look={{
                    key: "staff.case.closed",
                    tint: "state-away",
                    icon: IconSettled,
                  }}
                />
              ) : detail.centre_alerted_at ? (
                <Badge
                  look={{
                    key: "staff.state.centre_alerted",
                    tint: "state-centre",
                    icon: IconAlert,
                  }}
                />
              ) : (
                <Badge
                  look={{
                    key: "family.state.family_asked",
                    tint: "state-family",
                    icon: IconPhone,
                  }}
                />
              )}
              {earlierDay && (
                <span className="case-day">{t("staff.case.from_day", { day: earlierDay })}</span>
              )}
            </div>

            {caseWarning}
            {mode === "idle" && recordError != null && (
              <LoadFailed what={t("staff.what.record")} error={recordError} onRetry={loadRecord} />
            )}
            {senior && mode === "idle" && (
              <section className="case-section" aria-label={t("staff.case.who")}>
                <dl className="case-facts">
                  <div>
                    <dt>{t("staff.case.phone")}</dt>
                    <dd>
                      <a href={`tel:${senior.phone}`}>
                        {formatPhone(senior.phone)}
                      </a>
                    </dd>
                  </div>
                  <div>
                    <dt>{t("staff.case.address")}</dt>
                    <dd>{senior.address}</dd>
                  </div>
                  <div>
                    <dt>{tn("staff.case.contacts", senior.contacts.length)}</dt>
                    <dd>
                      {senior.contacts.length === 0 ? (
                        <span className="muted">{t("staff.case.no_contact")}</span>
                      ) : (
                        <ul className="case-contacts">
                          {senior.contacts.map((c) => (
                            <li key={c.family_id}>
                              <span>{c.family_name}</span>
                              <span className="muted">
                                {t(c.priority === 1 ? "staff.case.first_contact" : "staff.case.second_contact")}
                              </span>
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
                      <p className="case-label">{t("staff.case.care_note")}</p>
                      <p>{senior.care_note}</p>
                    </div>
                  </div>
                )}
              </section>
            )}

            {mode === "idle" && (
              <section
                className="case-section"
                aria-labelledby={`${titleId}-steps`}
              >
                <h3 id={`${titleId}-steps`} className="case-label">
                  {t("staff.case.history")}
                </h3>
                <ol
                  className={
                    steps.some((st) => sgtDate(st.at) !== detail.day)
                      ? "case-steps case-steps-dated"
                      : "case-steps"
                  }
                  aria-labelledby={`${titleId}-steps`}
                >
                  {steps.map((st, i) => (
                    <li key={i}>
                      <time dateTime={st.at}>{timeOn(st.at, detail.day, lang)}</time>
                      <span className="case-step-text">
                        {st.text}
                        {st.note && (
                          <span className="case-step-note">{st.note}</span>
                        )}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>

          <div className="case-foot">
            {error?.at === "case" && (
              <p className="alert" role="alert">
                {error.text}
              </p>
            )}
            {actions}
          </div>
        </>
      )}
    </aside>
  );
}
