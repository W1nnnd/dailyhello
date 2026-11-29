// The frame the family, volunteer and donor pages share: the page's band (components/pictures, PageBand), then blocks
// on the staff type scale. `narrow` is the phone-first single column (family, volunteers); the donor page uses the
// full grid.
import { ReactNode } from "react";

import { useI18n } from "../i18n";
import { Words } from "./Keep";

export function MemberPage({ narrow = false, children }: { narrow?: boolean; children: ReactNode }) {
  return <div className={narrow ? "member-page member-narrow" : "member-page"}>{children}</div>;
}

/** A load that failed: what happened, and a way to try again. */
export function LoadFailed({ text, onRetry }: { text: string; onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="member-stack">
      <p className="alert" role="alert">
        {text}
      </p>
      <button type="button" className="btn btn-secondary member-retry" onClick={onRetry}>
        {t("common.try_again")}
      </button>
    </div>
  );
}

/** A designed empty panel: a picture from the set beside a line and what will appear here, left-aligned; under them,
 *  when there is one, the action that fills it (`action`, a button or a link). */
export function EmptyState({
  picture,
  title,
  children,
  action,
}: {
  picture: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      {picture}
      <div className="empty-state-words">
        <p className="empty-state-title">
          <Words text={title} />
        </p>
        {typeof children === "string" ? (
          <p className="empty-state-text">
            <Words text={children} />
          </p>
        ) : (
          children && <p className="empty-state-text">{children}</p>
        )}
        {action && <div className="empty-state-action">{action}</div>}
      </div>
    </div>
  );
}
