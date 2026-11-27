import { useEffect, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";

import { ApiError, apiFetch, postJson } from "../../api/client";
import type { DishTag, MealIn, MealKind, MealOptionsOut, MealOrderOut, StallOut } from "../../api/types";
import { formatSgtTime } from "../../utils/time";
import { ConfirmWarnings, DishWarnings } from "./DietWarnings";
import { IconBack, IconNext, isMealKind, MEAL_WORD, money, SeniorPage, useStepFocus } from "./shared";

const TAG_WORD: Record<DishTag, string> = {
  soft: "Soft",
  less_oil_salt: "Less oil and salt",
  beef: "Has beef",
  pork: "Has pork",
};

const HAWKER_DOWN = "We cannot reach the food stalls right now. Please try again in a few minutes";

function loadText(err: unknown): string {
  if (err instanceof ApiError && (err.status === 502 || err.error === "hawker_directory_unavailable"))
    return HAWKER_DOWN;
  return "We cannot load the food stalls right now. Please try again";
}

function orderText(err: unknown, meal: MealKind, options: MealOptionsOut): string {
  const code = err instanceof ApiError ? err.error : "";
  if (code === "order_closed")
    return `${MEAL_WORD[meal].title} orders close at ${formatSgtTime(options.order_closes_at)}`;
  if (code === "credit_exceeded") return "This costs more than you have left this week";
  if (code === "already_ordered") return `You have already ordered ${MEAL_WORD[meal].lower} today`;
  if (code === "centre_not_nearby") return "Please choose one of the food centres near you";
  if (err instanceof ApiError && err.status === 502) return HAWKER_DOWN;
  return "We could not place your order. Please try again";
}

function Tags({ tags }: { tags: DishTag[] }) {
  // In the order of TAG_WORD, whatever order the directory sends; a tag we have no words for is left out, never shown
  // as a code.
  const known = (Object.keys(TAG_WORD) as DishTag[]).filter((t) => tags.includes(t));
  if (known.length === 0) return null;
  return (
    <span className="tags">
      {known.map((t) => (
        <span key={t} className="tag">
          {TAG_WORD[t]}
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
  const words = MEAL_WORD[meal];
  const [options, setOptions] = useState<MealOptionsOut | null>(null);
  const [optionsError, setOptionsError] = useState<unknown>(null);
  const [stalls, setStalls] = useState<{ centre: string; list: StallOut[] } | null>(null);
  const [stallsError, setStallsError] = useState<unknown>(null);
  const [ordering, setOrdering] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);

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
      navigate("/senior", { state: { mealOrdered: { meal, dish: out.dish_name } } });
    } catch (err) {
      setOrderError(orderText(err, meal, options));
      setOrdering(false);
    }
  }

  let step;
  if (optionsError) {
    step = (
      <p className="alert" role="alert">
        {loadText(optionsError)}
      </p>
    );
  } else if (!options) {
    step = (
      <p className="loading" role="status">
        Finding food centres near you…
      </p>
    );
  } else if (!centre) {
    step = (
      <section className="senior-step" aria-labelledby="step-title">
        <h2 id="step-title" tabIndex={-1}>
          Choose a food centre
        </h2>
        {options.centres.length === 0 ? (
          <p className="empty">No food centres are listed near you yet</p>
        ) : (
          <ul className="pick-list" aria-label="Food centres">
            {options.centres.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="pick-row"
                  onClick={() => go({ centre: c.id, stall: null, dish: null })}
                >
                  <span className="pick-text">
                    <span className="pick-title">{c.name}</span>
                    <span className="pick-meta">{c.distance_m} m away</span>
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
        {loadText(stallsError)}
      </p>
    );
  } else if (!stallList) {
    step = (
      <p className="loading" role="status">
        Loading the stalls…
      </p>
    );
  } else if (!stall) {
    step = (
      <section className="senior-step" aria-labelledby="step-title">
        <div className="step-head">
          <h2 id="step-title" tabIndex={-1}>
            Choose a stall
          </h2>
          <p className="step-context">At {centre.name}</p>
        </div>
        {stallList.length === 0 ? (
          <p className="empty">No stalls listed here yet</p>
        ) : (
          <ul className="pick-list" aria-label="Stalls">
            {stallList.map((s) => (
              <li key={s.id}>
                <button type="button" className="pick-row" onClick={() => go({ stall: s.id, dish: null })}>
                  <span className="pick-text">
                    <span className="pick-title">{s.name}</span>
                    <span className="pick-meta">{s.dishes.length === 1 ? "1 dish" : `${s.dishes.length} dishes`}</span>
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
            Choose your {words.lower}
          </h2>
          <p className="step-context">At {stall.name}</p>
        </div>
        {stall.dishes.length === 0 ? (
          <p className="empty">No dishes listed here yet</p>
        ) : (
          <ul className="pick-list" aria-label="Dishes">
            {stall.dishes.map((d) => (
              <li key={d.id}>
                <button type="button" className="pick-row" onClick={() => go({ dish: d.id })}>
                  <span className="pick-text">
                    <span className="pick-title">{d.name}</span>
                    <Tags tags={d.tags} />
                    <DishWarnings codes={d.diet_warnings} />
                  </span>
                  <span className="pick-price num">{money(d.price_cents)}</span>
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
          Check your order
        </h2>
        <div className="card confirm-card">
          <div className="confirm-line">
            <p className="confirm-title">{dish.name}</p>
            <p className="confirm-price num">{money(dish.price_cents)}</p>
          </div>
          <p className="muted">
            From {stall.name}, {centre.name}
          </p>
          <Tags tags={dish.tags} />
          <p className="confirm-when">
            Arrives between {words.arrives[0]} and {words.arrives[1]}
          </p>
        </div>
        <div className="senior-stack">
          <ConfirmWarnings codes={dish.diet_warnings} />
          {orderError && (
            <p className="alert" role="alert">
              {orderError}
            </p>
          )}
          <button type="button" className="btn btn-primary btn-block" disabled={ordering} onClick={order}>
            {ordering ? "Ordering…" : `Order this ${words.lower}`}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-block"
            disabled={ordering}
            onClick={() => go({ centre: null, stall: null, dish: null })}
          >
            Choose another
          </button>
        </div>
      </section>
    );
  }

  return (
    <SeniorPage>
      <button type="button" className="btn btn-secondary btn-back" onClick={back}>
        <IconBack />
        Back
      </button>
      <header className="senior-head">
        <h1>Order {words.lower}</h1>
        {options && <p className="credit">You have {money(options.credit_left_cents)} left this week</p>}
      </header>
      {step}
    </SeniorPage>
  );
}
