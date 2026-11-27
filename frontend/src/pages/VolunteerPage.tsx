// My tasks: the volunteer's assigned visits and deliveries, earliest first, read on a phone at the door.
// Each card says what, who, where, when and what to bring, with the care note set apart; one card at a time
// opens a step to record the result.
import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { ApiError, apiFetch, postJson } from "../api/client";
import type { TaskDoneIn, VolunteerTaskOut } from "../api/types";
import { IconCheck, IconInbox, IconInfo } from "../components/icons";
import { EmptyState, LoadFailed, MemberPage } from "../components/MemberPage";
import Notices from "../components/Notices";
import { TASK_KIND } from "../components/taskKinds";
import { dayParts, formatSgtTime, sgtDate } from "../utils/time";

function when(task: VolunteerTaskOut): string {
  if (task.kind === "visit") return task.window_end ? `by ${formatSgtTime(task.window_end)} today` : "today";
  if (task.window_end && (!task.window_start || sgtDate(task.window_start) !== sgtDate(task.window_end))) {
    return `by ${formatSgtTime(task.window_end)} on ${dayParts(sgtDate(task.window_end)).short}`;
  }
  if (task.window_start && task.window_end) {
    return `between ${formatSgtTime(task.window_start)} and ${formatSgtTime(task.window_end)}`;
  }
  return "today";
}

/** Earliest deadline first; a task with no window goes last. */
function byWindow(a: VolunteerTaskOut, b: VolunteerTaskOut): number {
  const end = (t: VolunteerTaskOut) => (t.window_end ? Date.parse(t.window_end) : Infinity);
  return end(a) - end(b) || a.id - b.id;
}

type Mode = "done" | "failed";
type Answering = { id: number; mode: Mode } | null;

export default function VolunteerPage() {
  const [tasks, setTasks] = useState<VolunteerTaskOut[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [answering, setAnswering] = useState<Answering>(null);
  const [flash, setFlash] = useState<"saved" | "changed" | null>(null);
  const flashRef = useRef<HTMLParagraphElement>(null);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      setTasks((await apiFetch<VolunteerTaskOut[]>("/api/me/tasks")).slice().sort(byWindow));
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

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
    if (result === "saved") setTasks((list) => list?.filter((t) => t.id !== id) ?? null);
    else await load();
  }

  let body: ReactNode;
  if (loadFailed && tasks === null) {
    body = <LoadFailed text="We cannot load your tasks right now. Please try again in a minute" onRetry={load} />;
  } else if (tasks === null) {
    body = (
      <p className="loading" role="status">
        Loading your tasks…
      </p>
    );
  } else if (tasks.length === 0) {
    body = (
      <EmptyState icon={<IconInbox />} title="No tasks right now">
        The centre will send you one when needed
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

  return (
    <MemberPage narrow>
      <header className="member-head">
        <h1 id="tasks-title">My tasks</h1>
        <p className="sub">Your visits and deliveries, the earliest first</p>
      </header>
      {flash === "saved" && (
        <p ref={flashRef} tabIndex={-1} className="member-done state-ok" role="status">
          <IconCheck />
          Saved. Thank you
        </p>
      )}
      {flash === "changed" && (
        <p ref={flashRef} tabIndex={-1} className="alert" role="alert">
          This task has changed
        </p>
      )}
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
  const kind = TASK_KIND[task.kind];
  const titleId = `task-${task.id}`;
  const bring = task.kind === "meal" ? (task.meal ? [task.meal] : []) : task.items;

  return (
    <article className="card task-card" aria-labelledby={titleId}>
      <div className="task-top">
        <span className="task-kind">
          <kind.icon />
          {kind.word}
        </span>
        <span className="task-when">{when(task)}</span>
      </div>
      <div className="task-who">
        <h2 id={titleId} className="task-name">
          {task.senior_name}
        </h2>
        {task.address && <p className="task-address">{task.address}</p>}
      </div>

      {bring.length > 0 && (
        <div className="task-bring">
          <p className="task-label">{task.kind === "meal" ? "Collect and bring" : "Bring"}</p>
          {task.kind === "meal" ? (
            <p>{bring[0]}</p>
          ) : (
            <ul className="task-items">
              {bring.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {task.care_note && (
        <div className="care-note" role="note">
          <IconInfo />
          <div>
            <p className="task-label">Before you knock</p>
            <p>{task.care_note}</p>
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
            Done
          </button>
          <button type="button" className="btn btn-secondary" disabled={locked} onClick={() => onOpen("failed")}>
            Couldn't finish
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
const SEEN = [
  { value: "yes", label: "Yes, I saw them and they were well" },
  { value: "no", label: "No. I did not see them, or they were not well" },
];
const FOUND_MISSING = "Say what you found";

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
    if (mode === "done" && seen === null) return setError("Please choose one");
    if (mode === "failed" && !words) return setError("Please say what happened");
    setError(null);
    if (mode === "done" && found && !words) {
      setNoteError(FOUND_MISSING);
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
      if (err instanceof ApiError && err.error === "reason_required") return setError("Please say what happened");
      if (err instanceof ApiError && err.error === "note_required") {
        setNoteError(FOUND_MISSING);
        return noteRef.current?.focus();
      }
      setError("We could not save this. Please try again");
    }
  }

  return (
    <form ref={stepRef} className="task-step" onSubmit={save} noValidate>
      {mode === "done" ? (
        <>
          <fieldset className="answer-group">
            <legend className="task-question">Did you see them, and were they well?</legend>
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
                  {o.label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="field">
            <label htmlFor={`${id}-note`}>{found ? "What you found" : "Note (optional)"}</label>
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
              <p id={`${id}-note-error`} className="field-error">
                {noteError}
              </p>
            )}
          </div>
        </>
      ) : (
        <div className="field">
          <label htmlFor={`${id}-reason`} className="task-question">
            What happened?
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
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      <div className="task-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" className="btn btn-secondary" disabled={saving} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
