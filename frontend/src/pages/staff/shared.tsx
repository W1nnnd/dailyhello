// Words, tints and small helpers the staff pages share: care states, outcomes, task states and time windows.
import { ReactNode } from "react";

import type { DayState, DietFlag, Outcome, StaffOutcome, TaskStatus } from "../../api/types";
import { errorText } from "../../components/ErrorMessage";
import {
  IconAlert,
  IconAway,
  IconCheck,
  IconClock,
  IconClose,
  IconInbox,
  IconPerson,
  IconPhone,
  IconSettled,
} from "../../components/icons";
import { currentLang, Key, Lang, translate, Translate, useI18n } from "../../i18n";
import { dayParts, formatSgtTime, sgtDate } from "../../utils/time";

/** `t` for a helper called without one: the language on screen now. */
const screenT: Translate = (key, params) => translate(currentLang(), key, params);

export interface Look {
  key?: Key; // the word, through the dictionary
  word?: string; // a word the page wrote itself (the pages not yet converted): shown as it is, until it has a `key`
  tint: string; // a care-state class from base.css
  icon: () => ReactNode;
}

/** Today's check-in, as the board shows it. A missed check-in reads the same whatever the stage. */
export const CHECKIN_LOOK: Record<DayState, Look> = {
  CHECKED_IN: { key: "family.state.checked_in", tint: "state-ok", icon: IconCheck },
  NOT_YET: { key: "staff.state.window_not_open", tint: "state-waiting", icon: IconClock },
  WAITING: { key: "family.state.not_yet", tint: "state-waiting", icon: IconClock },
  FAMILY_ALERTED: { key: "staff.state.no_checkin", tint: "state-family", icon: IconPhone },
  CENTRE_ALERTED: { key: "staff.state.no_checkin", tint: "state-centre", icon: IconAlert },
  CLOSED: { key: "staff.state.case_closed", tint: "state-away", icon: IconSettled },
  AWAY: { key: "family.state.away", tint: "state-away", icon: IconAway },
};

/** A status chip: tint, icon and word together, so colour is never the only signal. */
export function Badge({ look, children }: { look: Look; children?: ReactNode }) {
  const { t } = useI18n();
  return (
    <span className={`badge ${look.tint}`}>
      <look.icon />
      {children ?? (look.key ? t(look.key) : look.word)}
    </span>
  );
}

/** The five ways staff close a case, in the spec's words and order, as dictionary keys. */
export const STAFF_OUTCOMES: [StaffOutcome, Key][] = [
  ["ok_forgot", "staff.outcome.ok_forgot"],
  ["volunteer_seen_well", "staff.outcome.volunteer_seen_well"],
  ["unwell_referred", "staff.outcome.unwell_referred"],
  ["away_unannounced", "staff.outcome.away_unannounced"],
  ["unreachable_emergency", "staff.outcome.unreachable_emergency"],
];

const OUTCOME_KEY: Record<Outcome, Key> = {
  ...(Object.fromEntries(STAFF_OUTCOMES) as Record<StaffOutcome, Key>),
  family_confirmed_ok: "staff.outcome.family_confirmed_ok",
  late_checkin: "staff.outcome.late_checkin",
};

/** "a volunteer saw them and they are well": the outcome inside a sentence (Chinese has no capitals to lower). */
export function outcomeWords(outcome: Outcome, t: Translate = screenT): string {
  const words = t(OUTCOME_KEY[outcome]);
  return `${words.charAt(0).toLowerCase()}${words.slice(1)}`;
}

/** "Case closed: a volunteer saw them and they are well". */
export function closedWords(outcome: Outcome | null, t: Translate = screenT): string {
  return outcome ? t("staff.case.closed_with", { outcome: outcomeWords(outcome, t) }) : t("staff.state.case_closed");
}

export const TASK_LOOK: Record<TaskStatus, Look> = {
  open: { key: "staff.task.open", tint: "state-waiting", icon: IconClock },
  assigned: { key: "staff.task.assigned", tint: "state-waiting", icon: IconPerson },
  done: { key: "staff.task.done", tint: "state-ok", icon: IconCheck },
  failed: { key: "staff.task.failed", tint: "state-centre", icon: IconAlert },
  cancelled: { key: "staff.task.cancelled", tint: "state-away", icon: IconClose },
};

/** "+6580000002" → "+65 8000 0002". */
export function formatPhone(phone: string): string {
  const m = /^\+65(\d{4})(\d{4})$/.exec(phone);
  return m ? `+65 ${m[1]} ${m[2]}` : phone;
}

const NBSP = "\u00a0"; // a date and its time stay on one line

/** A time, with its date when it is not on `day` (a Singapore date). */
export function timeOn(iso: string, day: string | null, lang: Lang = "en"): string {
  const date = sgtDate(iso);
  return date === day ? formatSgtTime(iso) : `${dayParts(date, lang).short.replace(" ", NBSP)}${NBSP}${formatSgtTime(iso)}`;
}

/** "12:00 to 13:00" on `today`; "1 Dec 10:15 to 3 Dec 18:00" otherwise. */
export function formatWindow(
  start: string | null,
  end: string | null,
  today: string | null,
  t: Translate = screenT,
  lang: Lang = currentLang(),
): string {
  const span = (from: string, to: string) => t("common.time_span", { from, to });
  if (!start && !end) return t("staff.window.any_time");
  if (!start) return t("staff.window.by", { time: timeOn(end!, today, lang) });
  if (!end) return t("staff.window.from", { time: timeOn(start, today, lang) });
  if (sgtDate(start) === sgtDate(end)) {
    const day = sgtDate(start);
    return day === today
      ? span(formatSgtTime(start), formatSgtTime(end))
      : span(timeOn(start, null, lang), formatSgtTime(end));
  }
  return t("staff.window.across_days", { from: timeOn(start, null, lang), to: timeOn(end, null, lang) }); // breaks only after "to"
}

export function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/** The four diet notes, in the words staff and volunteers read, as dictionary keys. */
export const DIET_WORDS: [DietFlag, Key][] = [
  ["soft", "common.diet.flag_soft"],
  ["less_oil_salt", "common.diet.flag_less_oil_salt"],
  ["no_beef", "common.diet.flag_no_beef"],
  ["no_pork", "common.diet.flag_no_pork"],
];

export function dietWord(flag: DietFlag, t: Translate = screenT): string {
  const key = DIET_WORDS.find(([f]) => f === flag)?.[1];
  return key ? t(key) : flag;
}

/** "07:00:00" → "07:00". */
export function clockOf(time: string): string {
  return time.slice(0, 5);
}

/** A senior's daily check-in window: "07:00 to 10:00". */
export function checkinWindow(start: string, end: string, t: Translate = screenT): string {
  return t("common.time_span", { from: clockOf(start), to: clockOf(end) });
}

/** A failed load, said in words, with a way to try again. */
export function LoadFailed({ what, error, onRetry }: { what: string; error: unknown; onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="staff-stack">
      <p className="alert" role="alert">
        {t("staff.load_failed", { what, error: errorText(error, t) })}
      </p>
      <button type="button" className="btn btn-secondary staff-retry" onClick={onRetry}>
        {t("common.try_again")}
      </button>
    </div>
  );
}

/** An empty list keeps a frame: an icon, one line saying what is empty, one saying what will appear. */
export function EmptyState({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="staff-empty">
      <span className="staff-empty-icon">
        <IconInbox />
      </span>
      <p className="staff-empty-title">{title}</p>
      {text && <p className="staff-empty-text">{text}</p>}
      {children}
    </div>
  );
}
