// Pieces the three senior pages share: the centre's clock, money and meal words, the icons and the page frame.
import { ReactNode, useEffect, useRef, useState } from "react";

import { apiFetch } from "../../api/client";
import type { DemoClockOut, MealKind } from "../../api/types";
import { sgtHour } from "../../utils/time";

/** "$4.00": Singapore dollars with two decimals. */
export function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export const MEAL_WORD: Record<MealKind, { title: string; lower: string; arrives: [string, string] }> = {
  lunch: { title: "Lunch", lower: "lunch", arrives: ["12:00", "13:00"] },
  dinner: { title: "Dinner", lower: "dinner", arrives: ["18:00", "19:00"] },
};

export function isMealKind(value: string | null): value is MealKind {
  return value === "lunch" || value === "dinner";
}

/** The centre's time (the demo centre runs on its own clock), read once and carried forward with the page. */
export interface CentreClock {
  now: () => number; // epoch ms on the centre's clock
}

/** `undefined` while loading, `null` if the clock could not be read (callers fall back to plain wording). */
export function useCentreClock(): CentreClock | null | undefined {
  const [clock, setClock] = useState<CentreClock | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    apiFetch<DemoClockOut>("/api/demo-clock")
      .then((out) => {
        const read = Date.now();
        const at = Date.parse(out.now);
        if (live) setClock({ now: () => at + (Date.now() - read) });
      })
      .catch(() => live && setClock(null));
    return () => {
      live = false;
    };
  }, []);
  return clock;
}

export function greetingFor(clock: CentreClock | null): string {
  if (!clock) return "Hello";
  const hour = sgtHour(new Date(clock.now()).toISOString());
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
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

// The icons live in components/icons.tsx, shared with the family, volunteer and donor pages.
export { IconBack, IconBowl, IconBox, IconCheck, IconClock, IconMinus, IconNext, IconPerson, IconPlus } from "../../components/icons";
