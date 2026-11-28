// "Notices": the signed-in user's own messages, newest first. A text message also arrives in the app, so the
// same words at the same moment show once.
import { useCallback, useEffect, useState } from "react";

import { apiFetch } from "../api/client";
import type { MessageOut } from "../api/types";
import { useI18n } from "../i18n";
import { IconBell } from "./icons";
import { Words } from "./Keep";

const SHOWN = 5;

function once(messages: MessageOut[]): MessageOut[] {
  const seen = new Set<string>();
  return messages.filter((m) => {
    const key = `${m.created_at}|${m.body}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** `reloadKey` changes when the page knows a new notice may have arrived. */
export default function Notices({ reloadKey = 0 }: { reloadKey?: number }) {
  const [messages, setMessages] = useState<MessageOut[] | null>(null);
  const [failed, setFailed] = useState(false);
  const { t, fmt } = useI18n();

  const load = useCallback(() => {
    setFailed(false);
    apiFetch<MessageOut[]>("/api/me/messages")
      .then((list) => setMessages(once(list).slice(0, SHOWN)))
      .catch(() => setFailed(true));
  }, []);

  useEffect(load, [load, reloadKey]);

  return (
    <section className="member-section" aria-labelledby="notices-title">
      <h2 id="notices-title">{t("common.notices.title")}</h2>
      {failed ? (
        <div className="member-stack">
          <p className="alert" role="alert">
            {t("common.notices.failed")}
          </p>
          <button type="button" className="btn btn-secondary member-retry" onClick={load}>
            {t("common.try_again")}
          </button>
        </div>
      ) : messages === null ? (
        <p className="loading" role="status">
          {t("common.notices.loading")}
        </p>
      ) : messages.length === 0 ? (
        <p className="notice-empty">{t("common.notices.empty")}</p>
      ) : (
        <ul className="notice-list" aria-labelledby="notices-title">
          {messages.map((m) => (
            <li key={m.id} className="notice-row">
              <span className="notice-icon">
                <IconBell />
              </span>
              <div className="notice-text">
                <p className="notice-body">
                  <Words text={m.body} />
                </p>
                <time className="notice-time" dateTime={m.created_at}>
                  {fmt.formatSgt(m.created_at)}
                </time>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
