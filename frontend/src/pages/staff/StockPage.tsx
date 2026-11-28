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
import Keep from "../../components/Keep";
import { categoryName, Key, Translate, useI18n } from "../../i18n";
import { sgtDate } from "../../utils/time";
import { Badge, EmptyState, LoadFailed, Look } from "./shared";

type Tab = "receive" | "stock" | "requests";

const TABS: [Tab, Key][] = [
  ["receive", "staff.stock.tab_receive"],
  ["stock", "staff.stock.tab_stock"],
  ["requests", "staff.stock.tab_requests"],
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

const EXPIRED: Look = { key: "staff.stock.expired", tint: "state-centre", icon: IconAlert };
const SOON: Look = { key: "staff.stock.expires_soon", tint: "state-family", icon: IconClock };

function soonWords(lot: StockLotOut, today: string | null, t: Translate, tn: (base: "staff.stock.expires_in", count: number) => string): string {
  if (!today || !lot.expiry_date) return t("staff.stock.expires_soon");
  const n = daysUntil(lot.expiry_date, today);
  if (n <= 0) return t("staff.stock.expires_today");
  return tn("staff.stock.expires_in", n);
}

const needsLook = (l: StockLotOut) => l.expired || l.near_expiry;
const isOpen = (r: StaffItemRequestOut) => r.status === "queued" || r.status === "allocated";
const canCollect = (r: StaffItemRequestOut) => r.status === "allocated" && r.delivery === "collect";

function requestLook(r: StaffItemRequestOut): Look {
  switch (r.status) {
    case "queued":
      return { key: "staff.stock.req.queued", tint: "state-waiting", icon: IconClock };
    case "allocated":
      return r.delivery === "collect"
        ? { key: "staff.stock.req.ready", tint: "state-waiting", icon: IconBox }
        : { key: "staff.stock.req.set_aside", tint: "state-waiting", icon: IconBox };
    case "delivered":
      return { key: "staff.stock.req.delivered", tint: "state-ok", icon: IconCheck };
    case "collected":
      return { key: "staff.stock.req.collected", tint: "state-ok", icon: IconCheck };
    default:
      return { key: "staff.task.cancelled", tint: "state-away", icon: IconClose };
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
  const { t, tn, lang, fmt } = useI18n();
  const itemOf = (code: string, name: string) => categoryName(lang, code, name);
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
      setDone(t("staff.stock.marked_done", { item: itemOf(r.category, r.name), senior: r.senior_name }));
    } catch (err) {
      setRowError(t("staff.stock.mark_failed", { senior: r.senior_name, item: itemOf(r.category, r.name), error: errorText(err, t) }));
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
      <Panel source={pledges} what={t("staff.what.pledges")} onRetry={retry}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t("staff.stock.empty_receive")} text={t("staff.stock.empty_receive_text")} />
          ) : (
            <table className="table staff-table stock-table receive" aria-label={t("staff.stock.tab_receive")}>
              <thead>
                <tr>
                  <th scope="col" className="col-donor">
                    {t("staff.stock.col.donor")}
                  </th>
                  <th scope="col" className="col-item">
                    {t("staff.stock.col.item")}
                  </th>
                  <th scope="col" className="col-qty num">
                    {t("staff.stock.col.how_many")}
                  </th>
                  <th scope="col" className="col-date">
                    {t("staff.stock.col.expiry_date")}
                  </th>
                  <th scope="col" className="col-date">
                    {t("staff.stock.col.drop_off_date")}
                  </th>
                  <th scope="col" className="col-action">
                    <span className="visually-hidden">{t("staff.stock.col.action")}</span>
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
                          <td className="col-item">
                            <Keep text={itemOf(p.category, p.category_name)} />
                          </td>
                          <td className="col-qty num">
                            <span className="cell-label" aria-hidden="true">
                              {t("staff.stock.col.how_many")}
                            </span>
                            {p.qty}
                          </td>
                          <td className="col-date">
                            <span className="cell-label" aria-hidden="true">
                              {t("staff.stock.col.expiry")}
                            </span>
                            {p.expiry_date ? fmt.formatDay(p.expiry_date) : <span className="dash-word">{t("staff.stock.no_expiry")}</span>}
                          </td>
                          <td className="col-date">
                            <span className="cell-label" aria-hidden="true">
                              {t("staff.stock.col.drop_off")}
                            </span>
                            {fmt.formatDay(p.drop_off_date)}
                          </td>
                          <td className="col-action">
                            {!open && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-small"
                                onClick={() => openForm({ kind: "receive", id: p.id })}
                              >
                                {t("staff.stock.receive")}
                              </button>
                            )}
                          </td>
                        </>
                      }
                      form={
                        <ReceiveForm
                          pledge={p}
                          onDone={(n) => changed(t("staff.stock.received_done", { count: n, item: itemOf(p.category, p.category_name) }))}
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
      <Panel source={stock} what={t("staff.what.stock")} onRetry={retry}>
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
                      <Keep text={itemOf(l.category, l.name)} />
                    </th>
                    <td className="col-qty num">
                      <span className="cell-label" aria-hidden="true">
                        {t("staff.stock.col.in_stock")}
                      </span>
                      {l.qty_remaining}
                    </td>
                    <td className="col-expiry">
                      <span className="expiry">
                        {l.expiry_date ? fmt.formatDay(l.expiry_date) : <span className="dash-word">{t("staff.stock.no_expiry")}</span>}
                        {l.expired ? (
                          <Badge look={EXPIRED} />
                        ) : l.near_expiry ? (
                          <Badge look={SOON}>{soonWords(l, today, t, tn)}</Badge>
                        ) : null}
                      </span>
                    </td>
                    <td className="col-date">
                      <span className="cell-label" aria-hidden="true">
                        {t("staff.stock.col.received_on")}
                      </span>
                      {fmt.formatSgtDay(l.received_at)}
                    </td>
                    <td className="col-action">
                      {!open && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-small"
                          onClick={() => openForm({ kind: "writeoff", id: l.id })}
                        >
                          {t("staff.stock.write_off")}
                        </button>
                      )}
                    </td>
                  </>
                }
                form={
                  <WriteOffForm
                    lot={l}
                    onDone={(n) => changed(t("staff.stock.wrote_off_done", { count: n, item: itemOf(l.category, l.name) }))}
                    onCancel={() => setOpenRow(null)}
                  />
                }
              />
            );
          };
          return (
            <div className="staff-stack stock-stack">
              <ul className="totals" aria-label={t("staff.stock.totals")}>
                {s.totals.map((total) => (
                  <li key={total.category} className="total">
                    <span className="total-name">{itemOf(total.category, total.name)}</span>
                    <span className="total-value num">{total.qty_remaining}</span>
                    {total.qty_remaining > total.qty_available && (
                      <span className="total-note">{t("staff.stock.total_expired", { count: total.qty_remaining - total.qty_available })}</span>
                    )}
                  </li>
                ))}
              </ul>
              {s.lots.length === 0 ? (
                <EmptyState title={t("staff.stock.empty_stock")} text={t("staff.stock.empty_stock_text")} />
              ) : (
                <table className="table staff-table stock-table lots" aria-label={t("staff.stock.lots")}>
                  <thead>
                    <tr>
                      <th scope="col" className="col-item">
                        {t("staff.stock.col.item")}
                      </th>
                      <th scope="col" className="col-qty num">
                        {t("staff.stock.col.in_stock")}
                      </th>
                      <th scope="col" className="col-expiry">
                        {t("staff.stock.col.expiry")}
                      </th>
                      <th scope="col" className="col-date">
                        {t("staff.stock.col.received_on")}
                      </th>
                      <th scope="col" className="col-action">
                        <span className="visually-hidden">{t("staff.stock.col.action")}</span>
                      </th>
                    </tr>
                  </thead>
                  {attention.length > 0 && (
                    <tbody className="lot-group attention">
                      <GroupRow columns={5} title={t("staff.stock.check_first")} text={t("staff.stock.check_first_text")} />
                      {attention.map(lotRow)}
                    </tbody>
                  )}
                  {rest.length > 0 && (
                    <tbody className="lot-group">
                      {attention.length > 0 && <GroupRow columns={5} title={t("staff.stock.other_lots")} />}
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
      <Panel source={requests} what={t("staff.what.requests")} onRetry={retry}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t("staff.stock.empty_requests")} text={t("staff.stock.empty_requests_text")} />
          ) : (
            <div className="staff-stack">
              {rowError && (
                <p className="alert" role="alert">
                  {rowError}
                </p>
              )}
              <table className="table staff-table stock-table requests" aria-label={t("staff.stock.item_requests")}>
                <thead>
                  <tr>
                    <th scope="col" className="col-name">
                      {t("staff.today.col.senior")}
                    </th>
                    <th scope="col" className="col-item">
                      {t("staff.stock.col.item")}
                    </th>
                    <th scope="col" className="col-how">
                      {t("staff.stock.col.how_it_reaches")}
                    </th>
                    <th scope="col" className="col-status">
                      {t("staff.stock.col.status")}
                    </th>
                    <th scope="col" className="col-action">
                      <span className="visually-hidden">{t("staff.stock.col.action")}</span>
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
                        <Keep text={itemOf(r.category, r.name)} />
                        {"\u00a0×\u00a0"}
                        {r.qty}
                      </td>
                      <td className="col-how">{t(r.delivery === "collect" ? "staff.stock.collects" : "staff.stock.delivery")}</td>
                      <td className="col-status">
                        <Badge look={requestLook(r)} />
                      </td>
                      <td className="col-action">
                        {canCollect(r) && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-small"
                            aria-label={t("staff.stock.mark_collected_for", { senior: r.senior_name, item: itemOf(r.category, r.name) })}
                            disabled={collecting === r.id}
                            onClick={() => markCollected(r)}
                          >
                            {t(collecting === r.id ? "staff.stock.marking" : "staff.stock.mark_collected")}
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
          <h1>{t("shell.nav.stock")}</h1>
          <p className="staff-answer-rest">{t("staff.stock.sub")}</p>
        </div>
      </header>
      <div className="tab-row stock-tabs" role="tablist" aria-label={t("shell.nav.stock")}>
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
            {t(label)}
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
  const { t } = useI18n();
  if (source.data === null && source.error != null) return <LoadFailed what={what} error={source.error} onRetry={onRetry} />;
  if (source.data === null) {
    return (
      <p className="loading" role="status">
        {t("staff.stock.loading", { what })}
      </p>
    );
  }
  return (
    <div className="staff-stack">
      {source.error != null && (
        <p className="alert" role="alert">
          {t("staff.stock.refresh_failed", { what })}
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

function quantityError(err: unknown, most: number, t: Translate): string | null {
  return err instanceof ApiError && err.error === "bad_quantity" ? t("staff.stock.range", { most }) : null;
}

function ReceiveForm({ pledge, onDone, onCancel }: { pledge: StaffPledgeOut; onDone: (qty: number) => Promise<void>; onCancel: () => void }) {
  const { t, lang } = useI18n();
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
      setError(t("staff.stock.range", { most: pledge.qty }));
      inputRef.current?.focus();
      return;
    }
    setSaving(true);
    try {
      const body: ReceiveIn = { qty: n };
      await postJson(`/api/pledges/${pledge.id}/receive`, body); // the server checks the range: 422 bad_quantity
      await onDone(n);
    } catch (err) {
      const words = quantityError(err, pledge.qty, t);
      if (words) {
        setError(words);
        inputRef.current?.focus();
      } else setFormError(errorText(err, t));
      setSaving(false);
    }
  }

  return (
    <form
      className="row-form-body"
      onSubmit={submit}
      noValidate
      aria-label={t("staff.stock.receive_form", { item: categoryName(lang, pledge.category, pledge.category_name), donor: pledge.donor_name })}
    >
      <div className="field qty-field">
        <label htmlFor={id}>{t("staff.stock.how_many_arrived")}</label>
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
          {t(saving ? "staff.stock.receiving" : "staff.stock.confirm")}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          {t("common.cancel")}
        </button>
      </div>
      <p className="row-form-note">{t("staff.stock.receive_note", { qty: pledge.qty })}</p>
      {formError && (
        <p className="alert row-form-alert" role="alert">
          {formError}
        </p>
      )}
    </form>
  );
}

function WriteOffForm({ lot, onDone, onCancel }: { lot: StockLotOut; onDone: (qty: number) => Promise<void>; onCancel: () => void }) {
  const { t, lang } = useI18n();
  const [qty, setQty] = useState(String(lot.qty_remaining));
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ qty?: string; reason?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const qtyId = useId();
  const reasonId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const range = t("staff.stock.range", { most: lot.qty_remaining });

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
    if (!reason.trim()) found.reason = t("staff.stock.reason_missing");
    setErrors(found);
    if (found.qty || found.reason) return focusError();
    setSaving(true);
    try {
      const body: WriteOffIn = { qty: n, reason: reason.trim() };
      await postJson(`/api/lots/${lot.id}/write-off`, body);
      await onDone(n);
    } catch (err) {
      if (err instanceof ApiError && err.error === "reason_required") setErrors({ reason: t("staff.stock.reason_missing") });
      else if (quantityError(err, lot.qty_remaining, t)) setErrors({ qty: range });
      else setFormError(errorText(err, t));
      setSaving(false);
      focusError();
    }
  }

  return (
    <form ref={formRef} className="row-form-body writeoff-form" onSubmit={submit} noValidate aria-label={t("staff.stock.write_off_form", { item: categoryName(lang, lot.category, lot.name) })}>
      <div className="field qty-field">
        <label htmlFor={qtyId}>{t("staff.stock.col.how_many")}</label>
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
        <label htmlFor={reasonId}>{t("staff.stock.reason")}</label>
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
          {t(saving ? "staff.stock.writing_off" : "staff.stock.confirm_write_off")}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          {t("common.cancel")}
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
