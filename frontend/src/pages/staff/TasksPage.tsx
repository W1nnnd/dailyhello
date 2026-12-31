// Staff tasks: what volunteers have to do, as one dense table. "To do" is every open or assigned task of any day;
// "Today" is every task whose window touches today. An open task is assigned in its own row.
import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { apiFetch, postJson } from "../../api/client";
import type { AssignIn, StaffTaskOut, StaffUserOut } from "../../api/types";
import EmptyState from "../../components/EmptyState";
import { errorText } from "../../components/ErrorMessage";
import { IconAlert, IconClock } from "../../components/icons";
import { Door } from "../../components/pictures";
import { TASK_KIND } from "../../components/taskKinds";
import { Key, Lang, Translate, useI18n } from "../../i18n";
import { useRefreshOnFocus } from "../../utils/useRefreshOnFocus";
import { todayOn } from "../awayDates";
import { useCentreClock } from "../senior/shared";
import { Badge, formatWindow, LoadFailed, Look, TASK_LOOK } from "./shared";
import StaffHead from "./StaffHead";

const DONE_WITH_CONCERN: Look = { key: "staff.tasks.concern", tint: "state-family", icon: IconAlert };

type Scope = "todo" | "today";

const TABS: [Scope, Key][] = [
  ["todo", "staff.tasks.tab_todo"],
  ["today", "staff.tasks.tab_today"],
];

const EMPTY: Record<Scope, [Key, Key]> = {
  todo: ["staff.tasks.empty_todo", "staff.tasks.empty_todo_text"],
  today: ["staff.tasks.empty_today", "staff.tasks.empty_today_text"],
};

/** "Adult diapers (pack) × 2": the count never ends up alone on the next line. */
function keepCounts(what: string): string {
  return what.replace(/ × (\d+)/g, "\u00a0×\u00a0$1");
}

/** The parts of the summary line are joined with a comma of the reader's language. */
const COMMA: Record<Lang, string> = { en: ", ", zh: "，" };

function summary(scope: Scope, tasks: StaffTaskOut[], t: Translate, lang: Lang, tn: (base: "staff.tasks.sum.today", count: number) => string): string {
  const late = tasks.filter((task) => task.overdue).length;
  if (scope === "todo") {
    const open = tasks.filter((task) => task.status === "open").length;
    const parts = [t("staff.tasks.sum.todo", { count: tasks.length }), t("staff.tasks.sum.to_assign", { count: open })];
    if (late > 0) parts.push(t("staff.tasks.sum.late", { count: late }));
    return parts.join(COMMA[lang]);
  }
  const done = tasks.filter((task) => task.status === "done").length;
  const failed = tasks.filter((task) => task.status === "failed").length;
  const parts = [tn("staff.tasks.sum.today", tasks.length), t("staff.tasks.sum.done", { count: done })];
  if (failed > 0) parts.push(t("staff.tasks.sum.not_done", { count: failed }));
  if (late > 0) parts.push(t("staff.tasks.sum.late", { count: late }));
  return parts.join(COMMA[lang]);
}

export default function TasksPage() {
  const { t, tn, lang } = useI18n();
  const [scope, setScope] = useState<Scope>("todo");
  const [tasks, setTasks] = useState<StaffTaskOut[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [volunteers, setVolunteers] = useState<StaffUserOut[]>([]);
  const clock = useCentreClock();
  const today = clock ? todayOn(clock) : null;

  const latest = useRef(0); // switching tabs or language quickly: only the newest request may land

  const pending = useRef<Scope | null>(null);
  const load = useCallback(async (which: Scope) => {
    const id = ++latest.current;
    pending.current = which;
    setLoadError(null);
    try {
      const list = await apiFetch<StaffTaskOut[]>(`/api/tasks?scope=${which}`);
      if (id === latest.current) setTasks(list);
    } catch (err) {
      if (id === latest.current) setLoadError(err);
    } finally {
      if (id === latest.current) pending.current = null;
    }
  }, []);

  // A new tab starts blank.
  useEffect(() => {
    setTasks(null);
  }, [scope]);

  // The server writes what each task is in the language asked for, so a switch asks for the rows again; they stay on
  // screen while it does, and a volunteer chosen in a row stays chosen.
  useEffect(() => {
    load(scope);
  }, [load, scope, lang]);
  useRefreshOnFocus(() => load(scope));

  useEffect(() => {
    apiFetch<StaffUserOut[]>("/api/users?role=volunteer")
      .then(setVolunteers)
      .catch(() => setVolunteers([]));
  }, []);

  function assigned(id: number, volunteer: StaffUserOut) {
    // A slow read may still say "open". Replace it with a fresh read of the current tab.
    if (pending.current) load(pending.current);
    setTasks(
      (list) =>
        list?.map((t) =>
          t.id === id ? { ...t, status: "assigned", volunteer_id: volunteer.id, volunteer_name: volunteer.name } : t,
        ) ?? null,
    );
  }

  let body: ReactNode;
  if (tasks === null) {
    body = loadError != null ? null : (
      <p className="loading" role="status">
        {t("staff.tasks.loading")}
      </p>
    );
  } else if (tasks.length === 0) {
    const [title, text] = EMPTY[scope];
    // No action fills it: tasks come from meal orders, goods requests and follow-up visits
    body = (
      <EmptyState picture={<Door className="empty-state-picture" />} title={t(title)}>
        {t(text)}
      </EmptyState>
    );
  } else {
    body = (
      <table className="table staff-table tasks" aria-label={t("shell.nav.tasks")}>
        <thead>
          <tr>
            <th scope="col" className="col-kind">
              {t("staff.tasks.col.task")}
            </th>
            <th scope="col" className="col-name">
              {t("staff.tasks.col.senior_time")}
            </th>
            <th scope="col" className="col-what">
              {t("staff.tasks.col.what")}
            </th>
            <th scope="col" className="col-when">
              {t("staff.tasks.col.when")}
            </th>
            <th scope="col" className="col-status">
              {t("staff.tasks.col.status")}
            </th>
            <th scope="col" className="col-volunteer">
              {t("staff.tasks.col.volunteer")}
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
      <StaffHead
        title={t("shell.nav.tasks")}
        line={tasks ? summary(scope, tasks, t, lang, tn) : undefined /* an empty list says its zeros: "0 to do, 0 to assign" */}
      />
      <div className="tab-row" role="tablist" aria-label={t("staff.tasks.tabs")}>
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
            {t(label)}
          </button>
        ))}
      </div>
      <div id="tasks-panel" role="tabpanel" aria-labelledby={`tab-${scope}`}>
        {loadError != null && <LoadFailed what={t("staff.what.tasks")} error={loadError} onRetry={() => load(scope)} />}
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
  const { t, lang } = useI18n();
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
    if (!volunteer) return setError(t("staff.tasks.choose_volunteer"));
    setError(null);
    setSaving(true);
    try {
      const body: AssignIn = { volunteer_id: volunteer.id };
      await postJson(`/api/tasks/${task.id}/assign`, body);
      setChanging(false);
      setChoice("");
      onAssigned(volunteer);
    } catch (err) {
      setError(errorText(err, t));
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
        {task.kind === "visit" && task.escalation_id !== null ? t("staff.tasks.follow_up") : keepCounts(task.what)}
        {/* The volunteer's reason sits with what was to be done, where there is room to read it */}
        {task.status === "failed" && task.note && <span className="task-reason">{task.note}</span>}
        {task.status === "done" && task.seen_well === false && (
          <span className="task-reason">
            {task.note ? t("staff.tasks.not_seen_note", { note: task.note }) : t("staff.tasks.not_seen")}
          </span>
        )}
      </td>
      <td className="col-when">
        <span className="when">{formatWindow(task.window_start, task.window_end, today, t, lang)}</span>
        {task.overdue && (
          <span className="stage stage-family">
            <IconClock />
            {t("staff.tasks.late")}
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
              aria-label={t("staff.tasks.volunteer_for", { name: task.senior_name })}
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
            >
              <option value="">{t("staff.contact.choose")}</option>
              {volunteers.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
            <button type="submit" className="btn btn-secondary btn-small" disabled={saving}>
              {t(saving ? "staff.tasks.assigning" : "staff.tasks.assign")}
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
                {t("common.cancel")}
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
                {t("staff.tasks.change")}
              </button>
            )}
          </span>
        )}
      </td>
    </tr>
  );
}
