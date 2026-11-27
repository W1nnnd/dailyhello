import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { ApiError, apiFetch, postJson } from "../../api/client";
import type { Delivery, ItemOut, ItemRequestIn, ItemRequestOut } from "../../api/types";
import { IconBack, IconCheck, IconClock, IconMinus, IconNext, IconPlus, SeniorPage, useStepFocus } from "./shared";

/** In stock first; within each, the ones the senior can still ask for before the used-up ones. */
function ordered(items: ItemOut[]): ItemOut[] {
  const rank = (i: ItemOut) => (i.in_stock ? 0 : 2) + (i.allowance_left > 0 ? 0 : 1);
  return items
    .map((item, at) => ({ item, at }))
    .sort((a, b) => rank(a.item) - rank(b.item) || a.at - b.at)
    .map((x) => x.item);
}

function shareLine(item: ItemOut): string {
  if (item.allowance_left <= 0) return "You have had this month's share";
  if (!item.in_stock) return "None in stock now. You can join the queue";
  return `You can ask for ${item.allowance_left} more this month`;
}

function outcomeText(out: ItemRequestOut): string {
  if (out.status !== "allocated") return "We have none right now. You are in the queue";
  return out.delivery === "collect" ? "It is ready to collect at the centre" : "A volunteer will bring it";
}

function requestText(err: unknown): string {
  if (err instanceof ApiError && err.error === "over_monthly_limit") return "You have had this month's share of this";
  return "We could not send your request. Please try again";
}

export default function ItemsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<ItemOut[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [qty, setQty] = useState(1);
  const [delivery, setDelivery] = useState<Delivery>("deliver");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ItemRequestOut | null>(null);

  const load = useCallback(() => {
    setLoadFailed(false);
    apiFetch<ItemOut[]>("/api/me/items")
      .then(setItems)
      .catch(() => setLoadFailed(true));
  }, []);
  useEffect(load, [load]);

  const chosen = items?.find((i) => i.category === params.get("item") && i.allowance_left > 0) ?? null;

  const stepKey = outcome ? "outcome" : chosen ? "confirm" : items ? "list" : "loading";
  const acted = useStepFocus(stepKey, stepKey === "outcome" ? "outcome" : "step-title");

  function choose(item: ItemOut | null) {
    acted();
    setQty(1);
    setDelivery("deliver");
    setError(null);
    setParams(item ? { item: item.category } : {});
  }

  function back() {
    if (chosen) choose(null);
    else navigate("/senior");
  }

  async function ask() {
    if (!chosen) return;
    acted();
    setSending(true);
    setError(null);
    try {
      const body: ItemRequestIn = { category: chosen.category, qty, delivery };
      setOutcome(await postJson<ItemRequestOut>("/api/me/item-requests", body));
    } catch (err) {
      setError(requestText(err));
    } finally {
      setSending(false);
    }
  }

  if (outcome) {
    const allocated = outcome.status === "allocated";
    return (
      <SeniorPage>
        <header className="senior-head">
          <h1>Ask for items</h1>
        </header>
        <div className="senior-stack">
          <div
            id="outcome"
            className={`checked-in ${allocated ? "state-ok" : "state-waiting"}`}
            role="status"
            tabIndex={-1}
          >
            <span className="checked-in-icon">{allocated ? <IconCheck /> : <IconClock />}</span>
            <div className="checked-in-text">
              <p className="checked-in-title">
                You asked for {outcome.qty === 1 ? outcome.name : `${outcome.qty} of ${outcome.name}`}
              </p>
              <p>{outcomeText(outcome)}</p>
            </div>
          </div>
          <Link to="/senior" className="btn btn-primary btn-block">
            Back to my day
          </Link>
        </div>
      </SeniorPage>
    );
  }

  let body;
  if (loadFailed) {
    body = (
      <div className="senior-stack">
        <p className="alert" role="alert">
          We cannot load the items right now. Please try again in a minute
        </p>
        <button type="button" className="btn btn-secondary btn-block" onClick={load}>
          Try again
        </button>
      </div>
    );
  } else if (!items) {
    body = (
      <p className="loading" role="status">
        Loading the items…
      </p>
    );
  } else if (!chosen) {
    body =
      items.length === 0 ? (
        <p className="empty">No items are listed yet</p>
      ) : (
        <section className="senior-step" aria-labelledby="step-title">
          <h2 id="step-title" tabIndex={-1}>
            What would you like?
          </h2>
          <ul className="pick-list" aria-label="Items">
            {ordered(items).map((item) => {
              const used = item.allowance_left <= 0;
              return (
                <li key={item.category}>
                  <button type="button" className="pick-row" disabled={used} onClick={() => choose(item)}>
                    <span className="pick-text">
                      <span className="pick-title">{item.name}</span>
                      <span className="pick-meta">{shareLine(item)}</span>
                    </span>
                    {!used && <IconNext />}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      );
  } else {
    const max = chosen.allowance_left;
    body = (
      <section className="senior-step" aria-labelledby="step-title">
        <h2 id="step-title" tabIndex={-1}>
          Check your request
        </h2>
        <div className="card confirm-card confirm-request">
          <div className="step-head">
            <p className="confirm-title">{chosen.name}</p>
            {!chosen.in_stock && <p className="muted">None in stock now. You can join the queue</p>}
          </div>
          {max > 1 && (
            <div className="stepper-field">
              <span id="qty-label" className="field-label">
                How many?
              </span>
              <div className="stepper" role="group" aria-labelledby="qty-label">
                <button
                  type="button"
                  className="btn btn-secondary stepper-btn"
                  aria-label="One less"
                  disabled={qty <= 1}
                  onClick={() => setQty((q) => q - 1)}
                >
                  <IconMinus />
                  Less
                </button>
                <output className="stepper-value num" aria-live="polite">
                  {qty}
                </output>
                <button
                  type="button"
                  className="btn btn-secondary stepper-btn"
                  aria-label="One more"
                  disabled={qty >= max}
                  onClick={() => setQty((q) => q + 1)}
                >
                  <IconPlus />
                  More
                </button>
              </div>
            </div>
          )}
          <fieldset className="choice-field">
            <legend className="field-label">How would you like to get it?</legend>
            <div className="choices">
              {(
                [
                  ["deliver", "Bring it to me"],
                  ["collect", "I will collect it"],
                ] as [Delivery, string][]
              ).map(([value, label]) => (
                <label key={value} className="choice">
                  <input
                    type="radio"
                    name="delivery"
                    value={value}
                    checked={delivery === value}
                    onChange={() => setDelivery(value)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <div className="senior-stack">
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
          <button type="button" className="btn btn-primary btn-block" disabled={sending} onClick={ask}>
            {sending ? "Sending…" : "Ask for this"}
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
        <h1>Ask for items</h1>
        <p className="sub">Things people have given to the centre, for you to ask for</p>
      </header>
      {body}
    </SeniorPage>
  );
}
