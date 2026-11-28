// What every picture shares (docs/design-system.md, "Warmth and pictures"): inline SVG, flat fills from the tokens,
// details in charcoal with a 2px round stroke at the picture's natural size, hidden from assistive technology
// and never focusable. A picture is decoration beside words that already say it, so it has no name.
import { ReactNode } from "react";

export interface PictureProps {
  /** Sizes the picture, in rem (pictures.css has the defaults). */
  className?: string;
}

export const LINE = "var(--color-charcoal)";

interface FrameProps extends PictureProps {
  kind: "spot" | "scene";
  viewBox: string;
  /** How the box is fitted when its shape is not the drawing's. */
  fit?: string;
  /** The scene's time of day, for the page's styles and the tests. */
  time?: string;
  /** Which picture this is (`data-picture`), for the pages' tests: never shown and never read out. */
  name?: string;
  children: ReactNode;
}

export function Frame({ kind, viewBox, fit, time, name, className, children }: FrameProps) {
  return (
    <svg
      className={["picture", `picture-${kind}`, className].filter(Boolean).join(" ")}
      viewBox={viewBox}
      preserveAspectRatio={fit}
      data-time={time}
      data-picture={name}
      fill="none"
      stroke={LINE}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** A spot picture: one object on a 96 by 96 box, read at 48px and up. `name` says which it is (`data-picture`). */
export function Spot({ name, className, children }: PictureProps & { name: string; children: ReactNode }) {
  return (
    <Frame kind="spot" viewBox="0 0 96 96" name={name} className={className}>
      {children}
    </Frame>
  );
}
