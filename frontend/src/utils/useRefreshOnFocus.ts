import { useEffect } from "react";

import { REHEARSAL_CHANGE } from "../api/client";
import { DEMO_CLOCK_EVENT } from "../components/DemoClock";
import { rehearsal } from "../demoRoles";

/** Re-read server state when returning from another tab or moving the clock here.
 *  The page stays mounted so input, scroll position and keyboard focus survive. */
export function useRefreshOnFocus(refresh: () => void) {
  useEffect(() => {
    const onChange = (e: StorageEvent) => {
      if (e.key === REHEARSAL_CHANGE) refresh();
    };
    if (rehearsal) window.addEventListener("storage", onChange);
    window.addEventListener("focus", refresh);
    window.addEventListener(DEMO_CLOCK_EVENT, refresh);
    return () => {
      if (rehearsal) window.removeEventListener("storage", onChange);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(DEMO_CLOCK_EVENT, refresh);
    };
  }, [refresh]);
}
