// Staff tasks: what volunteers have to do, as one dense table. "To do" is every open or assigned task of any day;
// "Today" is every task whose window touches today. An open task is assigned in its own row.
import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { apiFetch, postJson } from "../../api/client";
import type { AssignIn, DemoClockOut, StaffTaskOut, StaffUserOut } from "../../api/types";
import { errorText } from "../../components/ErrorMessage";
import { IconAlert, IconClock, IconInbox } from "../../components/icons";
import { TASK_KIND } from "../../components/taskKinds";
import { useI18n } from "../../i18n";
import { sgtDate } from "../../utils/time";
import { Badge, formatWindow, Look, plural, TASK_LOOK } from "./shared";

const DONE_WITH_CONCERN: Look = { word: "Concern raised", tint: "state-family", icon: IconAlert };

type Scope = "todo" | "today";

const TABS: [Scope, string][] = [
  ["todo", "To do"],
  ["today", "Today"],
];

const EMPTY: Record<Scope, [string, string]> = {
  todo: ["Nothing to do right now", "New meal orders, item deliveries and visits will appear here"],
  today: ["No tasks today", "Tasks whose delivery window falls on today will appear here"],
};

/** "Adult diapers (pack) × 2": the count never ends up alone on the next line. */
function keepCounts(what: string): string {
  return what.replace(/ × (\d+)/g, "\u00a0×\u00a0$1");
}

function summary(scope: Scope, tasks: StaffTaskOut[]): string {
  const late = tasks.filter((t) => t.overdue).length;
  if (scope === "todo") {
    const open = tasks.filter((t) => t.status === "open").length;
    const parts = [`${tasks.length} to do`, `${open} to assign`];
    if (late > 0) parts.push(`${late} late`);
    return parts.join(", ");
  }
  const done = tasks.filter((t) => t.status === "done").length;
  const failed = tasks.filter((t) => t.status === "failed").length;
  const parts = [`${tasks.length} ${plural(tasks.length, "task", "tasks")} today`, `${done} done`];
  if (failed > 0) parts.push(`${failed} not done`);
  if (late > 0) parts.push(`${late} late`);
  return parts.join(", ");
}

export default function TasksPage() {
  const [scope, setScope] = useState<Scope>("todo");
  const [tasks, setTasks] = useState<StaffTaskOut[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [volunteers, setVolunteers] = useState<StaffUserOut[]>([]);
  const [today, setToday] = useState<string | null>(null);

  const latest = useRef(0); // switching tabs quickly: only the newest request may land

  const load = useCallback(async (which: Scope) => {
    const id = ++latest.current;
    setLoadError(null);
    try {
      const list = await apiFetch<StaffTaskOut[]>(`/api/tasks?scope=${which}`);
      if (id === latest.current) setTasks(list);
    } catch (err) {
      if (id === latest.current) setLoadError(err);
    }
  }, []);

  useEffect(() => {
    setTasks(null);
    load(scope);
  }, [load, scope]);

  useEffect(() => {
    apiFetch<StaffUserOut[]>("/api/users?role=volunteer")
      .then(setVolunteers)
      .catch(() => setVolunteers([]));
    apiFetch<DemoClockOut>("/api/demo-clock")
      .then((c) => setToday(sgtDate(c.now)))
      .catch(() => setToday(null));
  }, []);

  function assigned(id: number, volunteer: StaffUserOut) {
    setTasks(
      (list) =>
        list?.map((t) =>
          t.id === id ? { ...t, status: "assigned", volunteer_id: volunteer.id, volunteer_name: volunteer.name } : t,
        ) ?? null,
    );
  }

  let body: ReactNode;
  if (loadError != null) {
    body = (
      <div className="staff-stack">
        <p className="alert" role="alert">
          We cannot load the tasks. {errorText(loadError)}
        </p>
        <button type="button" className="btn btn-secondary staff-retry" onClick={() => load(scope)}>
          Try again
        </button>
      </div>
    );
  } else if (tasks === null) {
    body = (
      <p className="loading" role="status">
        Loading tasks…
      </p>
    );
  } else if (tasks.length === 0) {
    const [title, text] = EMPTY[scope];
    body = (
      <div className="staff-empty">
        <span className="staff-empty-icon">
          <IconInbox />
        </span>
        <p className="staff-empty-title">{title}</p>
        <p className="staff-empty-text">{text}</p>
      </div>
    );
  } else {
    body = (
      <table className="table staff-table tasks" aria-label="Tasks">
        <thead>
          <tr>
            <th scope="col" className="col-kind">
              Task
            </th>
            <th scope="col" className="col-name">
              Senior and time
            </th>
            <th scope="col" className="col-what">
              What
            </th>
            <th scope="col" className="col-when">
              When
            </th>
            <th scope="col" className="col-status">
              Status
            </th>
            <th scope="col" className="col-volunteer">
              Volunteer
            </th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((t) => (
            <TaskRow key={t.id} task={t} today={today} volunteers={volunteers} onAssigned={(v) => assigned(t.id, v)} />
          ))}
        </tbody>
      </table>
    );
  }

  return (
    <div className="staff-page">
      <header className="staff-head">
        <h1>Tasks</h1>
        {tasks && tasks.length > 0 && <p className="staff-stamp">{summary(scope, tasks)}</p>}
      </header>
      <div className="tab-row" role="tablist" aria-label="Which tasks">
        {TABS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            id={`tab-${value}`}
            aria-selected={scope === value}
            aria-controls="tasks-panel"
            className="tab"
            onClick={() => setScope(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id="tasks-panel" role="tabpanel" aria-labelledby={`tab-${scope}`}>
        {body}
      </div>
    </div>
  );
}

function TaskRow({
  task,
  today,
  volunteers,
  onAssigned,
}: {
  task: StaffTaskOut;
  today: string | null;
  volunteers: StaffUserOut[];
  onAssigned: (v: StaffUserOut) => void;
}) {
  const { t } = useI18n();
  const kind = TASK_KIND[task.kind];
  // Finished with "No. I did not see them, or they were not well": done, but not the green all-clear.
  const look = task.status === "done" && task.seen_well === false ? DONE_WITH_CONCERN : TASK_LOOK[task.status];
  const [changing, setChanging] = useState(false);
  const [choice, setChoice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const selectId = `task-${task.id}-volunteer`;

  async function assign(e: FormEvent) {
    e.preventDefault();
    const volunteer = volunteers.find((v) => String(v.id) === choice);
    if (!volunteer) return setError("Choose a volunteer");
    setError(null);
    setSaving(true);
    try {
      const body: AssignIn = { volunteer_id: volunteer.id };
      await postJson(`/api/tasks/${task.id}/assign`, body);
      setChanging(false);
      setChoice("");
      onAssigned(volunteer);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  const canAssign = task.status === "open" || (task.status === "assigned" && changing);

  return (
    <tr className={task.overdue ? "row-late" : undefined}>
      <td className="col-kind">
        <span className="kind">
          <kind.icon />
          {t(kind.word)}
        </span>
      </td>
      <th scope="row" className="col-name">
        {task.senior_name || <span className="dash">—</span>}
      </th>
      <td className="col-what">
        {task.kind === "visit" && task.escalation_id !== null ? "Follow-up on a missed check-in" : keepCounts(task.what)}
        {/* The volunteer's reason sits with what was to be done, where there is room to read it */}
        {task.status === "failed" && task.note && <span className="task-reason">{task.note}</span>}
        {task.status === "done" && task.seen_well === false && (
          <span className="task-reason">
            Did not see them, or they were not well{task.note ? `: ${task.note}` : ""}
          </span>
        )}
      </td>
      <td className="col-when">
        <span className="when">{formatWindow(task.window_start, task.window_end, today)}</span>
        {task.overdue && (
          <span className="stage stage-family">
            <IconClock />
            Late
          </span>
        )}
      </td>
      <td className="col-status">
        <Badge look={look} />
      </td>
      <td className="col-volunteer">
        {canAssign ? (
          <form className="assign" onSubmit={assign} noValidate>
            <select
              id={selectId}
              aria-label={`Volunteer for ${task.senior_name}`}
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
            >
              <option value="">Choose</option>
              {volunteers.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
            <button type="submit" className="btn btn-secondary btn-small" disabled={saving}>
              {saving ? "Assigning…" : "Assign"}
            </button>
            {changing && (
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => {
                  setChanging(false);
                  setError(null);
                }}
              >
                Cancel
              </button>
            )}
            {error && (
              <p className="assign-error" role="alert">
                {error}
              </p>
            )}
          </form>
        ) : (
          <span className="volunteer">
            <span>{task.volunteer_name ?? <span className="dash">—</span>}</span>
            {task.status === "assigned" && (
              <button type="button" className="btn btn-ghost btn-small quiet" onClick={() => setChanging(true)}>
                Change
              </button>
            )}
          </span>
        )}
      </td>
    </tr>
  );
}
