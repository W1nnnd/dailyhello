// Donations: pledge goods with the centre's rules beside the fields, and see what became of each pledge in
// counts only. Who received anything is never sent to a donor, and this page shows only the fields it names.
import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { ApiError, apiFetch, postJson } from "../api/client";
import type { DonorPledgeOut, ItemCategoryOut, PledgeCondition, PledgeIn, PledgeOut } from "../api/types";
import { IconCheck, IconClock, IconInbox, IconInfo, IconMinus } from "../components/icons";
import { EmptyState, LoadFailed, MemberHead, MemberPage } from "../components/MemberPage";
import { formatDay } from "../utils/time";
import { todayOn } from "./awayDates";
import { useCentreClock } from "./senior/shared";

const FOOD_RULE = "Food needs at least 30 days left before it expires on the day you drop it off";
const APPLIANCE_RULE = "We can only accept new appliances";

const ERROR_TEXT: Record<string, string> = {
  short_shelf_life: "This food expires too soon. It needs at least 30 days left on the drop-off day",
  expiry_required: "Please enter the expiry date",
  appliance_must_be_new: APPLIANCE_RULE,
  drop_off_in_past: "Choose today or a later date",
};

const STATUS: Record<DonorPledgeOut["status"], { word: string; tint: string; icon: () => ReactNode }> = {
  pledged: { word: "To drop off", tint: "state-waiting", icon: IconClock },
  received: { word: "Received", tint: "state-ok", icon: IconCheck },
  void: { word: "Void", tint: "state-away", icon: IconMinus },
};

export default function DonorPage() {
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

  const nameOf = (code: string) => categories?.find((c) => c.code === code)?.name ?? code;

  return (
    <MemberPage>
      <MemberHead title="Give to the centre" sub="Pledge goods, bring them in, and see what became of them" />
      <div className="donor-grid">
        <PledgeForm
          categories={categories}
          failed={categoriesFailed}
          onRetry={loadCategories}
          onPledged={loadPledges}
        />
        <section className="card donor-list" aria-labelledby="donations-title">
          <header className="card-head">
            <h2 id="donations-title">My donations</h2>
            <p className="side-note">We never show who received your items</p>
          </header>
          {pledgesFailed && pledges === null ? (
            <LoadFailed text="We cannot load your donations right now. Please try again in a minute" onRetry={loadPledges} />
          ) : pledges === null ? (
            <p className="loading" role="status">
              Loading your donations…
            </p>
          ) : pledges.length === 0 ? (
            <EmptyState icon={<IconInbox />} title="No donations yet">
              What you pledge shows here, and what became of it
            </EmptyState>
          ) : (
            <PledgeTable pledges={pledges} nameOf={nameOf} />
          )}
        </section>
      </div>
    </MemberPage>
  );
}

const COLUMNS = ["Item", "Pledged", "Status", "Received", "Handed out", "In stock", "Written off"];

function PledgeTable({ pledges, nameOf }: { pledges: DonorPledgeOut[]; nameOf: (code: string) => string }) {
  return (
    <table className="table pledge-table" aria-labelledby="donations-title">
      <thead>
        <tr>
          {COLUMNS.map((c, i) => (
            <th key={c} scope="col" className={i === 1 || i > 2 ? "n" : undefined}>
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {pledges.map((p) => {
          const status = STATUS[p.status] ?? { word: p.status, tint: "state-away", icon: IconMinus };
          // Only these fields, by name: anything else that arrived is never drawn.
          const counts = [p.received, p.distributed, p.remaining, p.written_off];
          return (
            <tr key={p.id}>
              <td className="pledge-item">
                <span className="cell-value">{nameOf(p.category)}</span>
                {p.status === "void" && (
                  <span className="pledge-why">
                    <IconInfo />
                    Not dropped off within 14 days of the date you gave
                  </span>
                )}
              </td>
              <td className="n">
                <span className="cell-label" aria-hidden="true">
                  {COLUMNS[1]}
                </span>
                <span className="cell-value">{p.qty}</span>
              </td>
              <td className="pledge-status">
                <span className={`badge cell-value ${status.tint}`}>
                  <status.icon />
                  {status.word}
                </span>
              </td>
              {counts.map((n, i) => (
                <td key={COLUMNS[i + 3]} className="n">
                  <span className="cell-label" aria-hidden="true">
                    {COLUMNS[i + 3]}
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
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [thanks, setThanks] = useState<string | null>(null);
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
    if (!chosen) return "Please choose an item";
    const qty = Number(draft.qty);
    if (!Number.isInteger(qty) || qty < 1) return "Please enter how many, 1 or more";
    if (!dropOff) return "Please choose a drop-off date";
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
      setThanks(`Thank you. Please bring it to the centre on ${formatDay(out.drop_off_date)}`);
      await onPledged();
    } catch (err) {
      setError(
        err instanceof ApiError && ERROR_TEXT[err.error]
          ? ERROR_TEXT[err.error]
          : "We could not save your pledge. Please try again",
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="card donor-form" aria-labelledby="give-title">
      <header className="card-head">
        <h2 id="give-title">Give items</h2>
        <p className="side-note">Tell us what you will bring and when</p>
      </header>
      {failed && categories === null ? (
        <LoadFailed text="We cannot load the list of items right now" onRetry={onRetry} />
      ) : (
        <form className="pledge-form" aria-labelledby="give-title" onSubmit={submit} noValidate>
          <div className={extra ? "pledge-row has-extra" : "pledge-row"}>
            <div className="field">
              <label htmlFor="pledge-item">Item</label>
              <select
                id="pledge-item"
                value={draft.category}
                disabled={categories === null}
                onChange={(e) => set("category", e.target.value)}
              >
                <option value="">{categories === null ? "Loading items…" : "Choose an item"}</option>
                {categories?.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="pledge-qty">Quantity</label>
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
              <label htmlFor="pledge-drop">Drop-off date</label>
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
                <label htmlFor="pledge-expiry">Expiry date</label>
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
                <legend>Condition</legend>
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
                      {c === "new" ? "New" : "Used"}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <button type="submit" className="btn btn-primary" disabled={sending || categories === null}>
              {sending ? "Saving…" : "Pledge these items"}
            </button>
          </div>
          {/* The rules sit under the row, so every control in it keeps one bottom edge */}
          <div className="pledge-notes">
            <p id="food-rule" className="hint">
              {FOOD_RULE}
            </p>
            {chosen?.is_appliance && (
              <p id="appliance-rule" className="hint">
                {APPLIANCE_RULE}
              </p>
            )}
          </div>
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
          {thanks && (
            <p ref={thanksRef} className="member-done state-ok" role="status" tabIndex={-1}>
              <IconCheck />
              {thanks}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
