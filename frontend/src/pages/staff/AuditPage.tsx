// The activity log: who did what, newest first, including who opened a senior's record. Entries cannot be changed or
// deleted (the database refuses it). Each action code is said as a sentence; an unknown code shows the code itself,
// so nothing is hidden. 50 at a time, then "Show more" asks for the next 50, up to the server's 200.
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { apiFetch } from "../../api/client";
import type { AuditOut, Outcome } from "../../api/types";
import EmptyState from "../../components/EmptyState";
import Keep from "../../components/Keep";
import { Door } from "../../components/pictures";
import { currentLang, Key, Lang, Translate, useI18n } from "../../i18n";
import { useRefreshOnFocus } from "../../utils/useRefreshOnFocus";
import { awayDays, dayParts, formatSgtTime, sgtDate } from "../../utils/time";
import { reasonLabel } from "../awayDates";
import { LoadFailed, outcomeWords, screenT } from "./shared";
import StaffHead from "./StaffHead";

const PAGE = 50;
const MOST = 200; // the server's largest page

const FIELD_WORDS: Record<string, Key> = {
  checkin_start: "staff.audit.field.checkin_time",
  checkin_end: "staff.audit.field.checkin_time",
  diet_flags: "staff.audit.field.diet_notes",
  address: "staff.audit.field.address",
  x: "staff.audit.field.address",
  y: "staff.audit.field.address",
  staff_notes: "staff.audit.field.staff_notes",
  care_note: "staff.audit.field.visit_note",
  language: "staff.audit.field.language",
};

const LIST_COMMA: Record<Lang, string> = { en: ", ", zh: "、" };

/** "a, b and c". */
function listWords(items: string[], t: Translate, lang: Lang): string {
  if (items.length <= 1) return items[0] ?? "";
  return t("staff.audit.list_and", { head: items.slice(0, -1).join(LIST_COMMA[lang]), last: items[items.length - 1] });
}

function changedWhat(detail: Record<string, unknown>, t: Translate, lang: Lang): string {
  const fields = Array.isArray(detail.fields) ? (detail.fields as string[]) : [];
  const words = [...new Set(fields.map((f) => (FIELD_WORDS[f] ? t(FIELD_WORDS[f]) : f)))];
  return words.length ? listWords(words, t, lang) : t("staff.audit.field.details");
}

/** An away entry's days, with the year where it is not the year the entry was made. */
function awayFor(e: AuditOut, lang: Lang): string {
  const { start_day: start, end_day: end } = e.detail;
  return typeof start === "string" && typeof end === "string" ? awayDays(start, end, sgtDate(e.at), lang) : "";
}

/** The day, when the entry is about an earlier day than the one it was written on: a missed check-in the scheduled
 *  check reached a day or more late. Null for an entry about its own day. */
function earlierDay(e: AuditOut, lang: Lang): string | null {
  const day = e.detail.day;
  return typeof day === "string" && day !== sgtDate(e.at) ? dayParts(day, lang).short : null;
}

const TASK_CREATED: Record<string, Key> = {
  visit: "staff.audit.task.created_visit",
  meal: "staff.audit.task.created_meal",
  goods: "staff.audit.task.created_goods",
};

/** One entry as a sentence, built from the action code and the entry's `detail` through the dictionary. The subject
 *  (a name, or goods and their count) arrives in the reader's language and is written in where it reads naturally.
 *  An action code the dictionary does not know is shown as the code. */
export function auditSentence(e: AuditOut, t: Translate = screenT, lang: Lang = currentLang()): string {
  const who = e.subject ?? t("staff.audit.someone");
  const d = e.detail;
  const text = (key: string) => (typeof d[key] === "string" ? (d[key] as string) : null);
  const earlier = earlierDay(e, lang);
  switch (e.action) {
    case "senior.viewed":
      return t("staff.audit.senior.viewed", { who });
    case "senior.created":
      return t("staff.audit.senior.created", { who });
    case "senior.updated":
      return t("staff.audit.senior.updated", { who, what: changedWhat(d, t, lang) });
    case "absence.added": {
      const reason = text("reason");
      const days = awayFor(e, lang);
      const said = reason ? reasonLabel(reason, t) : "";
      if (!days) return reason ? t("staff.audit.absence.added_no_days_reason", { who, reason: said }) : t("staff.audit.absence.added_no_days", { who });
      return reason ? t("staff.audit.absence.added_reason", { who, days, reason: said }) : t("staff.audit.absence.added", { who, days });
    }
    case "absence.ended":
      return t("staff.audit.absence.ended", { who });
    case "absence.removed": {
      const days = awayFor(e, lang);
      return days ? t("staff.audit.absence.removed", { who, days }) : t("staff.audit.absence.removed_no_days", { who });
    }
    case "senior.pin_reset":
      return t("staff.audit.senior.pin_reset", { who });
    case "senior.contact_added":
      return t(d.priority === 2 ? "staff.audit.senior.contact_second" : "staff.audit.senior.contact_first", { who });
    case "user.created":
      return t(d.role === "volunteer" ? "staff.audit.user.created_volunteer" : "staff.audit.user.created_family", { who });
    case "user.registered":
      return t("staff.audit.user.registered");
    case "checkin.recorded":
      if (d.source === "self") return t("staff.audit.checkin.self", { who });
      if (d.source === "volunteer") return t("staff.audit.checkin.volunteer", { who });
      return t("staff.audit.checkin.staff", { who });
    case "escalation.opened":
      return earlier ? t("staff.audit.escalation.opened_earlier", { who, day: earlier }) : t("staff.audit.escalation.opened", { who });
    case "escalation.family_notified":
      return t("staff.audit.escalation.family_notified", { who });
    case "escalation.family_reply":
      return t(d.reply === "reached_ok" ? "staff.audit.escalation.reply_reached" : "staff.audit.escalation.reply_not_reached", { who });
    case "escalation.centre_alerted":
      return earlier
        ? t("staff.audit.escalation.centre_alerted_earlier", { who, day: earlier })
        : t("staff.audit.escalation.centre_alerted", { who });
    case "escalation.closed": {
      const outcome = text("outcome");
      return outcome ? t("staff.audit.escalation.closed_with", { outcome: outcomeWords(outcome as Outcome, t) }) : t("staff.audit.escalation.closed");
    }
    case "task.created":
      return t(TASK_CREATED[text("kind") ?? ""] ?? "staff.audit.task.created", { who });
    case "task.assigned":
      return t("staff.audit.task.assigned", { who });
    case "task.done":
      return t("staff.audit.task.done", { who });
    case "task.failed": {
      const reason = text("reason");
      return reason ? t("staff.audit.task.failed_reason", { who, reason }) : t("staff.audit.task.failed", { who });
    }
    case "follow_up.created":
      return t(text("reason") === "volunteer_concern" ? "staff.audit.follow_up.concern" : "staff.audit.follow_up.unwell", { who });
    case "follow_up.done":
      return t("staff.audit.follow_up.done", { who });
    case "meal.ordered":
      return t("staff.audit.meal.ordered");
    case "meal.cancelled":
      return t(d.meal === "dinner" ? "staff.audit.meal.cancelled_dinner" : "staff.audit.meal.cancelled_lunch");
    case "pledge.created":
      return t("staff.audit.pledge.created");
    case "pledge.voided":
      return t("staff.audit.pledge.voided");
    case "pledge.received":
      return typeof d.qty === "number" ? t("staff.audit.pledge.received_qty", { qty: d.qty }) : t("staff.audit.pledge.received");
    case "item_request.created":
      return t("staff.audit.item_request.created");
    case "item_request.allocated":
      return t("staff.audit.item_request.allocated");
    case "item_request.collected":
      return t("staff.audit.item_request.collected");
    case "lot.written_off": {
      const what = typeof d.qty === "number" ? t("staff.audit.pieces", { count: d.qty }) : t("staff.audit.stock_word");
      const reason = text("reason");
      return reason ? t("staff.audit.lot.written_off_reason", { what, reason }) : t("staff.audit.lot.written_off", { what });
    }
    case "demo_clock.set":
      return t("staff.audit.demo_clock.set", { time: formatSgtTime(e.at) }); // the entry is stamped at the time chosen
    case "demo_clock.reset":
      return t("staff.audit.demo_clock.reset");
    default:
      return e.action;
  }
}

/** The server writes goods as "Cooking oil (2 L) × 1 for Tan Ah Mei" and, in Chinese, "食用油（2 升） × 1，给 Tan Ah Mei":
 *  "for" or "from" (给 or 来自), then the person. */
const FOR_PERSON = /^(.*?)( (?:for|from) .+|，(?:给|来自) ?.+)$/;
const PERSON = / (?:for|from) (.+)$|，(?:给|来自) ?(.+)$/;

/** "Cooking oil (2 L) × 1 for Tan Ah Mei": the line may break before "for", never inside the person's name. */
function About({ subject }: { subject: string }) {
  const m = FOR_PERSON.exec(subject);
  if (!m) return <span className="nobreak">{subject}</span>;
  return (
    <>
      <Keep text={m[1]} />
      {m[2].startsWith("，") ? (
        <>
          ，<span className="nobreak">{m[2].slice(1).trimStart()}</span>
        </>
      ) : (
        <>
          {" "}
          <span className="nobreak">{m[2].trimStart()}</span>
        </>
      )}
    </>
  );
}

/** The sentence, with the person's name in it kept on one line ("… for Mohd Yusof bin Hassan"). */
function Sentence({ text, subject }: { text: string; subject: string | null }) {
  const found = subject ? PERSON.exec(subject) : null;
  const name = subject ? (found?.[1] ?? found?.[2] ?? subject) : null;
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
  const { t, lang, fmt } = useI18n();
  const [entries, setEntries] = useState<AuditOut[] | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const [refreshError, setRefreshError] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async (size: number, more = false) => {
    const id = ++latest.current;
    setLoadError(null);
    try {
      const list = await apiFetch<AuditOut[]>(`/api/audit?limit=${size}`);
      if (id === latest.current) {
        setEntries(list);
        setLimit(size);
      }
    } catch (err) {
      if (id === latest.current) {
        setLoadError(err);
        setRefreshError(!more);
      }
    }
  }, []);

  // The server writes each entry's subject in the language asked for, so a switch asks again for the rows on screen:
  // as many as are shown (`limit` changes only once a load has landed, and Show more loads its new size itself, so
  // `limit` is not a reason to run this).
  useEffect(() => {
    load(limit);
  }, [load, lang]);

  useRefreshOnFocus(useCallback(() => {
    if (!loadingMore) load(limit);
  }, [load, limit, loadingMore]));

  async function more() {
    setLoadingMore(true);
    await load(Math.min(limit + PAGE, MOST), true);
    setLoadingMore(false);
  }

  const hasMore = entries !== null && entries.length === limit && limit < MOST;

  let body: ReactNode;
  if (loadError != null && entries === null) {
    body = <LoadFailed what={t("staff.what.activity")} error={loadError} onRetry={() => load(limit)} />;
  } else if (entries === null) {
    body = (
      <p className="loading" role="status">
        {t("staff.audit.loading")}
      </p>
    );
  } else if (entries.length === 0) {
    body = (
      <EmptyState picture={<Door className="empty-state-picture" />} title={t("staff.audit.empty")}>
        {t("staff.audit.empty_text")}
      </EmptyState>
    );
  } else {
    // Search only what staff can see, never unrendered audit detail. Match full names with non-breaking spaces.
    const normalise = (text: string) => text.toLowerCase().trim().replace(/\s+/g, " ");
    const term = normalise(query);
    const shown = term
      ? entries.filter((e) => [e.actor_name ?? t("staff.audit.system"), e.subject, auditSentence(e, t, lang)]
          .some((field) => field && normalise(field).includes(term)))
      : entries;
    body = (
      <div className="staff-stack">
        <div className="filter-row">
          <div className="field filter-field">
            <label htmlFor="activity-search">{t("staff.audit.find")}</label>
            <input ref={search} id="activity-search" type="search" autoComplete="off"
              value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          {query && (
            <button className="btn btn-secondary" type="button" onClick={() => { setQuery(""); search.current?.focus(); }}>
              {t("staff.audit.clear")}
            </button>
          )}
          <span role="status" hidden={!term} className={term ? "filter-count" : undefined}>
            {term && t("staff.audit.matched", { shown: shown.length, total: entries.length })}
          </span>
        </div>
        {loadError != null && refreshError && (
          <p className="alert" role="alert">{t("staff.audit.refresh_failed")}</p>
        )}
        {shown.length === 0 ? <p className="notice">{t("staff.audit.no_matches")}</p> : (
          <table className="table staff-table activity" aria-label={t("shell.nav.activity")}>
            <thead>
              <tr>
                <th scope="col" className="col-at">
                  {t("staff.audit.col.when")}
                </th>
                <th scope="col" className="col-who">
                  {t("staff.audit.col.who")}
                </th>
                <th scope="col" className="col-what">
                  {t("staff.audit.col.what")}
                </th>
                <th scope="col" className="col-about">
                  {t("staff.audit.col.about")}
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => (
                <tr key={e.id}>
                  <td className="col-at">
                    <time dateTime={e.at}>{fmt.formatSgt(e.at)}</time>
                  </td>
                  <td className="col-who">
                    {e.actor_name ? <span className="nobreak">{e.actor_name}</span> : <span className="system">{t("staff.audit.system")}</span>}
                  </td>
                  <th scope="row" className="col-what">
                    <Sentence text={auditSentence(e, t, lang)} subject={e.subject} />
                  </th>
                  <td className="col-about">{e.subject ? <About subject={e.subject} /> : <span className="dash-word">{t("common.none")}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {loadError != null && !refreshError && (
          <p className="alert" role="alert">
            {t("staff.audit.more_failed")}
          </p>
        )}
        <div className="list-foot">
          <p className="staff-stamp">
            {t(entries.length === limit ? "staff.audit.latest" : "staff.audit.all", { count: entries.length })}
          </p>
          {hasMore && (
            <button type="button" className="btn btn-secondary" onClick={more} disabled={loadingMore}>
              {t(loadingMore ? "common.loading" : "staff.audit.show_more")}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="staff-page">
      <StaffHead title={t("shell.nav.activity")} line={t("staff.audit.sub")} />
      <div className="records-panel">{body}</div>
    </div>
  );
}
