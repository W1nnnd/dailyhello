// Pieces the three senior pages share: the centre's clock, money and meal words, the icons and the page frame.
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";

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
 * Moves the focus to the element with `targetId` (a step heading, or an outcome) whenever `stepKey` changes after
 * the senior has acted. A chosen row unmounts with its step, so without this the focus would fall to <body>.
 * Returns the function to call when the senior acts; the first render keeps the focus where the browser put it.
 */
export function useStepFocus(stepKey: string, targetId: string): () => void {
  const acted = useRef(false);
  useEffect(() => {
    if (acted.current) document.getElementById(targetId)?.focus();
  }, [stepKey, targetId]);
  return useCallback(() => {
    acted.current = true;
  }, []);
}

/** The page frame: a narrow, single column that every senior page shares. */
export function SeniorPage({ children }: { children: ReactNode }) {
  return <div className="senior-page">{children}</div>;
}

/* Icons: 24px line icons on the text colour, always beside a word. */
function Svg({ children, size = 24 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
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

export const IconCheck = () => (
  <Svg>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
);
export const IconBack = () => (
  <Svg>
    <path d="M15 5l-7 7 7 7" />
  </Svg>
);
export const IconNext = () => (
  <Svg>
    <path d="M9 5l7 7-7 7" />
  </Svg>
);
export const IconBowl = () => (
  <Svg>
    <path d="M3 11h18a9 9 0 0 1-18 0z" />
    <path d="M8 7c0-1.5 1-1.5 1-3M12 7c0-1.5 1-1.5 1-3M16 7c0-1.5 1-1.5 1-3" />
  </Svg>
);
export const IconPerson = () => (
  <Svg>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21a8 8 0 0 1 16 0" />
  </Svg>
);
export const IconBox = () => (
  <Svg>
    <path d="M3 7.5L12 3l9 4.5v9L12 21l-9-4.5z" />
    <path d="M3 7.5L12 12l9-4.5M12 12v9" />
  </Svg>
);
export const IconClock = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Svg>
);
export const IconMinus = () => (
  <Svg>
    <path d="M5 12h14" />
  </Svg>
);
export const IconPlus = () => (
  <Svg>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);
