import { ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

import { ApiError, apiFetch, postJson } from "../../api/client";
import type { AbsenceOut, CheckinOut, MealKind, MealOptionsOut, Mood, SeniorGoodsOut, SeniorMealOut, SeniorTodayOut } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import Keep, { Words } from "../../components/Keep";
import { BlockSunrise, Bowl, PageBand, ProvisionBag, Suitcase } from "../../components/pictures";
import { categoryName, Key, localName, useI18n } from "../../i18n";
import { formatSgtTime, sgtDate, sgtLocalToIso } from "../../utils/time";
import { absencesPath, todayOn } from "../awayDates";
import { AWAY_DONE_ID, awayCardId, AwayStatus } from "./AwayStatus";
import {
  CentreClock,
  CheckMark,
  greetingFor,
  IconBowl,
  IconBox,
  IconCheck,
  IconClock,
  IconPerson,
  IconSunrise,
  MEAL_WORD,
  motionAllowed,
  SeniorPage,
  ServiceTile,
  timeOfDayFor,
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

const MEAL_STATE: Record<string, [Key, string]> = {
  placed: ["senior.home.state_placed", "state-waiting"],
  delivered: ["senior.home.state_delivered", "state-ok"],
  failed: ["senior.home.state_failed", "state-centre"],
};

type I18n = ReturnType<typeof useI18n>;

/** The greeting with the senior's name kept whole on its line ("Good morning, / Tan Ah Mei", never "Hello, Tan /
 *  Ah Mei"): the name is an inline span that does not wrap, as long as the whole name fits the title's width; a name
 *  wider than that (a long name on a phone with large text) wraps as before rather than being cut off by the band.
 *  The span's `display: inline` is the browser's own value, written out because the tests' jsdom has no stylesheet
 *  and would otherwise read a space before the name into the heading's accessible name (an inline-block would do the
 *  same in Chrome, in Chinese). */
function Greeting({ text, name }: { text: string; name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    const span = ref.current;
    const title = span?.closest("h1");
    if (!span || !title || typeof ResizeObserver === "undefined") return; // jsdom and very old browsers: keep it whole
    const measure = document.createElement("canvas").getContext("2d");
    if (!measure) return;
    const check = () => {
      measure.font = getComputedStyle(title).font;
      setFits(measure.measureText(name).width <= title.clientWidth);
    };
    const watch = new ResizeObserver(check); // the title's width follows the screen and the reader's text size
    watch.observe(title);
    return () => watch.disconnect();
  }, [name]);
  const at = name ? text.indexOf(name) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <span ref={ref} className={fits ? "nobreak" : undefined} style={{ display: "inline" }}>
        {name}
      </span>
      {text.slice(at + name.length)}
    </>
  );
}

/** What the home's band says under the greeting: the question (lead) or the check-in (status); whether the sun waits. */
type BandWords = { lead?: ReactNode; status?: ReactNode; waiting?: boolean };

/** What the senior's last action on the day did, in words under Today (kept as data so a switch of language rewrites it). */
type TodayNote = { kind: "ordered"; meal: MealKind; dish: string; dishZh?: string | null } | { kind: "cancelled"; meal: MealKind };

/** "Cooking oil (2 L) is ready to collect at the centre"; "A volunteer will bring Rice (5 kg bag)". The category is named in
 *  the reader's language by its code. */
function goodsLine(g: SeniorGoodsOut, { t, tn, lang }: I18n): string {
  const name = categoryName(lang, g.category, g.category_name);
  const what = g.qty === 1 ? name : `${name} × ${g.qty}`;
  if (g.delivery === "collect") return tn("senior.home.goods_collect", g.qty, { what });
  return t("senior.home.goods_bring", { what });
}

export default function SeniorHome() {
  const i18n = useI18n();
  const { t, lang } = i18n;
  const { user } = useAuth();
  const location = useLocation();
  const clock = useCentreClock();
  const [day, setDay] = useState<SeniorTodayOut | null>(null);
  const [absences, setAbsences] = useState<AbsenceOut[] | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [removed, setRemoved] = useState(false);
  // Where the focus goes once the page has drawn: the period just saved on the away step, the line saying a meal
  // was just ordered, or the card or line that an action here has just changed.
  const arrived = location.state as {
    awaySaved?: number;
    mealOrdered?: { meal: MealKind; dish: string; dishZh?: string | null };
  } | null;
  const saved = arrived?.awaySaved;
  // What the senior's last action on the day did, in words under Today: stays until the next action.
  const [todayNote, setTodayNote] = useState<TodayNote | null>(
    arrived?.mealOrdered
      ? { kind: "ordered", ...arrived.mealOrdered }
      : null,
  );
  const [focusTo, setFocusTo] = useState<string | null>(
    saved ? awayCardId(saved) : arrived?.mealOrdered ? TODAY_NOTE_ID : null,
  );
  const [cutoffs, setCutoffs] = useState<Cutoffs | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [sending, setSending] = useState<Mood | null>(null);
  const [checkinFailed, setCheckinFailed] = useState(false);
  const [cancelling, setCancelling] = useState<number | null>(null);
  const [cancelError, setCancelError] = useState<{ id: number; late: boolean } | null>(null);
  // The band answers a check-in made here once (the sun rises, the tick is drawn): never on a reload, never when the
  // reader has asked for less motion.
  const [answered, setAnswered] = useState(false);

  // A tab can return while a check-in, cancellation or refresh is in flight. Keep
  // only the newest read of each resource so an older day cannot undo an action.
  const latest = useRef({ day: 0, absences: 0, cutoffs: 0 });
  const loadDay = useCallback(async () => {
    const id = ++latest.current.day;
    const next = await apiFetch<SeniorTodayOut>("/api/me/today");
    if (id === latest.current.day) setDay(next);
  }, []);

  const seniorId = user?.id;
  const loadAbsences = useCallback(async () => {
    if (seniorId === undefined) return;
    const id = ++latest.current.absences;
    const next = await apiFetch<AbsenceOut[]>(absencesPath(seniorId));
    if (id === latest.current.absences) setAbsences(next);
  }, [seniorId]);

  const loadAll = useCallback(() => {
    if (clock === undefined) return;
    const id = ++latest.current.cutoffs;
    setLoadFailed(false);
    Promise.all([loadDay(), loadCutoffs(clock), loadAbsences()])
      .then(([, times]) => {
        if (id === latest.current.cutoffs) setCutoffs(times);
      })
      .catch(() => {
        if (id === latest.current.cutoffs) setLoadFailed(true);
      });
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
      setAnswered(motionAllowed());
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
      setTodayNote({ kind: "cancelled", meal: order.meal });
      setFocusTo(TODAY_NOTE_ID); // the row and its button are gone
    } catch (err) {
      setCancelError({ id: order.id, late: err instanceof ApiError && err.error === "order_closed" });
    } finally {
      setCancelling(null);
    }
  }

  const name = user?.name ?? "";

  /** The home's band: the greeting as the page's h1 under the sky of the centre's time of day, with the block scene.
   *  Before the check-in the sun waits low and the band asks the question; after it the band says so, with a tick. */
  const band = (title: string, { lead, status, waiting = false }: BandWords = {}) => {
    const time = timeOfDayFor(clock ?? null);
    const hooks = ["home-band", waiting && "is-waiting", answered && "is-answering"];
    return (
      <PageBand
        tone={time}
        title={<Greeting text={title} name={name} />}
        lead={lead}
        picture={<BlockSunrise time={time} />}
        className={hooks.filter(Boolean).join(" ")}
      >
        {status}
      </PageBand>
    );
  };

  if (loadFailed) {
    return (
      <SeniorPage>
        {band(t("senior.greeting.hello", { name }))}
        <div className="senior-stack">
          <p className="alert" role="alert">
            {t("senior.home.load_failed")}
          </p>
          <button type="button" className="btn btn-secondary btn-block" onClick={loadAll}>
            {t("common.try_again")}
          </button>
        </div>
      </SeniorPage>
    );
  }

  if (!ready) {
    return (
      <SeniorPage>
        <p className="loading" role="status">
          {t("senior.home.loading")}
        </p>
      </SeniorPage>
    );
  }

  const greeting = greetingFor(clock, name, t);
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
    <section className="away-offer" aria-label={t("common.away.title")}>
      <p className="away-lead">{t("senior.home.away_lead")}</p>
      <ServiceTile to="/senior/away" service="away" picture={<Suitcase />}>
        {t("senior.away.title")}
      </ServiceTile>
      {awayCards(false)}
    </section>
  );

  if (!day.checked_in_at && !awayToday) {
    return (
      <SeniorPage>
        {band(greeting, {
          waiting: true,
          lead: (
            <span id="checkin-question">
              <Words text={t("senior.home.question")} />
            </span>
          ),
        })}
        <div className="senior-stack" role="group" aria-labelledby="checkin-question">
          {checkinFailed && (
            <p className="alert" role="alert">
              {t("senior.home.checkin_failed")}
            </p>
          )}
          <button
            type="button"
            className={`btn ${primary} btn-block btn-hero`}
            disabled={sending !== null}
            onClick={() => checkIn("good")}
          >
            <IconSunrise />
            <span>{t(sending === "good" ? "senior.home.checking_in" : "senior.home.im_ok")}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-block btn-answer"
            disabled={sending !== null}
            onClick={() => checkIn("not_good")}
          >
            {t(sending === "not_good" ? "senior.home.checking_in" : "senior.home.not_well")}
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

  // The check-in, said on the band: the tick and the time, and when the senior is unwell, what happens next.
  const checkedIn = day.checked_in_at && (
    <div id={CHECKED_IN_ID} className="checked-in checked-in-band" role="status" tabIndex={-1}>
      <CheckMark />
      <div className="checked-in-text">
        <p className="checked-in-title">
          {/* the English has a no-break space: "at 08:03" wraps as one, so the time never sits alone on a line */}
          <Words text={t("senior.home.checked_in_at", { time: formatSgtTime(day.checked_in_at) })} />
        </p>
        {day.mood === "not_good" && (
          <>
            <p>
              <Words text={t("senior.home.told_centre")} />
            </p>
            <p className="checked-in-help">
              <Words text={t("senior.home.call_995")} />
            </p>
          </>
        )}
      </div>
    </div>
  );

  return (
    <SeniorPage>
      {band(greeting, { status: checkedIn || undefined })}
      {awayCards(true)}

      <div className="senior-stack">
        {nextMeal ? (
          <ServiceTile to={`/senior/meal?meal=${nextMeal}`} service="meal" picture={<Bowl />}>
            {t("senior.order_meal", { meal: t(MEAL_WORD[nextMeal].lower) })}
          </ServiceTile>
        ) : (
          <p className="senior-note">
            <IconClock />
            {t(anyOpen ? "senior.home.meals_ordered" : "senior.home.orders_closed")}
          </p>
        )}
        <ServiceTile to="/senior/items" service="goods" picture={<ProvisionBag />}>
          {t("senior.items.title")}
        </ServiceTile>
      </div>
      {awayOffer}

      <section className="today" aria-labelledby="today-title">
        <h2 id="today-title">{t("senior.home.today")}</h2>
        {todayNote && (
          <p id={TODAY_NOTE_ID} className="done-line" role="status" tabIndex={-1}>
            <IconCheck />
            {todayNote.kind === "ordered"
              ? t("senior.home.ordered_note", { meal: t(MEAL_WORD[todayNote.meal].title), dish: localName(lang, todayNote.dish, todayNote.dishZh) })
              : t("senior.home.cancelled_note", { meal: t(MEAL_WORD[todayNote.meal].lower) })}
          </p>
        )}
        {nothingPlanned ? (
          <p className="empty">{t("senior.home.nothing_planned")}</p>
        ) : (
          <ul className="today-list">
            {day.meals.map((m) => {
              const [label, tint] = MEAL_STATE[m.status] ?? [null, "state-away"];
              const dish = localName(lang, m.dish_name, m.dish_name_zh);
              const meal = t(MEAL_WORD[m.meal].title);
              const canCancel = m.status === "placed" && isOpen(m.meal);
              return (
                <li key={`meal-${m.id}`} className="today-row">
                  <span className="today-icon">
                    <IconBowl />
                  </span>
                  <div className="today-body">
                    <p>
                      {m.window_start && m.window_end
                        ? t("senior.home.meal_window", {
                            meal,
                            dish,
                            start: formatSgtTime(m.window_start),
                            end: formatSgtTime(m.window_end),
                          })
                        : t("senior.home.meal_today", { meal, dish })}
                    </p>
                    <span className={`badge ${tint}`}>{label ? t(label) : m.status}</span>
                    {cancelError?.id === m.id && (
                      <p className="alert" role="alert">
                        {t(cancelError.late ? "senior.home.cancel_late" : "senior.home.cancel_failed")}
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
                      {t(cancelling === m.id ? "senior.home.cancelling" : "senior.home.cancel")}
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
                    {v.window_start && v.window_end
                      ? t("senior.home.visit_window", {
                          name: v.volunteer_first_name,
                          start: formatSgtTime(v.window_start),
                          end: formatSgtTime(v.window_end),
                        })
                      : t("senior.home.visit_today", { name: v.volunteer_first_name })}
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
                    <Keep text={goodsLine(g, i18n)} />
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
