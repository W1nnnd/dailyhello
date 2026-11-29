// Donations: "What should I bring, and what became of what I gave?" Under the band (the goods tint, the provision
// bag), pledge goods with the centre's rules beside the fields and the chosen item's picture beside its choice; then
// what became of each pledge, a row each led by its item's picture, in counts only. Who received anything is never
// sent to a donor, and this page shows only the fields it names.
import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { ApiError, apiFetch, postJson } from "../api/client";
import type { DonorPledgeOut, ItemCategoryOut, PledgeCondition, PledgeIn, PledgeOut } from "../api/types";
import EmptyState from "../components/EmptyState";
import { IconCheck, IconClock, IconInfo, IconMinus } from "../components/icons";
import { ItemName, Words } from "../components/Keep";
import { LoadFailed, MemberPage } from "../components/MemberPage";
import { Carton, CategoryPicture, PageBand, ProvisionBag } from "../components/pictures";
import { categoryName, Key, useI18n } from "../i18n";
import { todayOn } from "./awayDates";
import { useCentreClock } from "./senior/shared";

const ERROR_TEXT: Record<string, Key> = {
  short_shelf_life: "donor.error.short_shelf_life",
  expiry_required: "donor.error.expiry_required",
  appliance_must_be_new: "donor.appliance_rule",
  drop_off_in_past: "donor.error.drop_off_in_past",
};

const STATUS: Record<DonorPledgeOut["status"], { word: Key; tint: string; icon: () => ReactNode }> = {
  pledged: { word: "donor.status.pledged", tint: "state-waiting", icon: IconClock },
  received: { word: "donor.register.received", tint: "state-ok", icon: IconCheck },
  void: { word: "donor.status.void", tint: "state-away", icon: IconMinus },
};

export default function DonorPage() {
  const { t, lang } = useI18n();
  const [categories, setCategories] = useState<ItemCategoryOut[] | null>(null);
  const [categoriesFailed, setCategoriesFailed] = useState(false);
  const [pledges, setPledges] = useState<DonorPledgeOut[] | null>(null);
  const [pledgesFailed, setPledgesFailed] = useState(false);

  const loadCategories = useCallback(() => {
    setCategoriesFailed(false);
    apiFetch<ItemCategoryOut[]>("/api/item-categories")
      .then(setCategories)
      .catch(() => setCategoriesFailed(true));
  }, []);

  const loadPledges = useCallback(async () => {
    setPledgesFailed(false);
    try {
      const list = await apiFetch<DonorPledgeOut[]>("/api/me/pledges");
      setPledges(list.slice().sort((a, b) => b.id - a.id)); // newest first
    } catch {
      setPledgesFailed(true);
    }
  }, []);

  useEffect(loadCategories, [loadCategories]);
  useEffect(() => {
    loadPledges();
  }, [loadPledges]);

  const nameOf = (code: string) => {
    const found = categories?.find((c) => c.code === code);
    return found ? categoryName(lang, code, found.name) : code;
  };

  return (
    <MemberPage>
      <PageBand
        tone="goods"
        title={t("donor.title")}
        lead={<Words text={t("donor.sub")} />}
        picture={<ProvisionBag />}
      />
      <div className="donor-grid">
        <PledgeForm
          categories={categories}
          failed={categoriesFailed}
          onRetry={loadCategories}
          onPledged={loadPledges}
        />
        <section className="card donor-list" aria-labelledby="donations-title">
          <header className="card-head">
            <h2 id="donations-title">{t("donor.list_title")}</h2>
            <p className="side-note">
              <Words text={t("donor.never_show")} />
            </p>
          </header>
          {pledgesFailed && pledges === null ? (
            <LoadFailed text={t("donor.list_failed")} onRetry={loadPledges} />
          ) : pledges === null ? (
            <p className="loading" role="status">
              {t("donor.list_loading")}
            </p>
          ) : pledges.length === 0 ? (
            <EmptyState picture={<Carton className="empty-state-picture" />} title={t("donor.empty")}>
              {t("donor.empty_text")}
            </EmptyState>
          ) : (
            <PledgeTable pledges={pledges} nameOf={nameOf} />
          )}
        </section>
      </div>
    </MemberPage>
  );
}

const COLUMNS: Key[] = [
  "donor.col.item",
  "donor.register.pledged",
  "donor.col.status",
  "donor.register.received",
  "donor.col.handed_out",
  "donor.register.in_stock",
  "donor.register.written_off",
];

function PledgeTable({ pledges, nameOf }: { pledges: DonorPledgeOut[]; nameOf: (code: string) => string }) {
  const { t } = useI18n();
  return (
    <table className="table pledge-table" aria-labelledby="donations-title">
      <thead>
        <tr>
          {COLUMNS.map((c, i) => (
            <th key={c} scope="col" className={i === 1 || i > 2 ? "n" : undefined}>
              {t(c)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {pledges.map((p) => {
          const status = STATUS[p.status] ?? { word: null, tint: "state-away", icon: IconMinus };
          // Only these fields, by name: anything else that arrived is never drawn.
          const counts = [p.received, p.distributed, p.remaining, p.written_off];
          return (
            <tr key={p.id}>
              <td className="pledge-item">
                <div className="pledge-thing">
                  <CategoryPicture code={p.category} className="pledge-picture" />
                  <div className="pledge-words">
                    <span className="cell-value">
                      <ItemName text={nameOf(p.category)} />
                    </span>
                    {p.status === "void" && (
                      <span className="pledge-why">
                        <IconInfo />
                        <Words text={t("donor.void_why")} />
                      </span>
                    )}
                  </div>
                </div>
              </td>
              <td className="n">
                <span className="cell-label" aria-hidden="true">
                  {t(COLUMNS[1])}
                </span>
                <span className="cell-value">{p.qty}</span>
              </td>
              <td className="pledge-status">
                <span className={`badge cell-value ${status.tint}`}>
                  <status.icon />
                  {status.word ? t(status.word) : p.status}
                </span>
              </td>
              {counts.map((n, i) => (
                <td key={COLUMNS[i + 3]} className="n">
                  <span className="cell-label" aria-hidden="true">
                    {t(COLUMNS[i + 3])}
                  </span>
                  <span className="cell-value">{n}</span>
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

interface Draft {
  category: string;
  qty: string;
  dropOff: string | null; // null: today, on the centre's clock, until the donor picks a date
  expiry: string;
  condition: PledgeCondition;
}

// The drop-off date starts at today, so no browser shows its own date placeholder; the expiry date starts empty, so a
// made-up expiry is never sent by accident.
const EMPTY: Draft = { category: "", qty: "1", dropOff: null, expiry: "", condition: "new" };

function PledgeForm({
  categories,
  failed,
  onRetry,
  onPledged,
}: {
  categories: ItemCategoryOut[] | null;
  failed: boolean;
  onRetry: () => void;
  onPledged: () => Promise<void>;
}) {
  const { t, lang, fmt } = useI18n();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [thanks, setThanks] = useState<string | null>(null); // the drop-off day, as the thanks says it
  const [sending, setSending] = useState(false);
  const thanksRef = useRef<HTMLParagraphElement>(null);
  // The pledge button is disabled while saving, so the focus would drop to <body>: it goes to the thanks instead.
  useEffect(() => {
    if (thanks) thanksRef.current?.focus();
  }, [thanks]);
  const today = todayOn(useCentreClock());
  const dropOff = draft.dropOff ?? today;
  const chosen = categories?.find((c) => c.code === draft.category);
  const extra = Boolean(chosen?.is_food || chosen?.is_appliance); // a fifth control in the row

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
    setThanks(null);
    setError(null); // an answer to the old values no longer applies
  }

  function problem(): string | null {
    if (!chosen) return t("donor.problem.item");
    const qty = Number(draft.qty);
    if (!Number.isInteger(qty) || qty < 1) return t("donor.problem.qty");
    if (!dropOff) return t("donor.problem.date");
    return null;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const wrong = problem();
    if (wrong || !chosen) return setError(wrong);
    const body: PledgeIn = {
      category: chosen.code,
      qty: Number(draft.qty),
      condition: chosen.is_appliance ? draft.condition : "new",
      drop_off_date: dropOff,
    };
    if (chosen.is_food && draft.expiry) body.expiry_date = draft.expiry;
    setError(null);
    setSending(true);
    try {
      const out = await postJson<PledgeOut>("/api/pledges", body);
      setDraft(EMPTY);
      setThanks(fmt.formatDay(out.drop_off_date));
      await onPledged();
    } catch (err) {
      setError(t(err instanceof ApiError && ERROR_TEXT[err.error] ? ERROR_TEXT[err.error] : "donor.save_failed"));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="card donor-form" aria-labelledby="give-title">
      <header className="card-head">
        <h2 id="give-title">{t("donor.give_title")}</h2>
        <p className="side-note">
          <Words text={t("donor.give_sub")} />
        </p>
      </header>
      {failed && categories === null ? (
        <LoadFailed text={t("donor.items_failed")} onRetry={onRetry} />
      ) : (
        <form className="pledge-form" aria-labelledby="give-title" onSubmit={submit} noValidate>
          <div className={extra ? "pledge-row has-extra" : "pledge-row"}>
            {/* The chosen item's picture beside its choice (the plain carton until one is chosen) */}
            <div className="field pledge-item-field">
              <label htmlFor="pledge-item">{t("donor.col.item")}</label>
              <CategoryPicture code={draft.category} className="pledge-choice-picture" />
              <select
                id="pledge-item"
                value={draft.category}
                disabled={categories === null}
                onChange={(e) => set("category", e.target.value)}
              >
                <option value="">{t(categories === null ? "donor.items_loading" : "donor.choose_item")}</option>
                {categories?.map((c) => (
                  <option key={c.code} value={c.code}>
                    {categoryName(lang, c.code, c.name)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="pledge-qty">{t("donor.quantity")}</label>
              <input
                id="pledge-qty"
                type="number"
                inputMode="numeric"
                min={1}
                max={10000}
                value={draft.qty}
                onChange={(e) => set("qty", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="pledge-drop">{t("donor.drop_off")}</label>
              <input
                id="pledge-drop"
                type="date"
                min={today}
                value={dropOff}
                onChange={(e) => set("dropOff", e.target.value)}
              />
            </div>
            {chosen?.is_food && (
              <div className="field">
                <label htmlFor="pledge-expiry">{t("donor.expiry")}</label>
                <input
                  id="pledge-expiry"
                  type="date"
                  required
                  aria-describedby="food-rule"
                  min={dropOff || today}
                  value={draft.expiry}
                  onChange={(e) => set("expiry", e.target.value)}
                />
              </div>
            )}
            {chosen?.is_appliance && (
              <fieldset className="field condition-field" aria-describedby="appliance-rule">
                <legend>{t("donor.condition")}</legend>
                <div className="segmented">
                  {(["new", "used"] as PledgeCondition[]).map((c) => (
                    <label key={c} className="segment">
                      <input
                        type="radio"
                        name="pledge-condition"
                        value={c}
                        checked={draft.condition === c}
                        onChange={() => set("condition", c)}
                      />
                      {t(c === "new" ? "donor.condition.new" : "donor.condition.used")}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <button type="submit" className="btn btn-primary" disabled={sending || categories === null}>
              {t(sending ? "common.saving" : "donor.pledge")}
            </button>
          </div>
          {/* The rules sit under the row, so every control in it keeps one bottom edge */}
          <div className="pledge-notes">
            <p id="food-rule" className="hint by-words">
              <Words text={t("donor.food_rule")} />
            </p>
            {chosen?.is_appliance && (
              <p id="appliance-rule" className="hint by-words">
                <Words text={t("donor.appliance_rule")} />
              </p>
            )}
          </div>
          {error && (
            <p className="alert by-words" role="alert">
              <Words text={error} />
            </p>
          )}
          {thanks && (
            <p ref={thanksRef} className="member-done state-ok" role="status" tabIndex={-1}>
              <IconCheck />
              <span className="by-words">
                <Words text={t("donor.thanks", { day: thanks })} whole={thanks} />
              </span>
            </p>
          )}
        </form>
      )}
    </section>
  );
}
