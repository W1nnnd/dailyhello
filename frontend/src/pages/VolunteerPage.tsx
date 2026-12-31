// My tasks: the volunteer's assigned visits and deliveries, earliest first, read on a phone at the door.
// "What do I have to do next, where and by when?" Each card opens on its service (its tint and picture), the kind in
// words and the window at heading size; then who and where, what to bring, the care note set apart; one card at a
// time opens a step to record the result.
import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { ApiError, apiFetch, postJson } from "../api/client";
import type { TaskDoneIn, VolunteerTaskOut } from "../api/types";
import EmptyState from "../components/EmptyState";
import { IconCheck, IconInfo } from "../components/icons";
import Keep, { ItemName, Words } from "../components/Keep";
import { LoadFailed, MemberPage } from "../components/MemberPage";
import Notices from "../components/Notices";
import { BlockSunrise, Door, PageBand } from "../components/pictures";
import { TASK_KIND } from "../components/taskKinds";
import { Key, Translate, useI18n } from "../i18n";
import { formatSgtTime, sgtDate } from "../utils/time";
import { useRefreshOnFocus } from "../utils/useRefreshOnFocus";

function when(task: VolunteerTaskOut, t: Translate, shortDay: (day: string) => string): string {
  if (task.kind === "visit") {
    return task.window_end ? t("volunteer.when.visit_by", { time: formatSgtTime(task.window_end) }) : t("volunteer.when.today");
  }
  if (task.window_end && (!task.window_start || sgtDate(task.window_start) !== sgtDate(task.window_end))) {
    return t("volunteer.when.by_on", { time: formatSgtTime(task.window_end), day: shortDay(sgtDate(task.window_end)) });
  }
  if (task.window_start && task.window_end) {
    return t("volunteer.when.between", { start: formatSgtTime(task.window_start), end: formatSgtTime(task.window_end) });
  }
  return t("volunteer.when.today");
}

/** Earliest deadline first; a task with no window goes last. */
function byWindow(a: VolunteerTaskOut, b: VolunteerTaskOut): number {
  const end = (t: VolunteerTaskOut) => (t.window_end ? Date.parse(t.window_end) : Infinity);
  return end(a) - end(b) || a.id - b.id;
}

type Mode = "done" | "failed";
type Answering = { id: number; mode: Mode } | null;

export default function VolunteerPage() {
  const { lang, t } = useI18n();
  const [tasks, setTasks] = useState<VolunteerTaskOut[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [answering, setAnswering] = useState<Answering>(null);
  const [flash, setFlash] = useState<"saved" | "changed" | null>(null);
  const flashRef = useRef<HTMLParagraphElement>(null);
  const latest = useRef(0); // a switch of language asks again: only the newest answer may land

  const load = useCallback(async () => {
    const id = ++latest.current;
    setLoadFailed(false);
    try {
      const list = await apiFetch<VolunteerTaskOut[]>("/api/me/tasks");
      if (id === latest.current) setTasks(list.slice().sort(byWindow));
    } catch {
      if (id === latest.current) setLoadFailed(true);
    }
  }, []);

  // The server writes each task's meal and goods in the language asked for, so a switch asks for them again. The
  // cards stay while it does: an open step keeps what was typed in it.
  useEffect(() => {
    load();
  }, [load, lang]);
  useRefreshOnFocus(load);

  // A reassigned visit disappears along with its address. Do not leave the other cards locked.
  useEffect(() => {
    if (answering && tasks && !tasks.some((task) => task.id === answering.id)) {
      setAnswering(null);
      setFlash("changed");
    }
  }, [answering, tasks]);

  useEffect(() => {
    if (flash) flashRef.current?.focus(); // the card the focus was in has gone
  }, [flash]);

  function open(id: number, mode: Mode) {
    setFlash(null);
    setAnswering({ id, mode });
  }

  /** Called by a card after its post: saved, gone (404/409), or failed in place (the card keeps the error). */
  async function finished(id: number, result: "saved" | "changed") {
    setAnswering(null);
    setFlash(result);
    if (result === "saved") {
      latest.current++; // a read started before the save must not put the finished task back
      setTasks((list) => list?.filter((t) => t.id !== id) ?? null);
    } else await load();
  }

  let body: ReactNode;
  if (tasks === null) {
    body = loadFailed ? null : (
      <p className="loading" role="status">
        {t("volunteer.loading")}
      </p>
    );
  } else if (tasks.length === 0) {
    body = (
      <EmptyState picture={<Door className="empty-state-picture" />} title={t("volunteer.empty")}>
        {t("volunteer.empty_text")}
      </EmptyState>
    );
  } else {
    body = (
      <ul className="task-list" aria-labelledby="tasks-title">
        {tasks.map((t, i) => (
          <li key={t.id}>
            <TaskCard
              task={t}
              next={i === 0 && answering === null}
              mode={answering?.id === t.id ? answering.mode : null}
              locked={answering !== null && answering.id !== t.id}
              onOpen={(mode) => open(t.id, mode)}
              onCancel={() => setAnswering(null)}
              onFinished={(result) => finished(t.id, result)}
            />
          </li>
        ))}
      </ul>
    );
  }

  // The day sky and the day scene, whatever the hour: the page follows no clock (its windows come from the server as
  // they are), and a task card's own tint never meets a band of the same tint. With a task to do, on a phone the band
  // gives its scene up (action-first, in member.css), so the first card starts near the top.
  return (
    <MemberPage narrow>
      <PageBand
        tone="day"
        title={t("volunteer.title")}
        titleId="tasks-title"
        lead={<Words text={t("volunteer.sub")} />}
        picture={<BlockSunrise time="day" />}
        className={tasks !== null && tasks.length > 0 ? "action-first" : undefined}
      />
      {flash === "saved" && (
        <p ref={flashRef} tabIndex={-1} className="member-done state-ok" role="status">
          <IconCheck />
          <span className="by-words">
            <Words text={t("volunteer.saved")} />
          </span>
        </p>
      )}
      {flash === "changed" && (
        <p ref={flashRef} tabIndex={-1} className="alert by-words" role="alert">
          <Words text={t("volunteer.changed")} />
        </p>
      )}
      {loadFailed && <LoadFailed text={t("volunteer.load_failed")} onRetry={load} />}
      {body}
      <Notices />
    </MemberPage>
  );
}

function TaskCard({
  task,
  next,
  mode,
  locked,
  onOpen,
  onCancel,
  onFinished,
}: {
  task: VolunteerTaskOut;
  // The earliest task, the one to do next, while no card is answering: its Done is the screen's one primary button.
  // While a card answers, that step's Save is the only primary.
  next: boolean;
  mode: Mode | null;
  locked: boolean; // another card is answering: this one waits, so a half-typed answer is never thrown away
  onOpen: (mode: Mode) => void;
  onCancel: () => void;
  onFinished: (result: "saved" | "changed") => void;
}) {
  const { t, fmt } = useI18n();
  const kind = TASK_KIND[task.kind];
  const titleId = `task-${task.id}`;
  const bring = task.kind === "meal" ? (task.meal ? [task.meal] : []) : task.items;

  return (
    <article className={`card task-card task-${task.kind}`} aria-labelledby={titleId}>
      {/* What and by when, on the service's tint with its picture; then who and where */}
      <div className="task-head">
        <div className="task-head-words">
          <p className="task-kind">{t(kind.word)}</p>
          <p className="task-when">{when(task, t, (day) => fmt.dayParts(day).short)}</p>
        </div>
        <kind.picture className="task-picture" />
      </div>
      <div className="task-who">
        <h2 id={titleId} className="task-name">
          {task.senior_name}
        </h2>
        {task.address && <p className="task-address">{task.address}</p>}
      </div>

      {bring.length > 0 && (
        <div className="task-bring">
          <p className="task-label">{t(task.kind === "meal" ? "volunteer.collect_bring" : "volunteer.bring")}</p>
          {task.kind === "meal" ? (
            <p>
              <Keep text={bring[0]} />
            </p>
          ) : (
            <ul className="task-items">
              {bring.map((item) => (
                <li key={item}>
                  <ItemName text={item} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {task.care_note && (
        <div className="care-note" role="note">
          <IconInfo />
          <div>
            <p className="task-label">{t("volunteer.knock")}</p>
            <p className="care-note-text">
              <Words text={task.care_note} />
            </p>
          </div>
        </div>
      )}

      {mode === null ? (
        <div className="task-actions">
          <button
            type="button"
            className={next ? "btn btn-primary" : "btn btn-secondary"}
            disabled={locked}
            onClick={() => onOpen("done")}
          >
            {t("volunteer.done")}
          </button>
          <button type="button" className="btn btn-secondary" disabled={locked} onClick={() => onOpen("failed")}>
            {t("volunteer.failed")}
          </button>
        </div>
      ) : (
        <AnswerStep key={mode} task={task} mode={mode} onCancel={onCancel} onFinished={onFinished} />
      )}
    </article>
  );
}

// "No" covers both ways a visit can go wrong: not seen at all, or seen and not well. Either way the volunteer says
// what they found, and the server keeps the case open for staff (no check-in is recorded).
const SEEN: { value: string; label: Key }[] = [
  { value: "yes", label: "volunteer.seen_yes" },
  { value: "no", label: "volunteer.seen_no" },
];

function AnswerStep({
  task,
  mode,
  onCancel,
  onFinished,
}: {
  task: VolunteerTaskOut;
  mode: Mode;
  onCancel: () => void;
  onFinished: (result: "saved" | "changed") => void;
}) {
  const { t } = useI18n();
  const [seen, setSeen] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const stepRef = useRef<HTMLFormElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const id = `step-${task.id}`;
  const found = seen === "no"; // the note is "What you found", and required

  useEffect(() => {
    stepRef.current?.querySelector<HTMLElement>("input, textarea")?.focus();
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    const words = text.trim();
    if (mode === "done" && seen === null) return setError(t("volunteer.choose_one"));
    if (mode === "failed" && !words) return setError(t("volunteer.say_what"));
    setError(null);
    if (mode === "done" && found && !words) {
      setNoteError(t("volunteer.found_missing"));
      noteRef.current?.focus();
      return;
    }
    setNoteError(null);
    setSaving(true);
    try {
      if (mode === "done") {
        const body: TaskDoneIn = { seen_well: seen === "yes" };
        if (words) body.note = words;
        await postJson(`/api/tasks/${task.id}/done`, body);
      } else {
        await postJson(`/api/tasks/${task.id}/failed`, { reason: words });
      }
      onFinished("saved");
    } catch (err) {
      setSaving(false);
      if (err instanceof ApiError && (err.status === 404 || err.status === 409)) return onFinished("changed");
      if (err instanceof ApiError && err.error === "reason_required") return setError(t("volunteer.say_what"));
      if (err instanceof ApiError && err.error === "note_required") {
        setNoteError(t("volunteer.found_missing"));
        return noteRef.current?.focus();
      }
      setError(t("volunteer.save_failed"));
    }
  }

  return (
    <form ref={stepRef} className="task-step" onSubmit={save} noValidate>
      {mode === "done" ? (
        <>
          <fieldset className="answer-group">
            <legend className="task-question">{t("volunteer.question")}</legend>
            <div className="answers">
              {SEEN.map((o) => (
                <label key={o.value} className="answer">
                  <input
                    type="radio"
                    name={`${id}-seen`}
                    value={o.value}
                    checked={seen === o.value}
                    onChange={() => {
                      setSeen(o.value);
                      setNoteError(null);
                      setError(null);
                    }}
                  />
                  {t(o.label)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="field">
            <label htmlFor={`${id}-note`}>{t(found ? "volunteer.found" : "volunteer.note_optional")}</label>
            <textarea
              ref={noteRef}
              id={`${id}-note`}
              required={found}
              aria-invalid={noteError ? true : undefined}
              aria-describedby={noteError ? `${id}-note-error` : undefined}
              value={text}
              maxLength={1000}
              onChange={(e) => setText(e.target.value)}
            />
            {noteError && (
              <p id={`${id}-note-error`} className="field-error by-words">
                <Words text={noteError} />
              </p>
            )}
          </div>
        </>
      ) : (
        <div className="field">
          <label htmlFor={`${id}-reason`} className="task-question">
            {t("volunteer.what_happened")}
          </label>
          <textarea
            id={`${id}-reason`}
            required
            aria-invalid={error !== null}
            value={text}
            maxLength={1000}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
      )}
      {error && (
        <p className="alert by-words" role="alert">
          <Words text={error} />
        </p>
      )}
      <div className="task-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {t(saving ? "common.saving" : "common.save")}
        </button>
        <button type="button" className="btn btn-secondary" disabled={saving} onClick={onCancel}>
          {t("common.cancel")}
        </button>
      </div>
    </form>
  );
}
