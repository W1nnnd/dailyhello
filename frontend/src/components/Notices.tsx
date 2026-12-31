// "Notices": the signed-in user's own messages, newest first. A text message also arrives in the app, so the
// same words at the same moment show once.
import type { MessageOut } from "../api/types";
import { useRefreshingList } from "../api/useRefreshingList";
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
export default function Notices({ reloadKey = 0, pollMs = 0 }: { reloadKey?: number; pollMs?: number }) {
  const { list: messages, loadError, load } = useRefreshingList<MessageOut>("/api/me/messages", reloadKey, pollMs);
  const { t, fmt } = useI18n();

  return (
    <section className="member-section" aria-labelledby="notices-title">
      <h2 id="notices-title">{t("common.notices.title")}</h2>
      {loadError != null && (
        <div className="member-stack">
          <p className="alert" role="alert">
            {t("common.notices.failed")}
          </p>
          <button type="button" className="btn btn-secondary member-retry" onClick={load}>
            {t("common.try_again")}
          </button>
        </div>
      )}
      {messages === null ? (
        loadError == null && <p className="loading" role="status">{t("common.notices.loading")}</p>
      ) : messages.length === 0 ? (
        <p className="notice-empty">{t("common.notices.empty")}</p>
      ) : (
        <ul className="notice-list" aria-labelledby="notices-title">
          {once(messages).slice(0, SHOWN).map((m) => (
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
