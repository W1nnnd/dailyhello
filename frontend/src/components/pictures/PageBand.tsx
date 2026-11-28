// The band at the top of a senior's or a member's page: the page's h1, one line of context, and the page's picture
// on a field of its tint. One band per page; staff pages have a plain header instead. Sizes and how it folds on a
// phone are in pictures.css; when to use which tone is in docs/design-system.md, "Warmth and pictures".
import { ReactNode } from "react";

/** A band's tint says what the page is about: the time of day (with the block scene), or one service. */
export type BandTone = "morning" | "day" | "evening" | "meal" | "goods" | "away" | "visit";

interface PageBandProps {
  /** The page's title: the band renders it as the page's one h1. */
  title: ReactNode;
  /** One line of context under the title. */
  lead?: ReactNode;
  /** A picture from components/pictures: the scene, or one spot picture. */
  picture?: ReactNode;
  /** Required: what the page is about decides the tint, so a band never takes a service's colour by accident. */
  tone: BandTone;
  /** A status line or one action, under the lead. */
  children?: ReactNode;
  /** The page's own hook for its styles (the senior home's check-in answer). */
  className?: string;
  /** The h1's id, for a list or a region the page names by its title (the volunteer's "My tasks"). */
  titleId?: string;
}

export function PageBand({ title, lead, picture, tone, children, className, titleId }: PageBandProps) {
  return (
    <header className={["page-band", `page-band-${tone}`, className].filter(Boolean).join(" ")}>
      <div className="page-band-words">
        <h1 id={titleId}>{title}</h1>
        {lead && <p className="page-band-lead">{lead}</p>}
      </div>
      {children && <div className="page-band-extra">{children}</div>}
      {picture && <div className="page-band-picture">{picture}</div>}
    </header>
  );
}
