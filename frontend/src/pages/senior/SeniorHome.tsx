import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { ApiError, apiFetch, postJson } from "../../api/client";
import type { AbsenceOut, CheckinOut, MealKind, MealOptionsOut, Mood, SeniorGoodsOut, SeniorMealOut, SeniorTodayOut } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { formatSgtTime, sgtDate, sgtLocalToIso } from "../../utils/time";
import { absencesPath, todayOn } from "../awayDates";
import { AWAY_DONE_ID, awayCardId, AwayStatus } from "./AwayStatus";
import {
  CentreClock,
  greetingFor,
  IconBowl,
  IconBox,
  IconCheck,
  IconClock,
  IconPerson,
  MEAL_WORD,
  SeniorPage,
  useCentreClock,
} from "./shared";

const MEALS: MealKind[] = ["lunch", "dinner"];
const CHECKED_IN_ID = "checked-in";
const TODAY_NOTE_ID = "today-note";
const FIXED_CUTOFF: Record<MealKind, string> = { lunch: "10:30", dinner: "15:30" };

type Cutoffs = Record<MealKind, number>;

/** When each meal's orders close today. The server says; if it cannot be asked, the fixed times on its date. */
async function loadCutoffs(clock: CentreClock | null): Promise<Cutoffs> {
  const today = sgtDate(new Date(clock ? clock.now() : Date.now()).toISOString());
  const entries = await Promise.all(
    MEALS.map((meal) =>
      apiFetch<MealOptionsOut>(`/api/me/meal-options?meal=${meal}`)
        .then((o) => Date.parse(o.order_closes_at))
        .catch(() => Date.parse(sgtLocalToIso(`${today}T${FIXED_CUTOFF[meal]}`))),
    ),
  );
  return { lunch: entries[0], dinner: entries[1] };
}

function between(start: string | null, end: string | null): string {
  return start && end ? `between ${formatSgtTime(start)} and ${formatSgtTime(end)}` : "today";
}

const MEAL_STATE: Record<string, [string, string]> = {
  placed: ["Ordered", "state-waiting"],
  delivered: ["Delivered", "state-ok"],
  failed: ["Not delivered", "state-centre"],
};

/** "Cooking oil (2 L) is ready to collect at the centre"; "A volunteer will bring Rice (5 kg bag)". */
function goodsLine(g: SeniorGoodsOut): string {
  const what = g.qty === 1 ? g.category_name : `${g.category_name} × ${g.qty}`;
  if (g.delivery === "collect") return `${what} ${g.qty === 1 ? "is" : "are"} ready to collect at the centre`;
  return `A volunteer will bring ${what}`;
}

export default function SeniorHome() {
  const { user } = useAuth();
  const location = useLocation();
  const clock = useCentreClock();
  const [day, setDay] = useState<SeniorTodayOut | null>(null);
  const [absences, setAbsences] = useState<AbsenceOut[] | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [removed, setRemoved] = useState(false);
  // Where the focus goes once the page has drawn: the period just saved on the away step, the line saying a meal
  // was just ordered, or the card or line that an action here has just changed.
  const arrived = location.state as { awaySaved?: number; mealOrdered?: { meal: MealKind; dish: string } } | null;
  const saved = arrived?.awaySaved;
  // What the senior's last action on the day did, in words under Today: stays until the next action.
  const [todayNote, setTodayNote] = useState<string | null>(
    arrived?.mealOrdered ? `${MEAL_WORD[arrived.mealOrdered.meal].title} ordered: ${arrived.mealOrdered.dish}` : null,
  );
  const [focusTo, setFocusTo] = useState<string | null>(
    saved ? awayCardId(saved) : arrived?.mealOrdered ? TODAY_NOTE_ID : null,
  );
  const [cutoffs, setCutoffs] = useState<Cutoffs | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [sending, setSending] = useState<Mood | null>(null);
  const [checkinFailed, setCheckinFailed] = useState(false);
  const [cancelling, setCancelling] = useState<number | null>(null);
  const [cancelError, setCancelError] = useState<{ id: number; text: string } | null>(null);

  const loadDay = useCallback(async () => {
    setDay(await apiFetch<SeniorTodayOut>("/api/me/today"));
  }, []);

  const seniorId = user?.id;
  const loadAbsences = useCallback(async () => {
    if (seniorId !== undefined) setAbsences(await apiFetch<AbsenceOut[]>(absencesPath(seniorId)));
  }, [seniorId]);

  const loadAll = useCallback(() => {
    if (clock === undefined) return;
    setLoadFailed(false);
    Promise.all([loadDay(), loadCutoffs(clock).then(setCutoffs), loadAbsences()]).catch(() => setLoadFailed(true));
  }, [clock, loadDay, loadAbsences]);

  useEffect(loadAll, [loadAll]);

  const ready = clock !== undefined && day !== null && cutoffs !== null && absences !== null;
  useEffect(() => {
    if (!ready || focusTo === null) return;
    document.getElementById(focusTo)?.focus();
    setFocusTo(null);
  }, [ready, focusTo, absences, confirming, removed, day, todayNote]);

  function confirm(id: number | null, focusAfter?: string) {
    setConfirming(id);
    setRemoved(false);
    if (focusAfter) setFocusTo(focusAfter);
  }

  async function awayChanged(focusAfter: string) {
    await loadAbsences();
    setConfirming(null);
    setRemoved(focusAfter === AWAY_DONE_ID);
    setFocusTo(focusAfter);
  }

  async function checkIn(chosen: Mood) {
    setSending(chosen);
    setCheckinFailed(false);
    try {
      await postJson<CheckinOut>("/api/me/checkin", { mood: chosen });
      await loadDay();
      setFocusTo(CHECKED_IN_ID); // the buttons are gone: the focus goes to the line that says so
    } catch {
      setCheckinFailed(true);
    } finally {
      setSending(null);
    }
  }

  async function cancel(order: SeniorMealOut) {
    setCancelling(order.id);
    setCancelError(null);
    setTodayNote(null);
    try {
      await postJson(`/api/meals/${order.id}/cancel`, {});
      await loadDay();
      setTodayNote(`Your ${MEAL_WORD[order.meal].lower} order is cancelled`);
      setFocusTo(TODAY_NOTE_ID); // the row and its button are gone
    } catch (err) {
      const text =
        err instanceof ApiError && err.error === "order_closed"
          ? "It is too late to cancel this order"
          : "We could not cancel this order. Please try again";
      setCancelError({ id: order.id, text });
    } finally {
      setCancelling(null);
    }
  }

  const name = user?.name ?? "";

  if (loadFailed) {
    return (
      <SeniorPage>
        <header className="senior-head">
          <h1 className="hello">Hello, {name}</h1>
        </header>
        <div className="senior-stack">
          <p className="alert" role="alert">
            We cannot load your day right now. Please try again in a minute
          </p>
          <button type="button" className="btn btn-secondary btn-block" onClick={loadAll}>
            Try again
          </button>
        </div>
      </SeniorPage>
    );
  }

  if (!ready) {
    return (
      <SeniorPage>
        <p className="loading" role="status">
          Loading your day…
        </p>
      </SeniorPage>
    );
  }

  const greeting = `${greetingFor(clock)}, ${name}`;
  const today = todayOn(clock);
  const awayToday = absences.some((a) => a.in_progress);
  // While a removal or "I am back" is being asked about, its "Yes" is the screen's one primary button.
  const primary = confirming === null ? "btn-primary" : "btn-secondary";
  // The period in progress is today's status, at the top; the ones still to come follow the actions.
  const awayCards = (now: boolean) => (
    <AwayStatus
      seniorId={user?.id ?? 0}
      absences={absences.filter((a) => a.in_progress === now)}
      today={today}
      confirming={confirming}
      onConfirm={confirm}
      onChanged={awayChanged}
      removed={!now && removed}
    />
  );
  // "I will be away" is not an answer to the question above it: it sits apart, a block down, under its own lead-in,
  // with the periods still to come. It stays while the senior is away, so a later trip can be added.
  const awayOffer = (
    <section className="away-offer" aria-label="Away dates">
      <p className="away-lead">Going away for a day or more?</p>
      <Link to="/senior/away" className="btn btn-secondary btn-block">
        I will be away
      </Link>
      {awayCards(false)}
    </section>
  );

  if (!day.checked_in_at && !awayToday) {
    return (
      <SeniorPage>
        <header className="senior-head">
          <h1 className="hello">{greeting}</h1>
          <p id="checkin-question" className="sub">
            How are you today?
          </p>
        </header>
        <div className="senior-stack" role="group" aria-labelledby="checkin-question">
          {checkinFailed && (
            <p className="alert" role="alert">
              We could not check you in. Please try again
            </p>
          )}
          <button
            type="button"
            className={`btn ${primary} btn-block btn-hero`}
            disabled={sending !== null}
            onClick={() => checkIn("good")}
          >
            {sending === "good" ? "Checking you in…" : "I'm OK"}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-block"
            disabled={sending !== null}
            onClick={() => checkIn("not_good")}
          >
            {sending === "not_good" ? "Checking you in…" : "I don't feel well"}
          </button>
        </div>
        {awayOffer}
      </SeniorPage>
    );
  }

  // Without the centre's clock nothing is shown as closed: the browser's clock may be hours off the demo clock,
  // so the meal action stays and the server refuses a late order with its own message.
  const isOpen = (meal: MealKind) => !clock || clock.now() < cutoffs[meal];
  const ordered = (meal: MealKind) => day.meals.some((m) => m.meal === meal);
  const nextMeal = MEALS.find((meal) => isOpen(meal) && !ordered(meal));
  const anyOpen = MEALS.some(isOpen);
  const nothingPlanned = day.meals.length === 0 && day.visits.length === 0 && day.goods.length === 0;

  return (
    <SeniorPage>
      <header className="senior-head">
        <h1 className="hello">{greeting}</h1>
      </header>

      {day.checked_in_at && (
        <div id={CHECKED_IN_ID} className="checked-in state-ok" role="status" tabIndex={-1}>
          <span className="checked-in-icon">
            <IconCheck />
          </span>
          <div className="checked-in-text">
            <p className="checked-in-title">
              {/* a no-break space: "at 08:03" wraps as one, so the time never sits alone on a line */}
              You checked in at{"\u00A0"}
              {formatSgtTime(day.checked_in_at)}
            </p>
            {day.mood === "not_good" && (
              <>
                <p>We have told the centre. Someone will call you today</p>
                <p>If you need help now, call 995</p>
              </>
            )}
          </div>
        </div>
      )}
      {awayCards(true)}

      <div className="senior-stack">
        {nextMeal ? (
          <Link to={`/senior/meal?meal=${nextMeal}`} className={`btn ${primary} btn-block`}>
            Order {MEAL_WORD[nextMeal].lower}
          </Link>
        ) : (
          <p className="senior-note">
            <IconClock />
            {anyOpen ? "Your meals for today are ordered" : "Meal orders are closed for today"}
          </p>
        )}
        <Link to="/senior/items" className="btn btn-secondary btn-block">
          Ask for items
        </Link>
      </div>
      {awayOffer}

      <section className="today" aria-labelledby="today-title">
        <h2 id="today-title">Today</h2>
        {todayNote && (
          <p id={TODAY_NOTE_ID} className="done-line" role="status" tabIndex={-1}>
            <IconCheck />
            {todayNote}
          </p>
        )}
        {nothingPlanned ? (
          <p className="empty">Nothing is planned for today</p>
        ) : (
          <ul className="today-list">
            {day.meals.map((m) => {
              const [label, tint] = MEAL_STATE[m.status] ?? [m.status, "state-away"];
              const canCancel = m.status === "placed" && isOpen(m.meal);
              return (
                <li key={`meal-${m.id}`} className="today-row">
                  <span className="today-icon">
                    <IconBowl />
                  </span>
                  <div className="today-body">
                    <p>
                      {MEAL_WORD[m.meal].title}: {m.dish_name}, {between(m.window_start, m.window_end)}
                    </p>
                    <span className={`badge ${tint}`}>{label}</span>
                    {cancelError?.id === m.id && (
                      <p className="alert" role="alert">
                        {cancelError.text}
                      </p>
                    )}
                  </div>
                  {canCancel && (
                    <button
                      type="button"
                      className="btn btn-secondary today-action"
                      disabled={cancelling === m.id}
                      onClick={() => cancel(m)}
                    >
                      {cancelling === m.id ? "Cancelling…" : "Cancel order"}
                    </button>
                  )}
                </li>
              );
            })}
            {day.visits.map((v, i) => (
              <li key={`visit-${i}`} className="today-row">
                <span className="today-icon">
                  <IconPerson />
                </span>
                <div className="today-body">
                  <p>
                    {v.volunteer_first_name} will visit {between(v.window_start, v.window_end)}
                  </p>
                </div>
              </li>
            ))}
            {day.goods.map((g, i) => (
              <li key={`goods-${i}`} className="today-row">
                <span className="today-icon">
                  <IconBox />
                </span>
                <div className="today-body">
                  <p>
                    {goodsLine(g)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </SeniorPage>
  );
}
