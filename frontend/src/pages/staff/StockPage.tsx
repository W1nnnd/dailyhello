// Stock: what donors have pledged and staff still have to receive, what is on the shelves (expired and nearly
// expired lots first), and what seniors have asked for. All three load at once, so each tab label carries its count;
// after any change all three refresh in place (a receipt can fill a queued request), and the counts follow.
// A row's action opens its form in a row of its own, straight under it. "In stock" holds two sections under their h2s,
// the totals and the lots; an empty tab says what will appear there beside the goods' picture.
import { ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";

import { apiFetch, postJson } from "../../api/client";
import type { StaffItemRequestOut, StaffPledgeOut, StockLotOut, StockOut } from "../../api/types";
import EmptyState from "../../components/EmptyState";
import { errorText } from "../../components/ErrorMessage";
import { IconAlert, IconBox, IconCheck, IconClock, IconClose } from "../../components/icons";
import Keep from "../../components/Keep";
import { Carton, ProvisionBag } from "../../components/pictures";
import { categoryName, Key, Translate, useI18n } from "../../i18n";
import { useRefreshOnFocus } from "../../utils/useRefreshOnFocus";
import { todayOn } from "../awayDates";
import { useCentreClock } from "../senior/shared";
import { Badge, LoadFailed, Look } from "./shared";
import StaffHead from "./StaffHead";
import { ReceiveForm, WriteOffForm } from "./StockForms";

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
  const clock = useCentreClock();
  const today = clock === undefined ? null : todayOn(clock);
  const [openRow, setOpenRow] = useState<OpenRow>(null);
  const [collecting, setCollecting] = useState<number | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  // What the last action did, in words above the table: it stays until the next action or a tab change.
  const [done, setDone] = useState<string | null>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);
  const latest = useRef({ pledges: 0, stock: 0, requests: 0 });
  const totalsId = useId();
  const lotsId = useId();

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
  }, [loadAll]);
  useRefreshOnFocus(loadAll);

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
            <EmptyState picture={<Carton className="empty-state-picture" />} title={t("staff.stock.empty_receive")}>
              {t("staff.stock.empty_receive_text")}
            </EmptyState>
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
              {s.totals.length > 0 && (
                <section className="stock-section" aria-labelledby={totalsId}>
                  <h2 id={totalsId}>{t("staff.stock.totals")}</h2>
                  <ul className="totals" aria-labelledby={totalsId}>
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
                </section>
              )}
              <section className="stock-section" aria-labelledby={lotsId}>
                <h2 id={lotsId}>{t("staff.stock.lots")}</h2>
                {s.lots.length === 0 ? (
                  <EmptyState picture={<Carton className="empty-state-picture" />} title={t("staff.stock.empty_stock")}>
                    {t("staff.stock.empty_stock_text")}
                  </EmptyState>
                ) : (
                  <table className="table staff-table stock-table lots" aria-labelledby={lotsId}>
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
              </section>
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
            <EmptyState picture={<ProvisionBag className="empty-state-picture" />} title={t("staff.stock.empty_requests")}>
              {t("staff.stock.empty_requests_text")}
            </EmptyState>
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
      <StaffHead title={t("shell.nav.stock")} line={t("staff.stock.sub")} />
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
