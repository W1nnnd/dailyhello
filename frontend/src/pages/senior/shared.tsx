// Pieces the senior pages share: the centre's clock, money and meal words, the icons, the page frame and the home's
// tiles and check mark.
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";
import type { DemoClockOut, MealKind } from "../../api/types";
import { IconNext } from "../../components/icons";
import type { Key, Translate } from "../../i18n";
import { sgtHour, sgtTimeOfDay, TimeOfDay } from "../../utils/time";
import { useRefreshOnFocus } from "../../utils/useRefreshOnFocus";

/** "$4.00": Singapore dollars with two decimals. */
export function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/** A meal's words by dictionary key (`title` at the start of a line, `lower` inside a sentence) and its delivery window. */
export const MEAL_WORD: Record<MealKind, { title: Key; lower: Key; arrives: [string, string] }> = {
  lunch: { title: "common.meal.lunch", lower: "common.meal.lunch_lower", arrives: ["12:00", "13:00"] },
  dinner: { title: "common.meal.dinner", lower: "common.meal.dinner_lower", arrives: ["18:00", "19:00"] },
};

export function isMealKind(value: string | null): value is MealKind {
  return value === "lunch" || value === "dinner";
}

/** The centre's time (the demo centre runs on its own clock), carried forward between reads. */
export interface CentreClock {
  now: () => number; // epoch ms on the centre's clock
}

/** `undefined` while loading, `null` if the clock could not be read (callers fall back to plain wording). */
export function useCentreClock(): CentreClock | null | undefined {
  const [clock, setClock] = useState<CentreClock | null | undefined>(undefined);
  const latest = useRef(0);
  const load = useCallback(async () => {
    const id = ++latest.current;
    try {
      const out = await apiFetch<DemoClockOut>("/api/demo-clock");
      const read = Date.now();
      const at = Date.parse(out.now);
      if (id === latest.current) setClock({ now: () => at + (Date.now() - read) });
    } catch {
      if (id === latest.current) setClock(null);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useRefreshOnFocus(load);
  return clock;
}

/** "Good morning, Tan Ah Mei" by the centre's hour; "Hello, …" when the clock could not be read. */
export function greetingFor(clock: CentreClock | null, name: string, t: Translate): string {
  if (!clock) return t("senior.greeting.hello", { name });
  const hour = sgtHour(new Date(clock.now()).toISOString());
  if (hour < 12) return t("senior.greeting.morning", { name });
  if (hour < 18) return t("senior.greeting.afternoon", { name });
  return t("senior.greeting.evening", { name });
}

/** The time of day on the centre's clock, for the home's band and its scene: the same clock as the greeting. If the
 *  centre's clock cannot be read, the device's (the greeting then says "Hello", which fits any time). */
export function timeOfDayFor(clock: CentreClock | null): TimeOfDay {
  return sgtTimeOfDay(new Date(clock ? clock.now() : Date.now()).toISOString());
}

/** Whether a move that answers an action may play: not when the reader has asked the device for less motion. */
export function motionAllowed(): boolean {
  return !(typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

/**
 * One rule for every senior step: when a step opens, the focus moves to its heading (or, after the last step, to the
 * outcome), so a screen reader reads where the senior is. `stepKey` names the step; the element with `targetId` is
 * focused once per step, as soon as it is drawn (a step that is still loading has no heading yet, so the focus waits
 * for it). A chosen row unmounts with its step, so without this the focus would fall to <body>.
 */
export function useStepFocus(stepKey: string, targetId: string): void {
  const focused = useRef<string | null>(null);
  useEffect(() => {
    if (focused.current === stepKey) return;
    const target = document.getElementById(targetId);
    if (!target) return;
    target.focus();
    focused.current = stepKey;
  });
}

/** The page frame: a narrow, single column that every senior page shares. */
export function SeniorPage({ children }: { children: ReactNode }) {
  return <div className="senior-page">{children}</div>;
}

/** A service, by the tint and picture it has wherever it appears (docs/design-system.md, "Warmth and pictures"). */
export type Service = "meal" | "goods" | "away";

interface ServiceTileProps {
  to: string;
  service: Service;
  /** The service's picture from components/pictures (Bowl, ProvisionBag, Suitcase). */
  picture: ReactNode;
  /** Its words: the link's whole name. */
  children: ReactNode;
}

/** One of the senior's choices on the home: a large tile in its service's tint, with the service's picture, its words
 *  and a chevron. A link named by its words alone: the picture and the chevron are hidden from a screen reader. */
export function ServiceTile({ to, service, picture, children }: ServiceTileProps) {
  return (
    <Link to={to} className={`service-tile service-tile-${service}`}>
      {picture}
      <span className="service-tile-words">{children}</span>
      <IconNext />
    </Link>
  );
}

/** The tick of a check-in, beside "You checked in at 08:31": a green disc and a white tick, drawn once on the band when
 *  the senior has just checked in (senior.css). The words carry the meaning; the mark is hidden. */
export function CheckMark() {
  return (
    <svg className="check-mark" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <circle cx="20" cy="20" r="20" fill="var(--state-ok-ink)" />
      <path
        className="check-mark-tick"
        d="M11.5 20.5l6 6L29 14"
        pathLength={1}
        fill="none"
        stroke="var(--color-canvas)"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// The icons live in components/icons.tsx, shared with the family, volunteer and donor pages.
export {
  IconBack,
  IconBowl,
  IconBox,
  IconCheck,
  IconClock,
  IconMinus,
  IconNext,
  IconPerson,
  IconPlus,
  IconSunrise,
} from "../../components/icons";
