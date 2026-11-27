// Family updates: for each linked senior, "Are they all right today?" in words, the last 14 days, and, while the
// family is being asked, the one question with its two answers. Phone first.
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { ApiError, apiFetch, postJson } from "../api/client";
import type { DayState, FamilyDayOut, FamilyEscalationOut, FamilyReply, FamilySeniorOut } from "../api/types";
import { IconAlert, IconAway, IconCheck, IconClock, IconPerson, IconPhone, IconPlus, IconSettled } from "../components/icons";
import { AwayForm, AwayList, useAbsences } from "../components/AwayDates";
import { EmptyState, LoadFailed, MemberHead, MemberPage } from "../components/MemberPage";
import Notices from "../components/Notices";
import { dayParts, formatSgtTime } from "../utils/time";
import { todayOn } from "./awayDates";
import { useCentreClock } from "./senior/shared";

interface StateLook {
  word: string; // the short word on a day cell and in the legend
  tint: string; // a care-state class from base.css
  icon: () => ReactNode;
}

const NO_DAYS: StateLook = { word: "No check-ins yet", tint: "state-away", icon: IconClock };

const LOOK: Record<DayState, StateLook> = {
  CHECKED_IN: { word: "Checked in", tint: "state-ok", icon: IconCheck },
  NOT_YET: { word: "Not yet", tint: "state-waiting", icon: IconClock },
  WAITING: { word: "Not yet", tint: "state-waiting", icon: IconClock },
  AWAY: { word: "Away", tint: "state-away", icon: IconAway },
  FAMILY_ALERTED: { word: "Family asked", tint: "state-family", icon: IconPhone },
  CENTRE_ALERTED: { word: "Centre following up", tint: "state-centre", icon: IconAlert },
  CLOSED: { word: "Settled", tint: "state-away", icon: IconSettled },
};

/** The answer to "Are they all right today?" in plain words. The check-in window is not sent, so no end time. */
function todayWords(day: FamilyDayOut): string {
  switch (day.state) {
    case "CHECKED_IN":
      return day.checked_in_at ? `Checked in at ${formatSgtTime(day.checked_in_at)}` : "Checked in today";
    case "NOT_YET":
    case "WAITING":
      return "Not checked in yet";
    case "AWAY":
      return "Away today";
    case "FAMILY_ALERTED":
      return "Not checked in today";
    case "CENTRE_ALERTED":
      return "The centre is following up";
    case "CLOSED":
      return "Settled today";
  }
}

/** Today's states in which the family is still asked: the hour may have passed, but they can still answer. */
const ASKING: DayState[] = ["FAMILY_ALERTED", "CENTRE_ALERTED"];

type Outcome = { kind: "thanks"; reply: FamilyReply } | { kind: "settled" } | { kind: "failed" };

export default function FamilyPage() {
  const [seniors, setSeniors] = useState<FamilySeniorOut[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [sending, setSending] = useState<{ id: number; reply: FamilyReply } | null>(null);
  const [outcomes, setOutcomes] = useState<Record<number, Outcome>>({});
  const [noticesKey, setNoticesKey] = useState(0);
  const clock = useCentreClock();

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      setSeniors(await apiFetch<FamilySeniorOut[]>("/api/family/seniors"));
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function answer(senior: FamilySeniorOut, escalationId: number, reply: FamilyReply) {
    setSending({ id: senior.senior_id, reply });
    let outcome: Outcome;
    try {
      await postJson<FamilyEscalationOut>(`/api/escalations/${escalationId}/family-reply`, { reply });
      outcome = { kind: "thanks", reply };
    } catch (err) {
      outcome = err instanceof ApiError && err.status === 409 ? { kind: "settled" } : { kind: "failed" };
    }
    setOutcomes((all) => ({ ...all, [senior.senior_id]: outcome }));
    setSending(null);
    if (outcome.kind !== "failed") {
      await load();
      setNoticesKey((k) => k + 1);
    }
  }

  let body: ReactNode;
  if (loadFailed && seniors === null) {
    body = <LoadFailed text="We cannot load today's news right now. Please try again in a minute" onRetry={load} />;
  } else if (seniors === null) {
    body = (
      <p className="loading" role="status">
        Loading today's news…
      </p>
    );
  } else if (seniors.length === 0) {
    body = (
      <EmptyState icon={<IconPerson />} title="No one is linked to your account yet">
        The centre will add your relative once they agree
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

  return (
    <MemberPage narrow>
      <MemberHead title="Family updates" sub="Their check-ins, day by day" />
      {body}
      <Notices reloadKey={noticesKey} />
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
  const today: FamilyDayOut | undefined = senior.days[senior.days.length - 1]; // none for a senior enrolled just now
  const openId = senior.open_escalation_id;
  const asking = openId !== null && today !== undefined && ASKING.includes(today.state);
  const toldCentre = senior.family_reply === "not_reached";
  const titleId = `senior-${senior.senior_id}`;
  const look = today ? LOOK[today.state] : NO_DAYS;
  const shown = [...new Map(senior.days.map((d) => [LOOK[d.state].word, LOOK[d.state]])).values()];

  return (
    <div className="member-stack">
      {asking && openId !== null && (
        <section className="ask-banner state-urgent" aria-label={`${senior.name} has not checked in today`}>
          <h2 className="ask-title">
            <IconPhone />
            <span>
              {toldCentre
                ? "You told us you could not reach them. The centre is following up"
                : `${senior.name} has not checked in today. Can you reach them?`}
            </span>
          </h2>
          <div className="ask-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={sending !== null}
              onClick={() => onAnswer(openId, "reached_ok")}
            >
              {sending === "reached_ok"
                ? "Sending…"
                : toldCentre
                  ? "I have reached them now, they're OK"
                  : "I reached them, they're OK"}
            </button>
            {!toldCentre && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={sending !== null}
                onClick={() => onAnswer(openId, "not_reached")}
              >
                {sending === "not_reached" ? "Sending…" : "I can't reach them"}
              </button>
            )}
          </div>
          {outcome?.kind === "failed" && (
            <p className="alert" role="alert">
              We could not send your answer. Please try again
            </p>
          )}
        </section>
      )}

      {outcome?.kind === "thanks" && outcome.reply === "reached_ok" && (
        <p className="member-done state-ok" role="status">
          <IconCheck />
          Thank you. We have told the centre
        </p>
      )}
      {outcome?.kind === "settled" && (
        <p className="alert" role="alert">
          This has already been settled
        </p>
      )}

      <section className="card family-card" aria-labelledby={titleId}>
        <h2 id={titleId} className="family-name">
          {senior.name}
        </h2>
        <p className={`today-state ${look.tint}`}>
          <look.icon />
          <span>{today ? todayWords(today) : "No check-ins yet"}</span>
        </p>

        {senior.days.length > 0 && (
          <div className="days">
            <h3 id={`${titleId}-days`} className="days-title">
              Last 14 days
            </h3>
            <ol className="day-strip" aria-labelledby={`${titleId}-days`}>
              {senior.days.map((d) => {
                const parts = dayParts(d.day);
                const cell = LOOK[d.state];
                return (
                  <li key={d.day} className={`day-cell ${cell.tint}`} title={`${parts.full}: ${cell.word}`}>
                    <span className="day-weekday">{parts.weekday}</span>
                    <span className="day-date">{parts.date}</span>
                    <cell.icon />
                    <span className="visually-hidden">
                      {" "}
                      {parts.full}: {cell.word}
                    </span>
                  </li>
                );
              })}
            </ol>
            <ul className="legend" aria-label="What the days mean">
              {shown.map((l) => (
                <li key={l.word} className="legend-item">
                  <span className={`legend-swatch ${l.tint}`}>
                    <l.icon />
                  </span>
                  {l.word}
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
  if (loadError != null) {
    body = <LoadFailed text="We cannot load the away dates right now. Please try again in a minute" onRetry={load} />;
  } else if (absences === null) {
    body = (
      <p className="loading" role="status">
        Loading the away dates…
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
            refusalWords={{ case_open: "Reply to today's missed check-in first" }}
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
              Add away dates
            </button>
          </div>
        )}
      </>
    );
  }

  return (
    <section className="card away-dates-card" aria-label={`Away dates for ${name}`}>
      <h2 className="away-dates-title">{named ? `Away dates for ${name}` : "Away dates"}</h2>
      {body}
    </section>
  );
}
