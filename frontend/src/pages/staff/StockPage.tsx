// Stock: what donors have pledged and staff still have to receive, what is on the shelves (expired and nearly
// expired lots first), and what seniors have asked for. All three load at once, so each tab label carries its count;
// after any change all three refresh in place (a receipt can fill a queued request), and the counts follow.
// A row's action opens its form in a row of its own, straight under it.
import { FormEvent, ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";

import { ApiError, apiFetch, postJson } from "../../api/client";
import type {
  DemoClockOut,
  ReceiveIn,
  StaffItemRequestOut,
  StaffPledgeOut,
  StockLotOut,
  StockOut,
  WriteOffIn,
} from "../../api/types";
import { errorText } from "../../components/ErrorMessage";
import { IconAlert, IconBox, IconCheck, IconClock, IconClose } from "../../components/icons";
import { formatDay, formatSgtDay, sgtDate } from "../../utils/time";
import { Badge, EmptyState, LoadFailed, Look, plural } from "./shared";

type Tab = "receive" | "stock" | "requests";

const TABS: [Tab, string][] = [
  ["receive", "To receive"],
  ["stock", "In stock"],
  ["requests", "Requests"],
];

interface Source<T> {
  data: T | null;
  error: unknown;
}

const none = <T,>(): Source<T> => ({ data: null, error: null });

/** Whole days from `today` to `day`, both "YYYY-MM-DD". */
function daysUntil(day: string, today: string): number {
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

const EXPIRED: Look = { word: "Expired", tint: "state-centre", icon: IconAlert };
const SOON: Look = { word: "Expires soon", tint: "state-family", icon: IconClock };

function soonWords(lot: StockLotOut, today: string | null): string {
  if (!today || !lot.expiry_date) return SOON.word ?? "";
  const n = daysUntil(lot.expiry_date, today);
  if (n <= 0) return "Expires today";
  return `Expires in ${n} ${plural(n, "day", "days")}`;
}

const needsLook = (l: StockLotOut) => l.expired || l.near_expiry;
const isOpen = (r: StaffItemRequestOut) => r.status === "queued" || r.status === "allocated";
const canCollect = (r: StaffItemRequestOut) => r.status === "allocated" && r.delivery === "collect";

function requestLook(r: StaffItemRequestOut): Look {
  switch (r.status) {
    case "queued":
      return { word: "Waiting for stock", tint: "state-waiting", icon: IconClock };
    case "allocated":
      return r.delivery === "collect"
        ? { word: "Ready to collect", tint: "state-waiting", icon: IconBox }
        : { word: "Set aside for delivery", tint: "state-waiting", icon: IconBox };
    case "delivered":
      return { word: "Delivered", tint: "state-ok", icon: IconCheck };
    case "collected":
      return { word: "Collected", tint: "state-ok", icon: IconCheck };
    default:
      return { word: "Cancelled", tint: "state-away", icon: IconClose };
  }
}

/** Open requests first, in queue order; then the finished ones, newest first. */
function requestOrder(list: StaffItemRequestOut[]): StaffItemRequestOut[] {
  const open = list.filter(isOpen).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
  const rest = list.filter((r) => !isOpen(r)).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  return [...open, ...rest];
}

type OpenRow = { kind: "receive" | "writeoff"; id: number } | null;

export default function StockPage() {
  const [tab, setTab] = useState<Tab>("receive");
  const [pledges, setPledges] = useState<Source<StaffPledgeOut[]>>(none);
  const [stock, setStock] = useState<Source<StockOut>>(none);
  const [requests, setRequests] = useState<Source<StaffItemRequestOut[]>>(none);
  const [today, setToday] = useState<string | null>(null);
  const [openRow, setOpenRow] = useState<OpenRow>(null);
  const [collecting, setCollecting] = useState<number | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  // What the last action did, in words above the table: it stays until the next action or a tab change.
  const [done, setDone] = useState<string | null>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);
  const latest = useRef({ pledges: 0, stock: 0, requests: 0 });

  /** Fetch one source; only the newest answer for it may land, and a failed refresh keeps what is on screen. */
  const fetchInto = useCallback(
    async <T,>(key: keyof typeof latest.current, path: string, set: (f: (s: Source<T>) => Source<T>) => void) => {
      const n = ++latest.current[key];
      try {
        const data = await apiFetch<T>(path);
        if (n === latest.current[key]) set(() => ({ data, error: null }));
      } catch (error) {
        if (n === latest.current[key]) set((s) => ({ data: s.data, error }));
      }
    },
    [],
  );

  const loadAll = useCallback(
    () =>
      Promise.all([
        fetchInto<StaffPledgeOut[]>("pledges", "/api/pledges?status=pledged", setPledges),
        fetchInto<StockOut>("stock", "/api/stock", setStock),
        fetchInto<StaffItemRequestOut[]>("requests", "/api/item-requests", setRequests),
      ]),
    [fetchInto],
  );

  useEffect(() => {
    loadAll();
    apiFetch<DemoClockOut>("/api/demo-clock")
      .then((c) => setToday(sgtDate(c.now)))
      .catch(() => setToday(sgtDate(new Date().toISOString())));
  }, [loadAll]);

  // The row (or its button) that was used is gone after an action, so the focus goes to the line that says so.
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  function openForm(row: OpenRow) {
    setOpenRow(row);
    setDone(null);
  }

  async function changed(words: string) {
    setOpenRow(null);
    await loadAll();
    setDone(words);
  }

  async function markCollected(r: StaffItemRequestOut) {
    setCollecting(r.id);
    setRowError(null);
    setDone(null);
    try {
      await postJson(`/api/item-requests/${r.id}/collected`, {});
      await loadAll();
      setDone(`Marked ${r.name} as collected by ${r.senior_name}`);
    } catch (err) {
      setRowError(`We could not mark ${r.senior_name}'s ${r.name} as collected. ${errorText(err)}`);
    } finally {
      setCollecting(null);
    }
  }

  const counts: Record<Tab, number | null> = {
    receive: pledges.data?.length ?? null,
    stock: stock.data?.lots.length ?? null,
    requests: requests.data ? requests.data.filter(isOpen).length : null,
  };

  function retry() {
    loadAll();
  }

  let body: ReactNode;
  if (tab === "receive") {
    body = (
      <Panel source={pledges} what="the pledges" onRetry={retry}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title="Nothing to receive" text="Pledges appear here once a donor says what they will bring" />
          ) : (
            <table className="table staff-table stock-table receive" aria-label="To receive">
              <thead>
                <tr>
                  <th scope="col" className="col-donor">
                    Donor
                  </th>
                  <th scope="col" className="col-item">
                    Item
                  </th>
                  <th scope="col" className="col-qty num">
                    How many
                  </th>
                  <th scope="col" className="col-date">
                    Expiry date
                  </th>
                  <th scope="col" className="col-date">
                    Drop-off date
                  </th>
                  <th scope="col" className="col-action">
                    <span className="visually-hidden">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => {
                  const open = openRow?.kind === "receive" && openRow.id === p.id;
                  return (
                    <RowWithForm
                      key={p.id}
                      open={open}
                      columns={6}
                      row={
                        <>
                          <th scope="row" className="col-donor">
                            {p.donor_name}
                          </th>
                          <td className="col-item">{p.category_name}</td>
                          <td className="col-qty num">
                            <span className="cell-label" aria-hidden="true">
                              How many
                            </span>
                            {p.qty}
                          </td>
                          <td className="col-date">
                            <span className="cell-label" aria-hidden="true">
                              Expiry
                            </span>
                            {p.expiry_date ? formatDay(p.expiry_date) : <span className="dash-word">No expiry date</span>}
                          </td>
                          <td className="col-date">
                            <span className="cell-label" aria-hidden="true">
                              Drop-off
                            </span>
                            {formatDay(p.drop_off_date)}
                          </td>
                          <td className="col-action">
                            {!open && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-small"
                                onClick={() => openForm({ kind: "receive", id: p.id })}
                              >
                                Receive
                              </button>
                            )}
                          </td>
                        </>
                      }
                      form={
                        <ReceiveForm
                          pledge={p}
                          onDone={(n) => changed(`Received ${n} × ${p.category_name} into stock`)}
                          onCancel={() => setOpenRow(null)}
                        />
                      }
                    />
                  );
                })}
              </tbody>
            </table>
          )
        }
      </Panel>
    );
  } else if (tab === "stock") {
    body = (
      <Panel source={stock} what="the stock" onRetry={retry}>
        {(s) => {
          const attention = s.lots.filter(needsLook).sort((a, b) => (a.expiry_date ?? "").localeCompare(b.expiry_date ?? ""));
          const rest = s.lots.filter((l) => !needsLook(l));
          const lotRow = (l: StockLotOut) => {
            const open = openRow?.kind === "writeoff" && openRow.id === l.id;
            return (
              <RowWithForm
                key={l.id}
                open={open}
                columns={5}
                row={
                  <>
                    <th scope="row" className="col-item">
                      {l.name}
                    </th>
                    <td className="col-qty num">
                      <span className="cell-label" aria-hidden="true">
                        In stock
                      </span>
                      {l.qty_remaining}
                    </td>
                    <td className="col-expiry">
                      <span className="expiry">
                        {l.expiry_date ? formatDay(l.expiry_date) : <span className="dash-word">No expiry date</span>}
                        {l.expired ? (
                          <Badge look={EXPIRED} />
                        ) : l.near_expiry ? (
                          <Badge look={SOON}>{soonWords(l, today)}</Badge>
                        ) : null}
                      </span>
                    </td>
                    <td className="col-date">
                      <span className="cell-label" aria-hidden="true">
                        Received on
                      </span>
                      {formatSgtDay(l.received_at)}
                    </td>
                    <td className="col-action">
                      {!open && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-small"
                          onClick={() => openForm({ kind: "writeoff", id: l.id })}
                        >
                          Write off
                        </button>
                      )}
                    </td>
                  </>
                }
                form={
                  <WriteOffForm
                    lot={l}
                    onDone={(n) => changed(`Wrote off ${n} × ${l.name}`)}
                    onCancel={() => setOpenRow(null)}
                  />
                }
              />
            );
          };
          return (
            <div className="staff-stack stock-stack">
              <ul className="totals" aria-label="Totals by item">
                {s.totals.map((t) => (
                  <li key={t.category} className="total">
                    <span className="total-name">{t.name}</span>
                    <span className="total-value num">{t.qty_remaining}</span>
                    {t.qty_remaining > t.qty_available && (
                      <span className="total-note">{t.qty_remaining - t.qty_available} expired</span>
                    )}
                  </li>
                ))}
              </ul>
              {s.lots.length === 0 ? (
                <EmptyState title="Nothing in stock" text="Received donations appear here as lots, with their expiry dates" />
              ) : (
                <table className="table staff-table stock-table lots" aria-label="Stock lots">
                  <thead>
                    <tr>
                      <th scope="col" className="col-item">
                        Item
                      </th>
                      <th scope="col" className="col-qty num">
                        In stock
                      </th>
                      <th scope="col" className="col-expiry">
                        Expiry
                      </th>
                      <th scope="col" className="col-date">
                        Received on
                      </th>
                      <th scope="col" className="col-action">
                        <span className="visually-hidden">Action</span>
                      </th>
                    </tr>
                  </thead>
                  {attention.length > 0 && (
                    <tbody className="lot-group attention">
                      <GroupRow columns={5} title="Check these first" text="Expired lots cannot be given out; write them off" />
                      {attention.map(lotRow)}
                    </tbody>
                  )}
                  {rest.length > 0 && (
                    <tbody className="lot-group">
                      {attention.length > 0 && <GroupRow columns={5} title="Other lots" />}
                      {rest.map(lotRow)}
                    </tbody>
                  )}
                </table>
              )}
            </div>
          );
        }}
      </Panel>
    );
  } else {
    body = (
      <Panel source={requests} what="the requests" onRetry={retry}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title="No requests yet" text="Seniors ask for goods from their own page; the requests appear here" />
          ) : (
            <div className="staff-stack">
              {rowError && (
                <p className="alert" role="alert">
                  {rowError}
                </p>
              )}
              <table className="table staff-table stock-table requests" aria-label="Item requests">
                <thead>
                  <tr>
                    <th scope="col" className="col-name">
                      Senior
                    </th>
                    <th scope="col" className="col-item">
                      Item
                    </th>
                    <th scope="col" className="col-how">
                      How it reaches them
                    </th>
                    <th scope="col" className="col-status">
                      Status
                    </th>
                    <th scope="col" className="col-action">
                      <span className="visually-hidden">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {requestOrder(list).map((r) => (
                    <tr key={r.id}>
                      <th scope="row" className="col-name">
                        {r.senior_name}
                      </th>
                      <td className="col-item">
                        {r.name}&nbsp;×&nbsp;{r.qty}
                      </td>
                      <td className="col-how">{r.delivery === "collect" ? "Collects at the centre" : "Delivery"}</td>
                      <td className="col-status">
                        <Badge look={requestLook(r)} />
                      </td>
                      <td className="col-action">
                        {canCollect(r) && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-small"
                            aria-label={`Mark collected: ${r.senior_name}, ${r.name}`}
                            disabled={collecting === r.id}
                            onClick={() => markCollected(r)}
                          >
                            {collecting === r.id ? "Marking…" : "Mark collected"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Panel>
    );
  }

  return (
    <div className="staff-page">
      <header className="staff-head">
        <div className="staff-answer">
          <h1>Stock</h1>
          <p className="staff-answer-rest">Donated goods, from the pledge to the senior who gets them</p>
        </div>
      </header>
      <div className="tab-row stock-tabs" role="tablist" aria-label="Stock">
        {TABS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            id={`stock-tab-${value}`}
            aria-selected={tab === value}
            aria-controls="stock-panel"
            className="tab"
            onClick={() => {
              setTab(value);
              setOpenRow(null);
              setRowError(null);
              setDone(null);
            }}
          >
            {label}
            {counts[value] !== null && (
              <>
                {" "}
                <span className="tab-count">{counts[value]}</span>
              </>
            )}
          </button>
        ))}
      </div>
      <div id="stock-panel" role="tabpanel" aria-labelledby={`stock-tab-${tab}`} className="records-panel">
        {done && (
          <p ref={doneRef} className="member-done state-ok stock-done" role="status" tabIndex={-1}>
            <IconCheck />
            {done}
          </p>
        )}
        {body}
      </div>
    </div>
  );
}

/** A tab's body: its loading and error states, then the content from its data. */
function Panel<T>({
  source,
  what,
  onRetry,
  children,
}: {
  source: Source<T>;
  what: string;
  onRetry: () => void;
  children: (data: T) => ReactNode;
}) {
  if (source.data === null && source.error != null) return <LoadFailed what={what} error={source.error} onRetry={onRetry} />;
  if (source.data === null) {
    return (
      <p className="loading" role="status">
        Loading {what}…
      </p>
    );
  }
  return (
    <div className="staff-stack">
      {source.error != null && (
        <p className="alert" role="alert">
          Could not refresh {what}. What is shown may be out of date
        </p>
      )}
      {children(source.data)}
    </div>
  );
}

function GroupRow({ columns, title, text }: { columns: number; title: string; text?: string }) {
  return (
    <tr className="group-row">
      <td colSpan={columns}>
        <span className="group-title">{title}</span>
        {text && <span className="group-text">{text}</span>}
      </td>
    </tr>
  );
}

/** A data row and, while it is open, its form in the row under it. */
function RowWithForm({ open, columns, row, form }: { open: boolean; columns: number; row: ReactNode; form: ReactNode }) {
  return (
    <>
      <tr className={open ? "row-selected has-form" : undefined}>{row}</tr>
      {open && (
        <tr className="row-form">
          <td colSpan={columns}>{form}</td>
        </tr>
      )}
    </>
  );
}

function quantityError(err: unknown, most: number): string | null {
  return err instanceof ApiError && err.error === "bad_quantity" ? `Enter a number from 1 to ${most}` : null;
}

function ReceiveForm({ pledge, onDone, onCancel }: { pledge: StaffPledgeOut; onDone: (qty: number) => Promise<void>; onCancel: () => void }) {
  const [qty, setQty] = useState(String(pledge.qty));
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFormError(null);
    const n = Number(qty.trim() || NaN);
    if (!Number.isInteger(n)) {
      setError(`Enter a number from 1 to ${pledge.qty}`);
      inputRef.current?.focus();
      return;
    }
    setSaving(true);
    try {
      const body: ReceiveIn = { qty: n };
      await postJson(`/api/pledges/${pledge.id}/receive`, body); // the server checks the range: 422 bad_quantity
      await onDone(n);
    } catch (err) {
      const words = quantityError(err, pledge.qty);
      if (words) {
        setError(words);
        inputRef.current?.focus();
      } else setFormError(errorText(err));
      setSaving(false);
    }
  }

  return (
    <form className="row-form-body" onSubmit={submit} noValidate aria-label={`Receive ${pledge.category_name} from ${pledge.donor_name}`}>
      <div className="field qty-field">
        <label htmlFor={id}>How many arrived</label>
        <input
          ref={inputRef}
          id={id}
          inputMode="numeric"
          autoComplete="off"
          className="num"
          value={qty}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => setQty(e.target.value)}
        />
        {error && (
          <p className="field-error" id={`${id}-error`}>
            {error}
          </p>
        )}
      </div>
      <div className="form-buttons">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? "Receiving…" : "Confirm"}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <p className="row-form-note">Count what is in front of you. {pledge.qty} were pledged</p>
      {formError && (
        <p className="alert row-form-alert" role="alert">
          {formError}
        </p>
      )}
    </form>
  );
}

function WriteOffForm({ lot, onDone, onCancel }: { lot: StockLotOut; onDone: (qty: number) => Promise<void>; onCancel: () => void }) {
  const [qty, setQty] = useState(String(lot.qty_remaining));
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ qty?: string; reason?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const qtyId = useId();
  const reasonId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const range = `Enter a number from 1 to ${lot.qty_remaining}`;

  useEffect(() => formRef.current?.querySelector<HTMLInputElement>("input")?.focus(), []);

  function focusError() {
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const n = Number(qty.trim() || NaN);
    const found: { qty?: string; reason?: string } = {};
    if (!Number.isInteger(n) || n < 1 || n > lot.qty_remaining) found.qty = range;
    if (!reason.trim()) found.reason = "Say why it is written off";
    setErrors(found);
    if (found.qty || found.reason) return focusError();
    setSaving(true);
    try {
      const body: WriteOffIn = { qty: n, reason: reason.trim() };
      await postJson(`/api/lots/${lot.id}/write-off`, body);
      await onDone(n);
    } catch (err) {
      if (err instanceof ApiError && err.error === "reason_required") setErrors({ reason: "Say why it is written off" });
      else if (quantityError(err, lot.qty_remaining)) setErrors({ qty: range });
      else setFormError(errorText(err));
      setSaving(false);
      focusError();
    }
  }

  return (
    <form ref={formRef} className="row-form-body writeoff-form" onSubmit={submit} noValidate aria-label={`Write off ${lot.name}`}>
      <div className="field qty-field">
        <label htmlFor={qtyId}>How many</label>
        <input
          id={qtyId}
          inputMode="numeric"
          autoComplete="off"
          className="num"
          value={qty}
          aria-invalid={errors.qty ? true : undefined}
          aria-describedby={errors.qty ? `${qtyId}-error` : undefined}
          onChange={(e) => setQty(e.target.value)}
        />
        {errors.qty && (
          <p className="field-error" id={`${qtyId}-error`}>
            {errors.qty}
          </p>
        )}
      </div>
      <div className="field reason-field">
        <label htmlFor={reasonId}>Reason</label>
        <input
          id={reasonId}
          autoComplete="off"
          value={reason}
          aria-invalid={errors.reason ? true : undefined}
          aria-describedby={errors.reason ? `${reasonId}-error` : undefined}
          onChange={(e) => setReason(e.target.value)}
        />
        {errors.reason && (
          <p className="field-error" id={`${reasonId}-error`}>
            {errors.reason}
          </p>
        )}
      </div>
      <div className="form-buttons">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? "Writing off…" : "Confirm write-off"}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
      {formError && (
        <p className="alert row-form-alert" role="alert">
          {formError}
        </p>
      )}
    </form>
  );
}
