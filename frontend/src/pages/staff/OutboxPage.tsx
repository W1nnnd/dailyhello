// The centre's simulated texts and the signed-in staff member's own in-app alerts are separate feeds.
import { ReactNode, useState } from "react";

import type { MessageOut, OutboxOut } from "../../api/types";
import { useRefreshingList } from "../../api/useRefreshingList";
import EmptyState from "../../components/EmptyState";
import { Telephone } from "../../components/pictures";
import { useI18n } from "../../i18n";
import { LoadFailed } from "./shared";
import StaffHead from "./StaffHead";

export default function OutboxPage() {
  const [mine, setMine] = useState(false);
  const { t } = useI18n();

  const switcher = (
    <div className="tab-row" role="group" aria-label={t("shell.nav.outbox")}>
      <button type="button" className="tab" aria-pressed={!mine} onClick={() => setMine(false)}>
        {t("staff.outbox.sms")}
      </button>
      <button type="button" className="tab" aria-pressed={mine} onClick={() => setMine(true)}>
        {t("staff.outbox.mine")}
      </button>
    </div>
  );

  // Keep the buttons mounted for keyboard focus. A previous response must never appear in the other feed.
  const { list: sent, load: loadSent, loadError: sentError } = useRefreshingList<OutboxOut>("/api/outbox");
  return (
    <div className="staff-page">
      <MessageHead count={mine ? undefined : sent?.length} mine={mine} />
      {switcher}
      <div className="records-panel">
        {mine ? <PersonalNotices /> : <Messages messages={sent} error={sentError} retry={loadSent} mine={false} />}
      </div>
    </div>
  );
}

function PersonalNotices() {
  const { list, load, loadError } = useRefreshingList<MessageOut>("/api/me/messages");
  const items = list?.filter((m) => m.channel === "in_app") ?? null;
  return <Messages messages={items} error={loadError} retry={load} mine />;
}

function MessageHead({ mine, count }: { mine: boolean; count?: number }) {
  const { t, tn } = useI18n();
  return (
    <StaffHead
      title={t(mine ? "staff.outbox.mine" : "shell.nav.outbox")}
      line={t(mine ? "staff.outbox.personal" : "staff.outbox.sub")}
      aside={count ? <p className="staff-stamp">{tn("staff.outbox.count", count)}</p> : null}
    />
  );
}

function Messages({ messages, error, retry, mine }: {
  messages: (MessageOut | OutboxOut)[] | null;
  error: unknown;
  retry: () => void;
  mine: boolean;
}): ReactNode {
  const { t, fmt } = useI18n();
  if (error != null) return <LoadFailed what={t(mine ? "staff.what.notices" : "staff.what.outbox")} error={error} onRetry={retry} />;
  if (!messages) return <p className="loading" role="status">{t(mine ? "common.notices.loading" : "staff.outbox.loading")}</p>;
  if (!messages.length) {
    return (
      <EmptyState picture={<Telephone className="empty-state-picture" />} title={t(mine ? "common.notices.empty" : "staff.outbox.empty")}>
        {mine ? null : t("staff.outbox.empty_text")}
      </EmptyState>
    );
  }

  return (
    <table className="table staff-table outbox" aria-label={t(mine ? "staff.outbox.mine" : "staff.outbox.table")}>
      <thead>
        <tr>
          <th scope="col" className="col-at">{t("staff.outbox.col.when")}</th>
          {!mine && <th scope="col" className="col-to">{t("staff.outbox.col.to")}</th>}
          <th scope="col" className="col-body">{t("staff.outbox.col.message")}</th>
        </tr>
      </thead>
      <tbody>
        {messages.map((m) => (
          <tr key={m.id}>
            <td className="col-at"><time dateTime={m.created_at}>{fmt.formatSgt(m.created_at)}</time></td>
            {"recipient_name" in m && <th scope="row" className="col-to">{m.recipient_name}</th>}
            <td className="col-body">{m.body}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
