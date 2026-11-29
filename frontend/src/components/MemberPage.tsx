// The frame the family, volunteer and donor pages share: the page's band (components/pictures, PageBand), then blocks
// on the staff type scale. `narrow` is the phone-first single column (family, volunteers); the donor page uses the
// full grid.
import { ReactNode } from "react";

import { useI18n } from "../i18n";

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
