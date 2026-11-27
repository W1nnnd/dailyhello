// The register of seniors: the count in a sentence, a name filter that narrows the table as staff type, and one dense
// table. Listing is not opening a record: this page never calls the detail endpoint, so it writes no audit entry.
import { ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";
import type { SeniorListOut } from "../../api/types";
import { IconPlus } from "../../components/icons";
import { checkinWindow, dietWord, EmptyState, formatPhone, LoadFailed, plural } from "./shared";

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

  let body: ReactNode;
  if (loadError != null) {
    body = <LoadFailed what="the seniors" error={loadError} onRetry={load} />;
  } else if (seniors === null) {
    body = (
      <p className="loading" role="status">
        Loading seniors…
      </p>
    );
  } else if (seniors.length === 0) {
    body = <EmptyState title="No seniors enrolled yet" text="Enrol a senior, with their consent, to start their daily check-in" />;
  } else if (shown.length === 0) {
    body = (
      <EmptyState title={`No senior's name has “${query.trim()}” in it`}>
        <button
          type="button"
          className="btn btn-secondary btn-small"
          onClick={() => {
            setQuery("");
            filterRef.current?.focus();
          }}
        >
          Clear the filter
        </button>
      </EmptyState>
    );
  } else {
    body = (
      <table className="table staff-table register" aria-label="Seniors">
        <thead>
          <tr>
            <th scope="col" className="col-name">
              Name
            </th>
            <th scope="col" className="col-phone">
              Phone
            </th>
            <th scope="col" className="col-address">
              Address
            </th>
            <th scope="col" className="col-window">
              Check-in time
            </th>
            <th scope="col" className="col-contacts num">
              Family contacts
            </th>
            <th scope="col" className="col-diet">
              Diet notes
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
                  Check-in
                </span>
                {checkinWindow(s.checkin_start, s.checkin_end)}
              </td>
              <td className="col-contacts num">
                <span className="cell-label" aria-hidden="true">
                  Family contacts
                </span>
                {s.contact_count === 0 ? <span className="dash-word">None</span> : s.contact_count}
              </td>
              <td className="col-diet">
                <span className="cell-label" aria-hidden="true">
                  Diet notes
                </span>
                {s.diet_flags.length ? (
                  <span className="chips">
                    {s.diet_flags.map((f) => (
                      <span key={f} className="chip">
                        {dietWord(f)}
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="dash-word">None</span>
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
      <header className="staff-head records-head">
        <div className="staff-answer">
          <h1>Seniors</h1>
          <p className="staff-answer-rest">
            {seniors ? `${total} ${plural(total, "senior", "seniors")} in this centre` : ""}
          </p>
        </div>
        <Link to="/staff/seniors/new" className="btn btn-primary">
          <IconPlus />
          Enrol a senior
        </Link>
      </header>
      {seniors && seniors.length > 0 && (
        <div className="filter-row">
          <div className="field filter-field">
            <label htmlFor={filterId}>Find by name</label>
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
            {query.trim() ? `${shown.length} of ${total} shown` : ""}
          </p>
        </div>
      )}
      <div className="records-panel">{body}</div>
    </div>
  );
}
