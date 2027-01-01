// Family updates: "Is my relative all right today, and does anyone need me?" Under the band (the sky of the centre's
// hour, with the block scene), while the family is being asked, the one question with its two answers, first and
// loudest; then each senior's card, led by today's state (words, mark and tint), the last 14 days under it. Phone first.
import { ReactNode, useEffect, useRef, useState } from "react";

import { ApiError, postJson } from "../api/client";
import type { DayState, FamilyDayOut, FamilyEscalationOut, FamilyReply, FamilySeniorOut } from "../api/types";
import { useRefreshingList } from "../api/useRefreshingList";
import EmptyState from "../components/EmptyState";
import { IconAlert, IconAway, IconCheck, IconClock, IconPhone, IconPlus, IconSettled } from "../components/icons";
import { AwayForm, AwayList, useAbsences } from "../components/AwayDates";
import { Words } from "../components/Keep";
import { LoadFailed, MemberPage } from "../components/MemberPage";
import Notices from "../components/Notices";
import { BlockSunrise, PageBand, Suitcase, Telephone } from "../components/pictures";
import { Key, Translate, useI18n } from "../i18n";
import { formatSgtTime } from "../utils/time";
import { todayOn } from "./awayDates";
import { timeOfDayFor, useCentreClock } from "./senior/shared";

interface StateLook {
  word: Key; // the short word on a day cell and in the legend
  tint: string; // a care-state class from base.css
  icon: () => ReactNode;
}

const NO_DAYS: StateLook = { word: "family.state.none", tint: "state-away", icon: IconClock };

const LOOK: Record<DayState, StateLook> = {
  CHECKED_IN: { word: "family.state.checked_in", tint: "state-ok", icon: IconCheck },
  NOT_YET: { word: "family.state.not_yet", tint: "state-waiting", icon: IconClock },
  WAITING: { word: "family.state.not_yet", tint: "state-waiting", icon: IconClock },
  AWAY: { word: "family.state.away", tint: "state-away", icon: IconAway },
  FAMILY_ALERTED: { word: "family.state.family_asked", tint: "state-family", icon: IconPhone },
  CENTRE_ALERTED: { word: "family.state.centre", tint: "state-centre", icon: IconAlert },
  CLOSED: { word: "family.state.settled", tint: "state-away", icon: IconSettled },
};

/** The answer to "Are they all right today?" in plain words. The check-in window is not sent, so no end time. */
function todayWords(day: FamilyDayOut, t: Translate): string {
  switch (day.state) {
    case "CHECKED_IN":
      return day.checked_in_at
        ? t("family.today.checked_in_at", { time: formatSgtTime(day.checked_in_at) })
        : t("family.today.checked_in");
    case "NOT_YET":
    case "WAITING":
      return t("family.today.not_yet");
    case "AWAY":
      return t("family.today.away");
    case "FAMILY_ALERTED":
      return t("family.today.not_today");
    case "CENTRE_ALERTED":
      return t("family.today.centre");
    case "CLOSED":
      return t("family.today.settled");
  }
}

/** Today's states in which the family is still asked: the hour may have passed, but they can still answer. */
const ASKING: DayState[] = ["FAMILY_ALERTED", "CENTRE_ALERTED"];

type Outcome = {
  day: string;
  id: number;
  kind: "thanks" | "settled" | "expired" | "failed";
  reply: FamilyReply;
};

// A closed case loses its open ID. Keep its acknowledgement for that day only.
function currentOutcome(senior: FamilySeniorOut, outcome?: Outcome) {
  if (!outcome || outcome.day !== senior.days[senior.days.length - 1]?.day) return undefined;
  return senior.open_escalation_id === null || senior.open_escalation_id === outcome.id ? outcome : undefined;
}

function asked(senior: FamilySeniorOut, outcome?: Outcome): boolean {
  const today = senior.days[senior.days.length - 1];
  if (senior.open_escalation_id === null || !today || !ASKING.includes(today.state)) return false;
  // A failed reload keeps the previous list. Only a failed send or a follow-up can still be answered.
  const current = currentOutcome(senior, outcome);
  return !current || current.kind === "failed" || (current.kind === "thanks" && current.reply === "not_reached");
}

export default function FamilyPage() {
  const { t } = useI18n();
  const [sending, setSending] = useState<{ id: number; reply: FamilyReply } | null>(null);
  // Other devices cannot see local tab events. A reply triggers its own refresh after saving.
  const pollMs = sending ? 0 : 30_000;
  const { list: seniors, loadError, load } = useRefreshingList<FamilySeniorOut>("/api/family/seniors", 0, pollMs);
  const [outcomes, setOutcomes] = useState<Record<number, Outcome>>({});
  const [noticesKey, setNoticesKey] = useState(0);
  const clock = useCentreClock();

  async function answer(senior: FamilySeniorOut, escalationId: number, reply: FamilyReply) {
    setSending({ id: senior.senior_id, reply });
    const day = senior.days[senior.days.length - 1].day;
    let kind: Outcome["kind"];
    try {
      await postJson<FamilyEscalationOut>(`/api/escalations/${escalationId}/family-reply`, { reply });
      kind = "thanks";
    } catch (err) {
      const conflict = err instanceof ApiError && err.status === 409 ? err.error : null;
      if (conflict === "family_prompt_expired") kind = "expired";
      else if (conflict === "escalation_closed" || conflict === "conflict") kind = "settled";
      else kind = "failed";
    }
    setOutcomes((all) => ({ ...all, [senior.senior_id]: { kind, day, id: escalationId, reply } }));
    setSending(null);
    if (kind !== "failed") {
      await load();
      setNoticesKey((k) => k + 1);
    }
  }

  let body: ReactNode;
  if (seniors === null) {
    body = loadError != null ? null : (
      <p className="loading" role="status">
        {t("family.loading")}
      </p>
    );
  } else if (seniors.length === 0) {
    body = (
      <EmptyState picture={<Telephone className="empty-state-picture" />} title={t("family.none_title")}>
        {t("family.none_text")}
      </EmptyState>
    );
  } else {
    body = seniors.map((s) => (
      <SeniorCard
        key={s.senior_id}
        senior={s}
        outcome={outcomes[s.senior_id]}
        sending={sending?.id === s.senior_id ? sending.reply : null}
        onAnswer={(id, reply) => answer(s, id, reply)}
        centreDay={clock === undefined ? null : todayOn(clock)}
        named={seniors.length > 1}
      />
    ));
  }

  // The sky of the centre's hour (the device's until the centre's clock answers), the scene of the same hour. While
  // the family is asked, the day sky, so the question's bold yellow is the only yellow on the screen; and on a phone
  // the band gives its scene up (action-first, in member.css), so the question starts near the top.
  const askOpen = seniors?.some((s) => asked(s, outcomes[s.senior_id])) ?? false;
  const time = askOpen ? "day" : timeOfDayFor(clock ?? null);
  return (
    <MemberPage narrow>
      <PageBand
        tone={time}
        title={t("family.title")}
        lead={<Words text={t("family.sub")} />}
        picture={<BlockSunrise time={time} />}
        className={askOpen ? "action-first" : undefined}
      />
      {loadError != null && <LoadFailed text={t("family.load_failed")} onRetry={load} />}
      {body}
      <Notices reloadKey={noticesKey} pollMs={pollMs} />
    </MemberPage>
  );
}

function SeniorCard({
  senior,
  outcome,
  sending,
  onAnswer,
  centreDay,
  named,
}: {
  senior: FamilySeniorOut;
  outcome: Outcome | undefined;
  sending: FamilyReply | null;
  onAnswer: (escalationId: number, reply: FamilyReply) => void;
  centreDay: string | null; // the centre's date, once its clock is known
  named: boolean; // more than one senior: the away card says whose dates they are
}) {
  const { t, fmt } = useI18n();
  const today: FamilyDayOut | undefined = senior.days[senior.days.length - 1]; // none for a senior enrolled just now
  const openId = senior.open_escalation_id;
  const asking = asked(senior, outcome);
  const current = currentOutcome(senior, outcome);
  const toldCentre = senior.family_reply === "not_reached" || (current?.kind === "thanks" && current.reply === "not_reached");
  const titleId = `senior-${senior.senior_id}`;
  const look = today ? LOOK[today.state] : NO_DAYS;
  const shown = [...new Map(senior.days.map((d) => [LOOK[d.state].word, LOOK[d.state]])).values()];

  return (
    <div className="member-stack">
      <span className="visually-hidden" aria-live="polite" aria-atomic="true">
        {asking && !toldCentre && t("family.ask.label", { name: senior.name })}
      </span>
      {asking && openId !== null && (
        <section className="ask-banner state-urgent" aria-label={t("family.ask.label", { name: senior.name })}>
          <div className="ask-head">
            {/* Plain words: a <wbr> in a heading would change its name in the tests' DOM. In Chinese each clause fits a
                line, so the title breaks at its full stop and its spaces (keep-all), never inside a word. */}
            <h2 className="ask-title">{toldCentre ? t("family.ask.told") : t("family.ask.title", { name: senior.name })}</h2>
            <Telephone className="ask-picture" />
          </div>
          <div className="ask-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={sending !== null}
              onClick={() => onAnswer(openId, "reached_ok")}
            >
              {sending === "reached_ok"
                ? t("senior.items.sending")
                : toldCentre
                  ? t("family.ask.reached_now")
                  : t("family.ask.reached")}
            </button>
            {!toldCentre && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={sending !== null}
                onClick={() => onAnswer(openId, "not_reached")}
              >
                {sending === "not_reached" ? t("senior.items.sending") : t("family.ask.not_reached")}
              </button>
            )}
          </div>
          {current?.kind === "failed" && (
            <p className="alert by-words" role="alert">
              <Words text={t("family.ask.failed")} />
            </p>
          )}
        </section>
      )}

      {current?.kind === "thanks" && current.reply === "reached_ok" && (
        <p className="member-done state-ok" role="status">
          <IconCheck />
          <span className="by-words">
            <Words text={t("family.thanks")} />
          </span>
        </p>
      )}
      {current?.kind === "settled" && (
        <p className="alert by-words" role="alert">
          <Words text={t("family.settled")} />
        </p>
      )}
      {outcome?.kind === "expired" && (
        <p className="alert by-words" role="alert">
          <Words text={t("family.expired", { day: fmt.dayParts(outcome.day).short })} />
        </p>
      )}

      <section className="card family-card" aria-labelledby={titleId}>
        {/* The card opens on today's state: its tint across the card's head, its mark, its words; then whose it is */}
        <div className={`today-state ${look.tint}`}>
          <look.icon />
          <div className="today-words">
            <p className="today-state-words">
              <span>
                <Words text={today ? todayWords(today, t) : t("family.state.none")} />
              </span>
            </p>
            <h2 id={titleId} className="family-name">
              {senior.name}
            </h2>
          </div>
        </div>

        {senior.days.length > 0 && (
          <div className="days">
            <h3 id={`${titleId}-days`} className="days-title">
              {t("family.days")}
            </h3>
            <ol className="day-strip" aria-labelledby={`${titleId}-days`}>
              {senior.days.map((d) => {
                const parts = fmt.dayParts(d.day);
                const cell = LOOK[d.state];
                return (
                  <li key={d.day} className={`day-cell ${cell.tint}`} title={t("family.day_state", { day: parts.full, state: t(cell.word) })}>
                    <span className="day-weekday">{parts.weekday}</span>
                    <span className="day-date">{parts.date}</span>
                    <cell.icon />
                    <span className="visually-hidden">
                      {" "}
                      {t("family.day_state", { day: parts.full, state: t(cell.word) })}
                    </span>
                  </li>
                );
              })}
            </ol>
            <ul className="legend" aria-label={t("family.legend")}>
              {shown.map((l) => (
                <li key={l.word} className="legend-item">
                  <span className={`legend-swatch ${l.tint}`}>
                    <l.icon />
                  </span>
                  {t(l.word)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      {centreDay !== null && (
        <FamilyAway
          seniorId={senior.senior_id}
          name={senior.name}
          named={named}
          today={centreDay}
          quiet={asking}
        />
      )}
    </div>
  );
}

/** "Away dates": the periods that have not ended, and adding one, in the card. */
function FamilyAway({
  seniorId,
  name,
  named,
  today,
  quiet,
}: {
  seniorId: number;
  name: string;
  named: boolean;
  today: string;
  quiet: boolean; // the missed check-in question is showing: its answer is the screen's one primary
}) {
  const { t } = useI18n();
  const { absences, loadError, load } = useAbsences(seniorId);
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState<number | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const [focusAdd, setFocusAdd] = useState(false);

  useEffect(() => {
    if (focusAdd) addRef.current?.focus();
    setFocusAdd(false);
  }, [focusAdd]);

  function close() {
    setAdding(false);
    setFocusAdd(true);
  }

  let body: ReactNode;
  if (absences === null) {
    body = loadError != null ? null : (
      <p className="loading" role="status">
        {t("family.away.loading")}
      </p>
    );
  } else {
    body = (
      <>
        <AwayList
          seniorId={seniorId}
          absences={absences}
          today={today}
          asking={asking}
          onAsk={(id) => {
            setAsking(id);
            setAdding(false);
          }}
          onChanged={load}
          quiet={quiet}
        />
        {adding ? (
          <AwayForm
            seniorId={seniorId}
            today={today}
            quiet={quiet}
            refusalWords={{ case_open: "family.away.case_open" }}
            onCancel={close}
            onSaved={async () => {
              await load();
              close();
            }}
          />
        ) : (
          <div className="form-buttons">
            <button
              ref={addRef}
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setAdding(true);
                setAsking(null);
              }}
            >
              <IconPlus />
              {t("common.away.add")}
            </button>
          </div>
        )}
      </>
    );
  }

  return (
    <section className="card away-dates-card" aria-label={t("family.away.title", { name })}>
      <div className="away-dates-head">
        <h2 className="away-dates-title">{named ? t("family.away.title", { name }) : t("common.away.title")}</h2>
        <Suitcase className="away-dates-picture" />
      </div>
      {loadError != null && <LoadFailed text={t("family.away.load_failed")} onRetry={load} />}
      {body}
    </section>
  );
}
