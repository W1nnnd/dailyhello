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
import { dayParts, formatSgtTime, sgtDate } from "../../utils/time";

export interface Look {
  word: string;
  tint: string; // a care-state class from base.css
  icon: () => ReactNode;
}

/** Today's check-in, as the board shows it. A missed check-in reads the same whatever the stage. */
export const CHECKIN_LOOK: Record<DayState, Look> = {
  CHECKED_IN: { word: "Checked in", tint: "state-ok", icon: IconCheck },
  NOT_YET: { word: "Window not open", tint: "state-waiting", icon: IconClock },
  WAITING: { word: "Not yet", tint: "state-waiting", icon: IconClock },
  FAMILY_ALERTED: { word: "No check-in", tint: "state-family", icon: IconPhone },
  CENTRE_ALERTED: { word: "No check-in", tint: "state-centre", icon: IconAlert },
  CLOSED: { word: "Case closed", tint: "state-away", icon: IconSettled },
  AWAY: { word: "Away", tint: "state-away", icon: IconAway },
};

/** A status chip: tint, icon and word together, so colour is never the only signal. */
export function Badge({ look, children }: { look: Look; children?: ReactNode }) {
  return (
    <span className={`badge ${look.tint}`}>
      <look.icon />
      {children ?? look.word}
    </span>
  );
}

/** The five ways staff close a case, in the spec's words and order. */
export const STAFF_OUTCOMES: [StaffOutcome, string][] = [
  ["ok_forgot", "Fine, they forgot to check in"],
  ["volunteer_seen_well", "A volunteer saw them and they are well"],
  ["unwell_referred", "Unwell, referred for help"],
  ["away_unannounced", "Away and did not tell us"],
  ["unreachable_emergency", "Could not reach them. Emergency steps taken"],
];

const OUTCOME_WORDS: Record<Outcome, string> = {
  ...(Object.fromEntries(STAFF_OUTCOMES) as Record<StaffOutcome, string>),
  family_confirmed_ok: "Family reached them and they are safe",
  late_checkin: "They checked in late",
};

/** "a volunteer saw them and they are well": the outcome inside a sentence. */
export function outcomeWords(outcome: Outcome): string {
  const words = OUTCOME_WORDS[outcome];
  return `${words.charAt(0).toLowerCase()}${words.slice(1)}`;
}

/** "Case closed: a volunteer saw them and they are well". */
export function closedWords(outcome: Outcome | null): string {
  return outcome ? `Case closed: ${outcomeWords(outcome)}` : "Case closed";
}

export const TASK_LOOK: Record<TaskStatus, Look> = {
  open: { word: "Open", tint: "state-waiting", icon: IconClock },
  assigned: { word: "Assigned", tint: "state-waiting", icon: IconPerson },
  done: { word: "Done", tint: "state-ok", icon: IconCheck },
  failed: { word: "Not done", tint: "state-centre", icon: IconAlert },
  cancelled: { word: "Cancelled", tint: "state-away", icon: IconClose },
};

/** "+6580000002" → "+65 8000 0002". */
export function formatPhone(phone: string): string {
  const m = /^\+65(\d{4})(\d{4})$/.exec(phone);
  return m ? `+65 ${m[1]} ${m[2]}` : phone;
}

const NBSP = "\u00a0"; // a date and its time stay on one line

/** A time, with its date when it is not on `day` (a Singapore date). */
export function timeOn(iso: string, day: string | null): string {
  const date = sgtDate(iso);
  return date === day ? formatSgtTime(iso) : `${dayParts(date).short.replace(" ", NBSP)}${NBSP}${formatSgtTime(iso)}`;
}

/** "12:00 to 13:00" on `today`; "1 Dec 10:15 to 3 Dec 18:00" otherwise. */
export function formatWindow(start: string | null, end: string | null, today: string | null): string {
  if (!start && !end) return "Any time";
  if (!start) return `By ${timeOn(end!, today)}`;
  if (!end) return `From ${timeOn(start, today)}`;
  if (sgtDate(start) === sgtDate(end)) {
    const day = sgtDate(start);
    const times = `${formatSgtTime(start)} to ${formatSgtTime(end)}`;
    return day === today ? times : `${timeOn(start, null)} to ${formatSgtTime(end)}`;
  }
  return `${timeOn(start, null)}${NBSP}to ${timeOn(end, null)}`; // breaks only after "to"
}

export function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/** The four diet notes, in the words staff and volunteers read. */
export const DIET_WORDS: [DietFlag, string][] = [
  ["soft", "Soft food"],
  ["less_oil_salt", "Less oil and salt"],
  ["no_beef", "No beef"],
  ["no_pork", "No pork"],
];

export function dietWord(flag: DietFlag): string {
  return DIET_WORDS.find(([f]) => f === flag)?.[1] ?? flag;
}

/** "07:00:00" → "07:00". */
export function clockOf(time: string): string {
  return time.slice(0, 5);
}

/** A senior's daily check-in window: "07:00 to 10:00". */
export function checkinWindow(start: string, end: string): string {
  return `${clockOf(start)} to ${clockOf(end)}`;
}

/** A failed load, said in words, with a way to try again. */
export function LoadFailed({ what, error, onRetry }: { what: string; error: unknown; onRetry: () => void }) {
  return (
    <div className="staff-stack">
      <p className="alert" role="alert">
        We cannot load {what}. {errorText(error)}
      </p>
      <button type="button" className="btn btn-secondary staff-retry" onClick={onRetry}>
        Try again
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
