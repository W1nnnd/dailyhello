import { useEffect, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";

import { ApiError, apiFetch, postJson } from "../../api/client";
import type { DishTag, MealIn, MealKind, MealOptionsOut, MealOrderOut, StallOut } from "../../api/types";
import Keep, { Words } from "../../components/Keep";
import { Bowl, PageBand } from "../../components/pictures";
import { Key, localName, Translate, useI18n } from "../../i18n";
import { formatSgtTime } from "../../utils/time";
import { ConfirmWarnings, DishWarnings } from "./DietWarnings";
import { IconBack, IconNext, isMealKind, MEAL_WORD, money, SeniorPage, useStepFocus } from "./shared";

const TAG_WORD: Record<DishTag, Key> = {
  soft: "common.diet.tag_soft",
  less_oil_salt: "common.diet.tag_less_oil_salt",
  beef: "common.diet.tag_beef",
  pork: "common.diet.tag_pork",
};

function loadText(err: unknown, t: Translate): string {
  if (err instanceof ApiError && (err.status === 502 || err.error === "hawker_directory_unavailable"))
    return t("senior.meal.hawker_down");
  return t("senior.meal.load_failed");
}

function orderText(err: unknown, meal: MealKind, options: MealOptionsOut, t: Translate): string {
  const code = err instanceof ApiError ? err.error : "";
  const words = MEAL_WORD[meal];
  if (code === "order_closed")
    return t("senior.meal.closed", { meal: t(words.title), time: formatSgtTime(options.order_closes_at) });
  if (code === "credit_exceeded") return t("senior.meal.credit_exceeded");
  if (code === "already_ordered") return t("senior.meal.already_ordered", { meal: t(words.lower) });
  if (code === "centre_not_nearby") return t("senior.meal.centre_not_nearby");
  if (err instanceof ApiError && err.status === 502) return t("senior.meal.hawker_down");
  return t("senior.meal.order_failed");
}

function Tags({ tags }: { tags: DishTag[] }) {
  const { t } = useI18n();
  // In the order of TAG_WORD, whatever order the directory sends; a tag we have no words for is left out, never shown
  // as a code.
  const known = (Object.keys(TAG_WORD) as DishTag[]).filter((tag) => tags.includes(tag));
  if (known.length === 0) return null;
  return (
    <span className="tags">
      {known.map((tag) => (
        <span key={tag} className="tag">
          {t(TAG_WORD[tag])}
        </span>
      ))}
    </span>
  );
}

export default function MealPage() {
  const [params, setParams] = useSearchParams();
  const meal = params.get("meal");
  if (!isMealKind(meal)) return <Navigate to="/senior" replace />;
  return <MealSteps meal={meal} params={params} setParams={setParams} />;
}

interface StepsProps {
  meal: MealKind;
  params: URLSearchParams;
  setParams: ReturnType<typeof useSearchParams>[1];
}

/** Centre, then stall, then dish, then confirm: each step is one more query parameter, so Back is one less. */
function MealSteps({ meal, params, setParams }: StepsProps) {
  const navigate = useNavigate();
  const { t, tn, lang } = useI18n();
  const words = MEAL_WORD[meal];
  const mealLower = t(words.lower);
  const [options, setOptions] = useState<MealOptionsOut | null>(null);
  const [optionsError, setOptionsError] = useState<unknown>(null);
  const [stalls, setStalls] = useState<{ centre: string; list: StallOut[] } | null>(null);
  const [stallsError, setStallsError] = useState<unknown>(null);
  const [ordering, setOrdering] = useState(false);
  const [orderError, setOrderError] = useState<{ err: unknown } | null>(null); // worded when drawn, in the language then

  useEffect(() => {
    setOptions(null);
    setOptionsError(null);
    apiFetch<MealOptionsOut>(`/api/me/meal-options?meal=${meal}`).then(setOptions).catch(setOptionsError);
  }, [meal]);

  const centre = options?.centres.find((c) => c.id === params.get("centre")) ?? null;
  const centreId = centre?.id ?? null;

  useEffect(() => {
    if (!centreId) return;
    setStallsError(null);
    apiFetch<StallOut[]>(`/api/me/meal-options/${encodeURIComponent(centreId)}/stalls`)
      .then((list) => setStalls({ centre: centreId, list }))
      .catch(setStallsError);
  }, [centreId]);

  const stallList = stalls && stalls.centre === centreId ? stalls.list : null;
  const stall = centre && stallList ? (stallList.find((s) => s.id === params.get("stall")) ?? null) : null;
  const dish = stall ? (stall.dishes.find((d) => d.id === params.get("dish")) ?? null) : null;

  const stepKey = !centre
    ? "centres"
    : !stallList
      ? "stalls-loading"
      : !stall
        ? "stalls"
        : !dish
          ? "dishes"
          : "confirm";
  useStepFocus(stepKey, "step-title");

  function go(next: Record<string, string | null>) {
    const p = new URLSearchParams({ meal });
    for (const key of ["centre", "stall", "dish"]) {
      const value = key in next ? next[key] : params.get(key);
      if (value) p.set(key, value);
    }
    setOrderError(null);
    setParams(p);
  }

  function back() {
    if (dish) go({ dish: null });
    else if (stall) go({ stall: null, dish: null });
    else if (centre) go({ centre: null, stall: null, dish: null });
    else navigate("/senior");
  }

  async function order() {
    if (!dish || !options) return;
    setOrdering(true);
    setOrderError(null);
    try {
      const body: MealIn = { dish_id: dish.id, meal };
      const out = await postJson<MealOrderOut>("/api/me/meals", body);
      // The home says what was ordered in a line under Today, and the focus goes there (the button is gone).
      navigate("/senior", { state: { mealOrdered: { meal, dish: out.dish_name, dishZh: out.dish_name_zh } } });
    } catch (err) {
      setOrderError({ err });
      setOrdering(false);
    }
  }

  let step;
  if (optionsError) {
    step = (
      <p className="alert" role="alert">
        {loadText(optionsError, t)}
      </p>
    );
  } else if (!options) {
    step = (
      <p className="loading" role="status">
        {t("senior.meal.finding")}
      </p>
    );
  } else if (!centre) {
    step = (
      <section className="senior-step" aria-labelledby="step-title">
        <h2 id="step-title" tabIndex={-1}>
          {t("senior.meal.choose_centre")}
        </h2>
        <p className="hint">{t("senior.meal.snapshot")}</p>
        {options.centres.length === 0 ? (
          <p className="empty">{t("senior.meal.no_centres")}</p>
        ) : (
          <ul className="pick-list" aria-label={t("senior.meal.centres")}>
            {options.centres.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="pick-row"
                  onClick={() => go({ centre: c.id, stall: null, dish: null })}
                >
                  <span className="pick-text">
                    <span className="pick-title">{c.name}</span>
                    <span className="pick-meta">
                      <Keep text={t("senior.meal.distance", { metres: c.distance_m })} />
                    </span>
                  </span>
                  <IconNext />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  } else if (stallsError) {
    step = (
      <p className="alert" role="alert">
        {loadText(stallsError, t)}
      </p>
    );
  } else if (!stallList) {
    step = (
      <p className="loading" role="status">
        {t("senior.meal.loading_stalls")}
      </p>
    );
  } else if (!stall) {
    step = (
      <section className="senior-step" aria-labelledby="step-title">
        <div className="step-head">
          <h2 id="step-title" tabIndex={-1}>
            {t("senior.meal.choose_stall")}
          </h2>
          <p className="step-context">{t("senior.meal.at", { place: centre.name })}</p>
        </div>
        {stallList.length === 0 ? (
          <p className="empty">{t("senior.meal.no_stalls")}</p>
        ) : (
          <ul className="pick-list" aria-label={t("senior.meal.stalls")}>
            {stallList.map((s) => (
              <li key={s.id}>
                <button type="button" className="pick-row" onClick={() => go({ stall: s.id, dish: null })}>
                  <span className="pick-text">
                    <span className="pick-title">{localName(lang, s.name, s.name_zh)}</span>
                    <span className="pick-meta">
                      <Keep text={tn("senior.meal.dishes", s.dishes.length)} />
                    </span>
                  </span>
                  <IconNext />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  } else if (!dish) {
    step = (
      <section className="senior-step" aria-labelledby="step-title">
        <div className="step-head">
          <h2 id="step-title" tabIndex={-1}>
            {t("senior.meal.choose_dish", { meal: mealLower })}
          </h2>
          <p className="step-context">{t("senior.meal.at", { place: localName(lang, stall.name, stall.name_zh) })}</p>
        </div>
        {stall.dishes.length === 0 ? (
          <p className="empty">{t("senior.meal.no_dishes")}</p>
        ) : (
          // The stall's dishes in one card: the name, then its diet marks under it in one column; the price in its own
          // column at the right, in tabular figures, so the prices line up digit for digit.
          <ul className="pick-list pick-card" aria-label={t("senior.meal.dish_list")}>
            {stall.dishes.map((d) => (
              <li key={d.id}>
                <button type="button" className="pick-row dish-row" onClick={() => go({ dish: d.id })}>
                  <span className="pick-text">
                    <span className="pick-title">{localName(lang, d.name, d.name_zh)}</span>
                    <Tags tags={d.tags} />
                    <DishWarnings codes={d.diet_warnings} />
                  </span>
                  <span className="pick-price num">{money(d.price_cents)}</span>
                  <IconNext />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  } else {
    step = (
      <section className="senior-step" aria-labelledby="step-title">
        <h2 id="step-title" tabIndex={-1}>
          {t("senior.meal.check")}
        </h2>
        <div className="card confirm-card">
          <div className="confirm-line">
            <p className="confirm-title">{localName(lang, dish.name, dish.name_zh)}</p>
            <p className="confirm-price num">{money(dish.price_cents)}</p>
          </div>
          <p className="muted">
            {t("senior.meal.from", { stall: localName(lang, stall.name, stall.name_zh), centre: centre.name })}
          </p>
          <Tags tags={dish.tags} />
          <p className="confirm-when">
            {t("senior.meal.arrives", { start: words.arrives[0], end: words.arrives[1] })}
          </p>
        </div>
        <div className="senior-stack">
          <ConfirmWarnings codes={dish.diet_warnings} />
          {orderError && (
            <p className="alert by-words" role="alert">
              <Words text={orderText(orderError.err, meal, options, t)} />
            </p>
          )}
          <button type="button" className="btn btn-primary btn-block" disabled={ordering} onClick={order}>
            {ordering ? t("senior.meal.ordering") : t("senior.meal.order_this", { meal: mealLower })}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-block"
            disabled={ordering}
            onClick={() => go({ centre: null, stall: null, dish: null })}
          >
            {t("senior.meal.choose_another")}
          </button>
        </div>
      </section>
    );
  }

  return (
    <SeniorPage>
      <button type="button" className="btn btn-secondary btn-back" onClick={back}>
        <IconBack />
        {t("common.back")}
      </button>
      <PageBand
        tone="meal"
        title={t("senior.order_meal", { meal: mealLower })}
        lead={
          options && (
            <span className="band-figure">
              <Words text={t("senior.meal.credit", { amount: money(options.credit_left_cents) })} />
            </span>
          )
        }
        picture={<Bowl />}
      />
      {step}
    </SeniorPage>
  );
}
