// The activity log: who did what, newest first, including who opened a senior's record. Entries cannot be changed or
// deleted (the database refuses it). Each action code is said as a sentence; an unknown code shows the code itself,
// so nothing is hidden. 50 at a time, then "Show more" asks for the next 50, up to the server's 200.
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { apiFetch } from "../../api/client";
import type { AuditOut, Outcome } from "../../api/types";
import { awayDays, dayParts, formatSgt, formatSgtTime, sgtDate } from "../../utils/time";
import { EmptyState, LoadFailed, outcomeWords } from "./shared";

const PAGE = 50;
const MOST = 200; // the server's largest page

const FIELD_WORDS: Record<string, string> = {
  checkin_start: "check-in time",
  checkin_end: "check-in time",
  diet_flags: "diet notes",
  address: "address",
  x: "address",
  y: "address",
  staff_notes: "staff notes",
  care_note: "visit note",
};

/** "a, b and c". */
function listWords(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function changedWhat(detail: Record<string, unknown>): string {
  const fields = Array.isArray(detail.fields) ? (detail.fields as string[]) : [];
  const words = [...new Set(fields.map((f) => FIELD_WORDS[f] ?? f))];
  return words.length ? listWords(words) : "details";
}

/** An away entry's days, with the year where it is not the year the entry was made. */
function awayFor(e: AuditOut): string {
  const { start_day: start, end_day: end } = e.detail;
  return typeof start === "string" && typeof end === "string" ? awayDays(start, end, sgtDate(e.at)) : "";
}

/** " on 30 Nov" when the entry is about an earlier day than the one it was written on: a missed check-in the
 *  scheduled check reached a day or more late. Empty for an entry about its own day. */
function onEarlierDay(e: AuditOut): string {
  const day = e.detail.day;
  return typeof day === "string" && day !== sgtDate(e.at) ? ` on ${dayParts(day).short}` : "";
}

const KIND_WORDS: Record<string, string> = { visit: "a home visit", meal: "a meal delivery", goods: "a goods delivery" };

/** One entry as a sentence. The subject (a name, or goods and their count) is written in where it reads naturally. */
export function auditSentence(e: AuditOut): string {
  const who = e.subject ?? "someone";
  const d = e.detail;
  const text = (key: string) => (typeof d[key] === "string" ? (d[key] as string) : null);
  switch (e.action) {
    case "senior.viewed":
      return `Opened ${who}'s record`;
    case "senior.created":
      return `Enrolled ${who}`;
    case "senior.updated":
      return `Changed ${who}'s ${changedWhat(d)}`;
    case "absence.added": {
      const reason = text("reason");
      return `Marked ${who} as away, ${awayFor(e)}${reason ? `: ${reason}` : ""}`;
    }
    case "absence.ended":
      return `Ended ${who}'s away period`;
    case "absence.removed":
      return `Removed ${who}'s away dates, ${awayFor(e)}`;
    case "senior.pin_reset":
      return `Reset ${who}'s PIN`;
    case "senior.contact_added":
      return `Added a ${d.priority === 2 ? "second" : "first"} family contact for ${who}`;
    case "user.created":
      return `Added ${who} as a ${d.role === "volunteer" ? "volunteer" : "family member"}`;
    case "user.registered":
      return "Signed up as a donor";
    case "checkin.recorded":
      if (d.source === "self") return `${who} checked in`;
      if (d.source === "volunteer") return `Saw ${who} on a visit, which counts as a check-in`;
      return `Recorded a check-in for ${who}`;
    case "escalation.opened":
      return `Opened a case: ${who} had not checked in${onEarlierDay(e)}`;
    case "escalation.family_notified":
      return `Texted ${who}'s family`;
    case "escalation.family_reply":
      return d.reply === "reached_ok"
        ? `Replied: reached ${who} and they are safe`
        : `Replied: could not reach ${who}`;
    case "escalation.centre_alerted":
      return onEarlierDay(e)
        ? `Alerted the centre: ${who} did not check in${onEarlierDay(e)}`
        : `Alerted the centre: no word from ${who}`;
    case "escalation.closed":
      return text("outcome") ? `Closed a case: ${outcomeWords(text("outcome") as Outcome)}` : "Closed a case";
    case "task.created":
      return `Created ${KIND_WORDS[text("kind") ?? ""] ?? "a task"} for ${who}`;
    case "task.assigned":
      return `Assigned a volunteer to a task for ${who}`;
    case "task.done":
      return `Finished a task for ${who}`;
    case "task.failed":
      return text("reason") ? `Could not finish a task for ${who}: ${text("reason")}` : `Could not finish a task for ${who}`;
    case "follow_up.created":
      return text("reason") === "volunteer_concern"
        ? `A volunteer could not see ${who}, or found them unwell`
        : `${who} said they do not feel well`;
    case "follow_up.done":
      return `Called ${who} back`;
    case "meal.ordered":
      return "Ordered a meal";
    case "meal.cancelled":
      return `Cancelled a ${d.meal === "dinner" ? "dinner" : "lunch"} order`;
    case "pledge.created":
      return "Pledged a donation";
    case "pledge.voided":
      return "A pledge was not dropped off within 14 days and is now void";
    case "pledge.received":
      return typeof d.qty === "number" ? `Received a donation, ${d.qty} counted in` : "Received a donation";
    case "item_request.created":
      return "Asked for goods";
    case "item_request.allocated":
      return "Set goods aside for a request";
    case "item_request.collected":
      return "Handed over goods at the centre";
    case "lot.written_off":
      return `Wrote off ${typeof d.qty === "number" ? d.qty : "stock"}${text("reason") ? `: ${text("reason")}` : ""}`;
    case "demo_clock.set":
      return `Moved the demo clock to ${formatSgtTime(e.at)}`; // the entry is stamped at the time chosen
    case "demo_clock.reset":
      return "Put the demo clock back to the real time";
    default:
      return e.action;
  }
}

/** "Cooking oil (2 L) × 1 for Tan Ah Mei": the line may break before "for", never inside the person's name. */
function About({ subject }: { subject: string }) {
  const m = /^(.*) ((?:for|from) .+)$/.exec(subject);
  if (!m) return <span className="nobreak">{subject}</span>;
  return (
    <>
      {m[1]} <span className="nobreak">{m[2]}</span>
    </>
  );
}

/** The sentence, with the person's name in it kept on one line ("… for Mohd Yusof bin Hassan"). */
function Sentence({ text, subject }: { text: string; subject: string | null }) {
  const name = subject ? (/ (?:for|from) (.+)$/.exec(subject)?.[1] ?? subject) : null;
  const at = name ? text.indexOf(name) : -1;
  if (!name || at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <span className="nobreak">{name}</span>
      {text.slice(at + name.length)}
    </>
  );
}

export default function AuditPage() {
  const [entries, setEntries] = useState<AuditOut[] | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async (size: number) => {
    const id = ++latest.current;
    setLoadError(null);
    try {
      const list = await apiFetch<AuditOut[]>(`/api/audit?limit=${size}`);
      if (id === latest.current) {
        setEntries(list);
        setLimit(size);
      }
    } catch (err) {
      if (id === latest.current) setLoadError(err);
    }
  }, []);

  useEffect(() => {
    load(PAGE);
  }, [load]);

  async function more() {
    setLoadingMore(true);
    await load(Math.min(limit + PAGE, MOST));
    setLoadingMore(false);
  }

  const hasMore = entries !== null && entries.length === limit && limit < MOST;

  let body: ReactNode;
  if (loadError != null && entries === null) {
    body = <LoadFailed what="the activity" error={loadError} onRetry={() => load(limit)} />;
  } else if (entries === null) {
    body = (
      <p className="loading" role="status">
        Loading activity…
      </p>
    );
  } else if (entries.length === 0) {
    body = <EmptyState title="No activity yet" text="Every change, and every time a senior's record is opened, is noted here" />;
  } else {
    body = (
      <div className="staff-stack">
        <table className="table staff-table activity" aria-label="Activity">
          <thead>
            <tr>
              <th scope="col" className="col-at">
                When
              </th>
              <th scope="col" className="col-who">
                Who
              </th>
              <th scope="col" className="col-what">
                What happened
              </th>
              <th scope="col" className="col-about">
                About
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td className="col-at">
                  <time dateTime={e.at}>{formatSgt(e.at)}</time>
                </td>
                <td className="col-who">
                  {e.actor_name ? <span className="nobreak">{e.actor_name}</span> : <span className="system">System</span>}
                </td>
                <th scope="row" className="col-what">
                  <Sentence text={auditSentence(e)} subject={e.subject} />
                </th>
                <td className="col-about">{e.subject ? <About subject={e.subject} /> : <span className="dash-word">None</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {loadError != null && (
          <p className="alert" role="alert">
            We cannot load more entries. Try again in a moment
          </p>
        )}
        <div className="list-foot">
          <p className="staff-stamp">
            {entries.length === limit ? `The latest ${entries.length} entries` : `All ${entries.length} entries`}
          </p>
          {hasMore && (
            <button type="button" className="btn btn-secondary" onClick={more} disabled={loadingMore}>
              {loadingMore ? "Loading…" : "Show more"}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="staff-page">
      <header className="staff-head">
        <div className="staff-answer">
          <h1>Activity</h1>
          <p className="staff-answer-rest">Entries cannot be changed or deleted</p>
        </div>
      </header>
      <div className="records-panel">{body}</div>
    </div>
  );
}
