// The frame the family, volunteer and donor pages share: a title, then blocks on the staff type scale.
// `narrow` is the phone-first single column (family, volunteers); the donor page uses the full grid.
import { ReactNode } from "react";

export function MemberPage({ narrow = false, children }: { narrow?: boolean; children: ReactNode }) {
  return <div className={narrow ? "member-page member-narrow" : "member-page"}>{children}</div>;
}

export function MemberHead({ title, sub }: { title: string; sub?: string }) {
  return (
    <header className="member-head">
      <h1>{title}</h1>
      {sub && <p className="sub">{sub}</p>}
    </header>
  );
}

/** A load that failed: what happened, and a way to try again. */
export function LoadFailed({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="member-stack">
      <p className="alert" role="alert">
        {text}
      </p>
      <button type="button" className="btn btn-secondary member-retry" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

/** A designed empty panel: an icon, a line, and what will happen next. */
export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <span className="empty-state-icon">{icon}</span>
      <p className="empty-state-title">{title}</p>
      {children && <p className="empty-state-text">{children}</p>}
    </div>
  );
}
