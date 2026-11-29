// The register of seniors: the count in a sentence, a name filter that narrows the table as staff type, and one dense
// table. Listing is not opening a record: this page never calls the detail endpoint, so it writes no audit entry.
// With no senior yet, Enrol a senior moves from the header to where the list will be (the screen keeps one primary).
import { ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";
import type { SeniorListOut } from "../../api/types";
import { IconPlus } from "../../components/icons";
import { EmptyState } from "../../components/MemberPage";
import { Door } from "../../components/pictures";
import { useI18n } from "../../i18n";
import { checkinWindow, dietWord, formatPhone, LoadFailed } from "./shared";
import StaffHead from "./StaffHead";

/** Matches every word typed, in any order, at the start of a word of the name: "li" finds Lim, "bo hu" Boon Huat. */
function matches(name: string, query: string): boolean {
  const words = name.toLowerCase().split(/\s+/);
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((q) => words.some((w) => w.startsWith(q)));
}

export default function SeniorsPage() {
  const { t, tn } = useI18n();
  const [seniors, setSeniors] = useState<SeniorListOut[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [query, setQuery] = useState("");
  const filterId = useId();
  const filterRef = useRef<HTMLInputElement>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const id = ++latest.current;
    setLoadError(null);
    try {
      const list = await apiFetch<SeniorListOut[]>("/api/seniors");
      if (id === latest.current) setSeniors(list);
    } catch (err) {
      if (id === latest.current) setLoadError(err);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const shown = seniors?.filter((s) => matches(s.name, query)) ?? [];
  const total = seniors?.length ?? 0;
  const none = seniors !== null && seniors.length === 0;
  const enrol = (
    <Link to="/staff/seniors/new" className="btn btn-primary">
      <IconPlus />
      {t("staff.enrol.title")}
    </Link>
  );

  let body: ReactNode;
  if (loadError != null) {
    body = <LoadFailed what={t("staff.what.seniors")} error={loadError} onRetry={load} />;
  } else if (seniors === null) {
    body = (
      <p className="loading" role="status">
        {t("staff.seniors.loading")}
      </p>
    );
  } else if (seniors.length === 0) {
    body = (
      <EmptyState picture={<Door className="empty-state-picture" />} title={t("staff.seniors.none_title")} action={enrol}>
        {t("staff.seniors.none_text")}
      </EmptyState>
    );
  } else if (shown.length === 0) {
    body = (
      <EmptyState
        picture={<Door className="empty-state-picture" />}
        title={t("staff.seniors.no_match", { query: query.trim() })}
        action={
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setQuery("");
              filterRef.current?.focus();
            }}
          >
            {t("staff.seniors.clear_filter")}
          </button>
        }
      />
    );
  } else {
    body = (
      <table className="table staff-table register" aria-label={t("shell.nav.seniors")}>
        <thead>
          <tr>
            <th scope="col" className="col-name">
              {t("staff.field.name")}
            </th>
            <th scope="col" className="col-phone">
              {t("staff.case.phone")}
            </th>
            <th scope="col" className="col-address">
              {t("staff.case.address")}
            </th>
            <th scope="col" className="col-window">
              {t("staff.field.checkin_time")}
            </th>
            <th scope="col" className="col-contacts num">
              {t("staff.contacts.title")}
            </th>
            <th scope="col" className="col-diet">
              {t("staff.diet.title")}
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map((s) => (
            <tr key={s.id}>
              <th scope="row" className="col-name">
                <Link to={`/staff/seniors/${s.id}`} className="name-link">
                  {s.name}
                </Link>
              </th>
              <td className="col-phone">
                <span className="phone">{formatPhone(s.phone)}</span>
              </td>
              <td className="col-address">{s.address}</td>
              <td className="col-window">
                <span className="cell-label" aria-hidden="true">
                  {t("staff.today.col.checkin")}
                </span>
                {checkinWindow(s.checkin_start, s.checkin_end, t)}
              </td>
              <td className="col-contacts num">
                <span className="cell-label" aria-hidden="true">
                  {t("staff.contacts.title")}
                </span>
                {s.contact_count === 0 ? <span className="dash-word">{t("common.none")}</span> : s.contact_count}
              </td>
              <td className="col-diet">
                <span className="cell-label" aria-hidden="true">
                  {t("staff.diet.title")}
                </span>
                {s.diet_flags.length ? (
                  <span className="chips">
                    {s.diet_flags.map((f) => (
                      <span key={f} className="chip">
                        {dietWord(f, t)}
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="dash-word">{t("common.none")}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  return (
    <div className="staff-page">
      <StaffHead
        title={t("shell.nav.seniors")}
        line={seniors ? tn("staff.seniors.count", total) : undefined}
        aside={!none && enrol}
        asideIsAction
      />
      {seniors && seniors.length > 0 && (
        <div className="filter-row">
          <div className="field filter-field">
            <label htmlFor={filterId}>{t("staff.seniors.find")}</label>
            <input
              ref={filterRef}
              id={filterId}
              type="search"
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <p className="filter-count" role="status">
            {query.trim() ? t("staff.seniors.shown", { shown: shown.length, total }) : ""}
          </p>
        </div>
      )}
      <div className="records-panel">{body}</div>
    </div>
  );
}
