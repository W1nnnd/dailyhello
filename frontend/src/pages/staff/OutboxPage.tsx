// The outbox: every text message the system has "sent" to people in this centre, newest first. There is no real SMS
// provider; the page says so under its title.
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { apiFetch } from "../../api/client";
import type { OutboxOut } from "../../api/types";
import { EmptyState } from "../../components/MemberPage";
import { Telephone } from "../../components/pictures";
import { useI18n } from "../../i18n";
import { LoadFailed } from "./shared";
import StaffHead from "./StaffHead";

export default function OutboxPage() {
  const { t, tn, fmt } = useI18n();
  const [messages, setMessages] = useState<OutboxOut[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const id = ++latest.current;
    setLoadError(null);
    try {
      const list = await apiFetch<OutboxOut[]>("/api/outbox");
      if (id === latest.current) setMessages(list);
    } catch (err) {
      if (id === latest.current) setLoadError(err);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  let body: ReactNode;
  if (loadError != null) {
    body = <LoadFailed what={t("staff.what.outbox")} error={loadError} onRetry={load} />;
  } else if (messages === null) {
    body = (
      <p className="loading" role="status">
        {t("staff.outbox.loading")}
      </p>
    );
  } else if (messages.length === 0) {
    body = (
      <EmptyState picture={<Telephone className="empty-state-picture" />} title={t("staff.outbox.empty")}>
        {t("staff.outbox.empty_text")}
      </EmptyState>
    );
  } else {
    body = (
      <table className="table staff-table outbox" aria-label={t("staff.outbox.table")}>
        <thead>
          <tr>
            <th scope="col" className="col-at">
              {t("staff.outbox.col.when")}
            </th>
            <th scope="col" className="col-to">
              {t("staff.outbox.col.to")}
            </th>
            <th scope="col" className="col-body">
              {t("staff.outbox.col.message")}
            </th>
          </tr>
        </thead>
        <tbody>
          {messages.map((m) => (
            <tr key={m.id}>
              <td className="col-at">
                <time dateTime={m.created_at}>{fmt.formatSgt(m.created_at)}</time>
              </td>
              <th scope="row" className="col-to">
                {m.recipient_name}
              </th>
              <td className="col-body">{m.body}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  return (
    <div className="staff-page">
      <StaffHead
        title={t("shell.nav.outbox")}
        line={t("staff.outbox.sub")}
        aside={messages && messages.length > 0 && <p className="staff-stamp">{tn("staff.outbox.count", messages.length)}</p>}
      />
      <div className="records-panel">{body}</div>
    </div>
  );
}
