// The staff today board: "who needs me now?" First the answer in one sentence, then a quiet strip of counts, then
// one dense row per senior in the server's order (centre alerted first). "Follow up" opens the case beside the board;
// "Mark called" opens a small form in the row for a senior who said they do not feel well.
// The board refetches every 15 seconds, when the window regains focus and when the demo clock moves; an open
// panel and what is typed in it survive every refetch.
import { Fragment, ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { apiFetch, postJson } from "../../api/client";
import type { ConcernOut, DemoClockOut, FollowUpOut, TodayGoods, TodayMeal, TodayOut, TodayRow } from "../../api/types";
import { DEMO_CLOCK_EVENT } from "../../components/DemoClock";
import EscalationPanel, { usePanelBeside } from "../../components/EscalationPanel";
import { errorText } from "../../components/ErrorMessage";
import { IconAlert, IconCheck, IconClock, IconPhone } from "../../components/icons";
import { dayParts, formatSgtTime, sgtDate } from "../../utils/time";
import CallBackForm from "./CallBackForm";
import { Badge, CHECKIN_LOOK, plural, timeOn } from "./shared";

const REFRESH_MS = 15_000;

/** A senior whose case waits on staff: alerted today, or still open from an earlier day. */
function needsFollowUp(r: TodayRow): boolean {
  return r.state === "CENTRE_ALERTED" || r.unclosed_earlier > 0;
}

function hasOpenCase(r: TodayRow): boolean {
  return r.escalation_id !== null && (r.state === "FAMILY_ALERTED" || needsFollowUp(r));
}

const notYet = (r: TodayRow) => r.state === "WAITING" || r.state === "NOT_YET";

/** "Check in" is the row's action while the window is open, and also past it for as long as the row has no case:
 *  between the window's end and the scheduled check that opens the case, staff who reach the senior can still
 *  record it. Once there is a case, "Follow up" is the action (its panel records the check-in). */
function canCheckIn(r: TodayRow): boolean {
  if (r.state === "WAITING") return true;
  return r.escalation_id === null && (r.state === "FAMILY_ALERTED" || r.state === "CENTRE_ALERTED");
}

/** The call-back the row's "Mark called" acts on: the row's open item (the server puts a mood item before a
 *  concern). A mood call-back can always be made; a volunteer's concern waits while a case is open, when the case's
 *  "Follow up" is the row's action and the concern's words show under the row. */
function actionableCall(r: TodayRow): FollowUpOut | null {
  if (r.follow_up === null || r.follow_up.done_at !== null) return null;
  return r.follow_up.reason === "volunteer_concern" && hasOpenCase(r) ? null : r.follow_up;
}

/** A call-back that can be made now. A concern waiting on its case is counted through the case. */
const toCallBack = (r: TodayRow) => actionableCall(r) !== null;

/** The instruction of a call-back line, held together by a no-break space: where a phrase wraps, it breaks after
 *  its full stop ("Volunteer has a concern." / "Call them"), never between "Call" and "them". */
const CALL_THEM = "Call\u00a0them";

/** "Concern from Ahmad Ismail, 11:02: “No answer at the door”": the volunteer's words, attributed and quoted. The
 *  line says what it is, so it explains itself wherever it shows: under a wide row, beside the panel, in a card.
 *  A concern raised on an earlier day (it stays until staff have called) carries its day: "26 Nov 18:30". */
function concernWords(c: ConcernOut, today: string | null): string {
  return `Concern from ${c.volunteer_name ?? "a volunteer"}, ${timeOn(c.at, today)}: “${c.words ?? ""}”`;
}

/** The title row's answer, from the rows: the lead clause for the heading, the rest for the line under it.
 *  No full stops at the ends: each is a one-line caption. */
export function answer(rows: TodayRow[]): { lead: string; rest: string | null } {
  const follow = rows.filter(needsFollowUp).length;
  const waiting = rows.filter((r) => notYet(r) && !needsFollowUp(r)).length;
  const family = rows.filter((r) => r.state === "FAMILY_ALERTED" && !needsFollowUp(r)).length;
  const calls = rows.filter(toCallBack).length;
  if (follow === 0 && waiting === 0 && family === 0 && calls === 0) {
    return { lead: "Everyone has checked in or is accounted for", rest: null };
  }
  const lead =
    follow > 0 ? `${follow} ${plural(follow, "senior needs", "seniors need")} follow-up now` : "No one needs follow-up now";
  const rest: string[] = [];
  if (waiting > 0) rest.push(`${waiting} ${plural(waiting, "has", "have")} not checked in yet`);
  if (family > 0) rest.push(`${family} ${plural(family, "family is", "families are")} being asked`);
  if (calls > 0) rest.push(`${calls} ${plural(calls, "senior", "seniors")} to call back`);
  return { lead, rest: rest.length ? rest.join(". ") : null };
}

function counts(rows: TodayRow[]): [string, number][] {
  const of = (test: (r: TodayRow) => boolean) => rows.filter(test).length;
  const list: [string, number][] = [
    ["Checked in", of((r) => r.state === "CHECKED_IN")],
    ["Still to check in", of(notYet)],
    ["Family asked", of((r) => r.state === "FAMILY_ALERTED")],
    ["Centre alerted", of((r) => r.state === "CENTRE_ALERTED")],
    ["To call back", of(toCallBack)],
    ["Away", of((r) => r.state === "AWAY")],
  ];
  const closed = of((r) => r.state === "CLOSED");
  if (closed > 0) list.push(["Case closed", closed]);
  return list;
}

/** No case and no call-back to speak of: the stage cell shows a dash (and folds away on a phone). */
function isQuiet(r: TodayRow): boolean {
  return (
    !["CENTRE_ALERTED", "FAMILY_ALERTED", "CLOSED"].includes(r.state) &&
    r.unclosed_earlier === 0 &&
    r.follow_up === null
  );
}

function hasDeliveries(r: TodayRow): boolean {
  return r.meals.length + r.goods.length + r.overdue_deliveries > 0;
}

/** The case cell: the case's stage, and under it the row's call-back when there is one. */
function stageCell(r: TodayRow): ReactNode {
  const call = r.follow_up;
  if (call === null) return stage(r);
  const callLine =
    call.done_at === null ? (
      call.reason === "volunteer_concern" ? (
        hasOpenCase(r) ? (
          <span className="stage stage-call concern-waiting">
            <IconPhone />
            Volunteer has a concern
          </span>
        ) : (
          <span className="stage stage-call">
            <IconPhone />
            {/* On the folded board (beside the panel) the Case column is 130px: the short words show there, as two
                whole lines, "Concern raised." then "Call them". The full phrase is still the one that is read out */}
            <span className="phrase-long">{`Volunteer has a concern. ${CALL_THEM}`}</span>
            <span className="phrase-short" aria-hidden="true">
              {`Concern raised. ${CALL_THEM}`}
            </span>
          </span>
        )
      ) : (
        <span className="stage stage-call">
          <IconPhone />
          {`Not feeling well. ${CALL_THEM}`}
        </span>
      )
    ) : (
      <span className="called">
        <span className="stage stage-called" id={`called-${call.id}`} tabIndex={-1}>
          <IconCheck />
          Called back at {formatSgtTime(call.done_at)}
        </span>
        {call.note && <span className="called-note">{call.note}</span>}
      </span>
    );
  if (isQuietCase(r)) return callLine;
  return (
    <div className="stage-lines">
      {stage(r)}
      {callLine}
    </div>
  );
}

function isQuietCase(r: TodayRow): boolean {
  return isQuiet({ ...r, follow_up: null });
}

function stage(r: TodayRow): ReactNode {
  if (r.state === "CENTRE_ALERTED") {
    return (
      <span className="stage stage-centre">
        <IconAlert />
        {r.centre_alerted_at ? `Centre alerted at ${formatSgtTime(r.centre_alerted_at)}` : "Centre alerted"}
      </span>
    );
  }
  if (r.unclosed_earlier > 0) {
    return (
      <span className="stage stage-centre">
        <IconAlert />
        {r.unclosed_earlier === 1 ? "Open from an earlier day" : `${r.unclosed_earlier} open from earlier days`}
      </span>
    );
  }
  if (r.state === "FAMILY_ALERTED") {
    return (
      <span className="stage stage-family">
        <IconPhone />
        {r.family_asked_at ? `Family asked at ${formatSgtTime(r.family_asked_at)}` : "Family being asked"}
      </span>
    );
  }
  // "stage-closed": on the folded board this line gives way to a call-back line (the chip says "Case closed")
  if (r.state === "CLOSED") return <span className="stage stage-closed">Closed today</span>;
  return <span className="dash" aria-label="None">—</span>;
}

const MEAL_WORD: Record<TodayMeal["status"], string> = { placed: "", delivered: "delivered", failed: "not delivered" };
const GOODS_WORD: Record<string, string> = {
  open: "to assign",
  assigned: "on its way",
  done: "delivered",
  failed: "not delivered",
};

/** A delivery as [what, where it stands]: the status never breaks, and a wrapped line breaks before it. */
type DeliveryLine = [string, string];

function mealLine(m: TodayMeal): DeliveryLine {
  const name = m.meal === "lunch" ? "Lunch" : "Dinner";
  if (m.status === "placed") return [name, `${formatSgtTime(m.window_start)} to ${formatSgtTime(m.window_end)}`];
  return [name, MEAL_WORD[m.status]];
}

function goodsLine(g: TodayGoods): DeliveryLine {
  return [`${g.category_name} × ${g.qty},`, GOODS_WORD[g.task_status] ?? g.task_status];
}

function deliveries(r: TodayRow): ReactNode {
  const lines = [...r.meals.map(mealLine), ...r.goods.map(goodsLine)];
  if (lines.length === 0 && r.overdue_deliveries === 0) return <span className="dash" aria-label="None">—</span>;
  return (
    <div className="deliveries">
      {lines.map(([what, status], i) => (
        <span key={i} className="delivery">
          <span>{what}</span> <span className="delivery-status">{status}</span>
        </span>
      ))}
      {r.overdue_deliveries > 0 && (
        <span className="stage stage-family">
          <IconClock />
          {r.overdue_deliveries} {plural(r.overdue_deliveries, "delivery", "deliveries")} late
        </span>
      )}
    </div>
  );
}

interface Board {
  rows: TodayRow[];
  now: string | null; // the centre's time at the last good load
}

interface Open {
  escalationId: number;
  seniorId: number;
  name: string;
}

const COLUMNS = 5;

export default function TodayPage() {
  const [board, setBoard] = useState<Board | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [recording, setRecording] = useState<number | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [calling, setCalling] = useState<number | null>(null); // the senior whose call-back form is open
  // The panel is open beside the board, not as a sheet over it. Said once, here: it sets the class that folds
  // "Meals and goods" away (staff.css) and the words line's span, so the two cannot disagree.
  const beside = usePanelBeside() && open !== null;
  const followButtons = useRef(new Map<number, HTMLButtonElement>());
  const callButtons = useRef(new Map<number, HTMLButtonElement>());
  const focusCalled = useRef<number | null>(null); // a saved call-back's line takes focus once the board shows it
  // Cancel: the row's "Mark called" takes focus once it shows again
  const returnCallFocus = useRef<number | null>(null);
  const returnFocusTo = useRef<number | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const latest = useRef(0); // only the newest load may land: a slower earlier response is dropped

  const load = useCallback(async () => {
    const id = ++latest.current;
    try {
      const [today, clock] = await Promise.all([
        apiFetch<TodayOut>("/api/today"),
        apiFetch<DemoClockOut>("/api/demo-clock").catch(() => null),
      ]);
      if (id !== latest.current) return;
      setBoard({ rows: today.rows, now: clock?.now ?? null });
      setLoadError(null);
    } catch (err) {
      if (id === latest.current) setLoadError(err);
    }
  }, []);

  /** Reload the board and, through the key, the open panel. */
  const refresh = useCallback(() => {
    load();
    setRefreshKey((k) => k + 1);
  }, [load]);

  useEffect(() => {
    load();
    const id = window.setInterval(refresh, REFRESH_MS);
    window.addEventListener("focus", refresh);
    window.addEventListener(DEMO_CLOCK_EVENT, refresh);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(DEMO_CLOCK_EVENT, refresh);
    };
  }, [load, refresh]);

  // Closing the panel puts focus back on the button that opened it.
  useEffect(() => {
    if (open === null && returnFocusTo.current !== null) {
      // The row's button is gone when the case closed: the page's answer takes focus instead.
      (followButtons.current.get(returnFocusTo.current) ?? headingRef.current)?.focus();
      returnFocusTo.current = null;
    }
  }, [open]);

  // After "Save call" the row's button is gone: its new "Called back at" line takes focus.
  useEffect(() => {
    if (focusCalled.current === null) return;
    const line = document.getElementById(`called-${focusCalled.current}`);
    if (line) {
      line.focus();
      focusCalled.current = null;
    }
  }, [board]);

  useEffect(() => {
    if (calling === null && returnCallFocus.current !== null) {
      callButtons.current.get(returnCallFocus.current)?.focus();
      returnCallFocus.current = null;
    }
  }, [calling]);

  /** One form or panel at a time, so the screen has one primary button. */
  function openPanel(next: Open) {
    setCalling(null);
    setOpen(next);
  }

  function openCallBack(r: TodayRow) {
    // Close the panel without sending focus back to its "Follow up": the form about to open takes it.
    returnFocusTo.current = null;
    setOpen(null);
    setCalling(r.senior_id);
  }

  function cancelCallBack(seniorId: number) {
    returnCallFocus.current = seniorId; // the trigger comes back on the next render; focus it then
    setCalling(null);
  }

  async function savedCallBack(followUpId: number) {
    focusCalled.current = followUpId;
    setCalling(null);
    await load();
  }

  function closePanel() {
    if (open) returnFocusTo.current = open.seniorId;
    setOpen(null);
  }

  async function recordCheckin(r: TodayRow) {
    setRecording(r.senior_id);
    setRowError(null);
    try {
      await postJson(`/api/seniors/${r.senior_id}/checkins`, {});
      await load();
    } catch (err) {
      setRowError(`We could not record the check-in for ${r.name}. ${errorText(err)}`);
    } finally {
      setRecording(null);
    }
  }

  const today = board?.now ? sgtDate(board.now) : null;
  const stamp = board?.now ? `${dayParts(sgtDate(board.now)).full}, updated ${formatSgtTime(board.now)}` : null;

  let content: ReactNode;
  if (board === null && loadError) {
    content = (
      <div className="staff-stack">
        <p className="alert" role="alert">
          We cannot load today's board. {errorText(loadError)}
        </p>
        <button type="button" className="btn btn-secondary staff-retry" onClick={load}>
          Try again
        </button>
      </div>
    );
  } else if (board === null) {
    content = (
      <p className="loading" role="status">
        Loading today's board…
      </p>
    );
  } else {
    content = (
      <div className={beside ? "board-layout has-panel" : "board-layout"}>
        <div className="board-main">
          {loadError != null && (
            <p className="alert" role="alert">
              Could not refresh the board{board.now ? `. Last updated ${formatSgtTime(board.now)}` : ""}
            </p>
          )}
          {rowError && (
            <p className="alert" role="alert">
              {rowError}
            </p>
          )}
          {board.rows.length === 0 ? (
            <p className="empty">No seniors are enrolled at this centre yet</p>
          ) : (
            <table className="table staff-table board" aria-label="Today's seniors">
              <thead>
                <tr>
                  <th scope="col" className="col-name">
                    Senior
                  </th>
                  <th scope="col" className="col-checkin">
                    Check-in
                  </th>
                  <th scope="col" className="col-stage">
                    Case
                  </th>
                  <th scope="col" className="col-deliveries">
                    Meals and goods
                  </th>
                  <th scope="col" className="col-action">
                    <span className="visually-hidden">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {board.rows.map((r) => {
                  const look = CHECKIN_LOOK[r.state];
                  const isOpen = open?.seniorId === r.senior_id;
                  const call = actionableCall(r);
                  const isCalling = call !== null && calling === r.senior_id;
                  const hasAction = hasOpenCase(r) || canCheckIn(r) || call !== null;
                  // The senior's row and the lines under it are one block: they share the row's tint and its form
                  const tint = [
                    r.state === "CENTRE_ALERTED" ? "row-centre" : "",
                    isOpen || isCalling ? "row-selected" : "",
                    isCalling ? "has-form" : "",
                  ];
                  const rowClass = (...own: string[]) => [...own, ...tint].filter(Boolean).join(" ");
                  return (
                    <Fragment key={r.senior_id}>
                      <tr className={rowClass(r.concerns.length > 0 ? "has-concern" : "") || undefined}>
                        <th scope="row" className="col-name">
                          {r.name}
                        </th>
                        <td className="col-checkin">
                          <Badge look={look}>
                            {r.state === "CHECKED_IN" && r.checked_in_at
                              ? `Checked in ${formatSgtTime(r.checked_in_at)}`
                              : look.word}
                          </Badge>
                        </td>
                        <td className={isQuiet(r) ? "col-stage is-empty" : "col-stage"}>{stageCell(r)}</td>
                        <td className={hasDeliveries(r) ? "col-deliveries" : "col-deliveries is-empty"}>
                          {deliveries(r)}
                        </td>
                        <td className={hasAction ? "col-action" : "col-action is-empty"}>
                          <div className="row-actions">
                            {hasOpenCase(r) && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-small"
                                aria-expanded={isOpen}
                                ref={(el) => {
                                  if (el) followButtons.current.set(r.senior_id, el);
                                  else followButtons.current.delete(r.senior_id);
                                }}
                                onClick={() =>
                                  openPanel({
                                    escalationId: r.escalation_id!,
                                    seniorId: r.senior_id,
                                    name: r.name,
                                  })
                                }
                              >
                                Follow up
                              </button>
                            )}
                            {canCheckIn(r) && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-small"
                                aria-label={`Record check-in for ${r.name}`}
                                disabled={recording === r.senior_id}
                                onClick={() => recordCheckin(r)}
                              >
                                {recording === r.senior_id ? "Checking in…" : "Check in"}
                              </button>
                            )}
                            {call !== null && !isCalling && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-small"
                                aria-label={`Mark called: ${r.name}`}
                                ref={(el) => {
                                  if (el) callButtons.current.set(r.senior_id, el);
                                  else callButtons.current.delete(r.senior_id);
                                }}
                                onClick={() => openCallBack(r)}
                              >
                                Mark called
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {/* One line per open concern, oldest first. A line with another under it is "has-concern"
                          too, so the row and all its words lines read as one block */}
                      {r.concerns.map((c, i) => (
                        <tr key={c.id} className={rowClass("row-concern", i < r.concerns.length - 1 ? "has-concern" : "")}>
                          <td colSpan={beside ? COLUMNS - 1 : COLUMNS /* "Meals and goods" is folded away */}>
                            <p className="concern-words">{concernWords(c, today)}</p>
                          </td>
                        </tr>
                      ))}
                      {isCalling && call !== null && (
                        <tr className="row-form">
                          <td colSpan={COLUMNS}>
                            <CallBackForm
                              followUpId={call.id}
                              name={r.name}
                              onSaved={() => savedCallBack(call.id)}
                              onCancel={() => cancelCallBack(r.senior_id)}
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        {open && (
          <EscalationPanel
            key={open.escalationId}
            escalationId={open.escalationId}
            seniorId={open.seniorId}
            seniorName={open.name}
            today={today}
            refreshKey={refreshKey}
            onChanged={load}
            onClose={closePanel}
          />
        )}
      </div>
    );
  }

  const rows = board?.rows ?? [];
  const follow = rows.filter(needsFollowUp).length;
  const said = board ? answer(rows) : null;

  return (
    <div className="staff-page today-page">
      <header className="staff-head">
        <div className="staff-answer">
          <h1 ref={headingRef} tabIndex={-1}>
            {said ? said.lead : "Today"}
          </h1>
          {/* Always there, so the strip and the board never jump when the line has nothing to say */}
          <p className="staff-answer-rest" aria-hidden={said?.rest ? undefined : true}>
            {said?.rest ?? ""}
          </p>
        </div>
        {stamp && <p className="staff-stamp">{stamp}</p>}
      </header>
      {board && (
        <ul className="strip" aria-label="Today in numbers">
          <li className={follow > 0 ? "strip-cell strip-lead strip-alert" : "strip-cell strip-lead"}>
            <span className="strip-label">Needs follow-up</span>
            <span className="strip-value">{follow}</span>
          </li>
          {counts(rows).map(([label, n]) => (
            <li key={label} className="strip-cell">
              <span className="strip-label">{label}</span>
              <span className="strip-value">{n}</span>
            </li>
          ))}
        </ul>
      )}
      {content}
    </div>
  );
}
