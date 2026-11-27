// The outbox: every text message the system has "sent" to people in this centre, newest first. There is no real SMS
// provider; the page says so under its title.
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { apiFetch } from "../../api/client";
import type { OutboxOut } from "../../api/types";
import { formatSgt } from "../../utils/time";
import { EmptyState, LoadFailed, plural } from "./shared";

export default function OutboxPage() {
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
    body = <LoadFailed what="the outbox" error={loadError} onRetry={load} />;
  } else if (messages === null) {
    body = (
      <p className="loading" role="status">
        Loading text messages…
      </p>
    );
  } else if (messages.length === 0) {
    body = <EmptyState title="No text messages yet" text="A family is texted when a senior has not checked in by the end of their time" />;
  } else {
    body = (
      <table className="table staff-table outbox" aria-label="Text messages">
        <thead>
          <tr>
            <th scope="col" className="col-at">
              When
            </th>
            <th scope="col" className="col-to">
              To
            </th>
            <th scope="col" className="col-body">
              Message
            </th>
          </tr>
        </thead>
        <tbody>
          {messages.map((m) => (
            <tr key={m.id}>
              <td className="col-at">
                <time dateTime={m.created_at}>{formatSgt(m.created_at)}</time>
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
      <header className="staff-head">
        <div className="staff-answer">
          <h1>Outbox</h1>
          <p className="staff-answer-rest">Simulated. Nothing is sent to a real phone</p>
        </div>
        {messages && messages.length > 0 && (
          <p className="staff-stamp">
            {messages.length} {plural(messages.length, "message", "messages")}
          </p>
        )}
      </header>
      <div className="records-panel">{body}</div>
    </div>
  );
}
