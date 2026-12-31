import { useCallback, useEffect, useRef, useState } from "react";

import { useRefreshOnFocus } from "../utils/useRefreshOnFocus";
import { apiFetch } from "./client";

/** Lists changed by another role. Explicit loads take precedence over optional visible-tab polls. */
export function useRefreshingList<T>(path: string, reloadKey = 0, pollMs = 0) {
  const [list, setList] = useState<T[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const pending = useRef<{ poll?: AbortController }>();

  const read = useCallback(async (background: boolean) => {
    if (background && (document.hidden || pending.current)) return;
    pending.current?.poll?.abort();
    const request = { poll: background ? new AbortController() : undefined };
    pending.current = request;
    if (!background) setLoadError(null);
    try {
      const items = await apiFetch<T[]>(path, { signal: request.poll?.signal });
      if (request !== pending.current || request.poll?.signal.aborted) return;
      setList(items);
      setLoadError(null);
    } catch (err) {
      // Failed polls keep the last result (or retry prompt) intact until a read succeeds.
      if (!background && request === pending.current) setLoadError(err);
    } finally {
      if (request === pending.current) pending.current = undefined;
    }
  }, [path]);

  const load = useCallback(() => read(false), [read]);
  useEffect(() => {
    load();
  }, [load, reloadKey]);
  useRefreshOnFocus(load);

  useEffect(() => {
    if (!pollMs) return;
    let timer: number | undefined;
    function stop() {
      window.clearInterval(timer);
      pending.current?.poll?.abort();
    }
    function schedule() {
      stop();
      if (!document.hidden) timer = window.setInterval(() => read(true), pollMs);
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [pollMs, read]);

  return { list, loadError, load };
}
