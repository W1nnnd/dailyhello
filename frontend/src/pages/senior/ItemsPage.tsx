import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { ApiError, apiFetch, postJson } from "../../api/client";
import type { Delivery, ItemOut, ItemRequestIn, ItemRequestOut } from "../../api/types";
import Keep, { Words } from "../../components/Keep";
import { CategoryPicture, PageBand, ProvisionBag } from "../../components/pictures";
import { categoryName, Key, Translate, useI18n } from "../../i18n";
import { IconBack, IconCheck, IconClock, IconMinus, IconNext, IconPlus, SeniorPage, useStepFocus } from "./shared";

/** In stock first; within each, the ones the senior can still ask for before the used-up ones. */
function ordered(items: ItemOut[]): ItemOut[] {
  const rank = (i: ItemOut) => (i.in_stock ? 0 : 2) + (i.allowance_left > 0 ? 0 : 1);
  return items
    .map((item, at) => ({ item, at }))
    .sort((a, b) => rank(a.item) - rank(b.item) || a.at - b.at)
    .map((x) => x.item);
}

function shareLine(item: ItemOut, t: Translate): string {
  if (item.allowance_left <= 0) return t("senior.items.used");
  if (!item.in_stock) return t("senior.items.none_in_stock");
  return t("senior.items.left", { left: item.allowance_left });
}

function outcomeText(out: ItemRequestOut, t: Translate): string {
  if (out.status !== "allocated") return t("senior.items.queued");
  return t(out.delivery === "collect" ? "senior.items.ready_collect" : "senior.items.will_bring");
}

function requestText(err: unknown, t: Translate): string {
  if (err instanceof ApiError && err.error === "over_monthly_limit") return t("senior.items.over_limit");
  return t("senior.items.send_failed");
}

const DELIVERY_WORD: [Delivery, Key][] = [
  ["deliver", "senior.items.deliver"],
  ["collect", "senior.items.collect"],
];

export default function ItemsPage() {
  const navigate = useNavigate();
  const { t, tn, lang } = useI18n();
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<ItemOut[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [qty, setQty] = useState(1);
  const [delivery, setDelivery] = useState<Delivery>("deliver");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ err: unknown } | null>(null); // worded when drawn, in the language then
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
  useStepFocus(stepKey, stepKey === "outcome" ? "outcome" : "step-title");

  function choose(item: ItemOut | null) {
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
    setSending(true);
    setError(null);
    try {
      const body: ItemRequestIn = { category: chosen.category, qty, delivery };
      setOutcome(await postJson<ItemRequestOut>("/api/me/item-requests", body));
    } catch (err) {
      setError({ err });
    } finally {
      setSending(false);
    }
  }

  if (outcome) {
    const allocated = outcome.status === "allocated";
    return (
      <SeniorPage>
        <PageBand tone="goods" title={t("senior.items.title")} picture={<ProvisionBag />} />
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
                <Keep text={tn("senior.items.asked", outcome.qty, { name: categoryName(lang, outcome.category, outcome.name) })} />
              </p>
              <p>{outcomeText(outcome, t)}</p>
            </div>
          </div>
          <Link to="/senior" className="btn btn-primary btn-block">
            {t("senior.items.back_home")}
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
          {t("senior.items.load_failed")}
        </p>
        <button type="button" className="btn btn-secondary btn-block" onClick={load}>
          {t("common.try_again")}
        </button>
      </div>
    );
  } else if (!items) {
    body = (
      <p className="loading" role="status">
        {t("senior.items.loading")}
      </p>
    );
  } else if (!chosen) {
    body =
      items.length === 0 ? (
        <p className="empty">{t("senior.items.empty")}</p>
      ) : (
        <section className="senior-step" aria-labelledby="step-title">
          <h2 id="step-title" tabIndex={-1}>
            {t("senior.items.what")}
          </h2>
          <ul className="pick-list" aria-label={t("senior.items.list")}>
            {ordered(items).map((item) => {
              const used = item.allowance_left <= 0;
              return (
                <li key={item.category}>
                  <button type="button" className="pick-row item-row" disabled={used} onClick={() => choose(item)}>
                    <CategoryPicture code={item.category} className="pick-picture" />
                    <span className="pick-text">
                      <span className="pick-title">
                        <Keep text={categoryName(lang, item.category, item.name)} />
                      </span>
                      <span className="pick-meta">
                        <Words text={shareLine(item, t)} />
                      </span>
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
          {t("senior.items.check")}
        </h2>
        <div className="card confirm-card confirm-request">
          <div className="confirm-item">
            <CategoryPicture code={chosen.category} className="confirm-picture" />
            <div className="step-head">
              <p className="confirm-title">
                <Keep text={categoryName(lang, chosen.category, chosen.name)} />
              </p>
              {!chosen.in_stock && <p className="muted">{t("senior.items.none_in_stock")}</p>}
            </div>
          </div>
          {max > 1 && (
            <div className="stepper-field">
              <span id="qty-label" className="field-label">
                {t("senior.items.how_many")}
              </span>
              <div className="stepper" role="group" aria-labelledby="qty-label">
                <button
                  type="button"
                  className="btn btn-secondary stepper-btn"
                  aria-label={t("senior.items.one_less")}
                  disabled={qty <= 1}
                  onClick={() => setQty((q) => q - 1)}
                >
                  <IconMinus />
                  {t("senior.items.less")}
                </button>
                <output className="stepper-value num" aria-live="polite">
                  {qty}
                </output>
                <button
                  type="button"
                  className="btn btn-secondary stepper-btn"
                  aria-label={t("senior.items.one_more")}
                  disabled={qty >= max}
                  onClick={() => setQty((q) => q + 1)}
                >
                  <IconPlus />
                  {t("senior.items.more")}
                </button>
              </div>
            </div>
          )}
          <fieldset className="choice-field">
            <legend className="field-label">{t("senior.items.how_get")}</legend>
            <div className="choices">
              {DELIVERY_WORD.map(([value, label]) => (
                <label key={value} className="choice">
                  <input
                    type="radio"
                    name="delivery"
                    value={value}
                    checked={delivery === value}
                    onChange={() => setDelivery(value)}
                  />
                  <span>{t(label)}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <div className="senior-stack">
          {error && (
            <p className="alert by-words" role="alert">
              <Words text={requestText(error.err, t)} />
            </p>
          )}
          <button type="button" className="btn btn-primary btn-block" disabled={sending} onClick={ask}>
            {t(sending ? "senior.items.sending" : "senior.items.ask")}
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
        tone="goods"
        title={t("senior.items.title")}
        lead={<Words text={t("senior.items.sub")} />}
        picture={<ProvisionBag />}
      />
      {body}
    </SeniorPage>
  );
}
