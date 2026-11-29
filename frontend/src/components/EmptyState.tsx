// The empty state every member and staff list shares. Its styles stay in styles/member.css, with the member pages'
// other parts: styles are global sheets by area (main.tsx), and the staff record's sheet, loaded after it, adjusts it.
import { ReactNode } from "react";

import { Words } from "./Keep";

/** A designed empty panel: a picture from the set beside a line and what will appear here, left-aligned; under them,
 *  when there is one, the action that fills it (`action`, a button or a link). */
export default function EmptyState({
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
