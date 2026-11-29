// The staff pages' one page header: the page's h1 at the staff heading size, the line under it (a count, the day's
// finding or what the page holds), and at its right the page's main action or its stamp. Every staff page uses it;
// a senior's record opens on the senior instead (RecordHead), with the same h1 and the same order.
import { ReactNode, Ref } from "react";

export default function StaffHead({
  title,
  line,
  aside,
  asideIsAction = false,
  headingRef,
}: {
  title: ReactNode;
  line?: ReactNode; // empty while there is nothing to say: the line keeps its height, so nothing under it jumps
  aside?: ReactNode; // the page's main action (a button or a link), or its stamp
  asideIsAction?: boolean; // an action sits on the title block's centre line; a stamp on the title's own line
  headingRef?: Ref<HTMLHeadingElement>; // the board moves the focus here when the row that had it is gone
}) {
  return (
    <header className={asideIsAction ? "staff-head staff-head-action" : "staff-head"}>
      <div className="staff-answer">
        <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>
          {title}
        </h1>
        <p className="staff-answer-rest" aria-hidden={line ? undefined : true}>
          {line ?? ""}
        </p>
      </div>
      {aside}
    </header>
  );
}
