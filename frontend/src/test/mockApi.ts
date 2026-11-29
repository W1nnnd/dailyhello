// Test helper: stubs fetch with a table of "METHOD /path" → response, so a test can drive whole pages.

export class Reply {
  constructor(
    public status: number,
    public body: unknown,
  ) {}
}

/** A non-200 (or explicit) response, e.g. `reply(401, { error: "invalid_credentials", message: "..." })`. */
export function reply(status: number, body: unknown = null): Reply {
  return new Reply(status, body);
}

function respond(status: number, body: unknown): Response {
  if (status === 204) return new Response(null, { status });
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function keyOf(input: RequestInfo | URL, init: RequestInit = {}, withQuery = false): string {
  const url = new URL(String(input), "http://localhost");
  return `${(init.method ?? "GET").toUpperCase()} ${url.pathname}${withQuery ? url.search : ""}`;
}

/** Each route answers with a body (200), a `reply(...)`, or a (possibly async) function of the parsed request body
 *  (and the request itself, for its headers) returning either.
 *  A key with a query ("GET /api/me/meal-options?meal=lunch") wins over the same path without one. */
export function mockApi(routes: Record<string, unknown>) {
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const exact = keyOf(input, init, true);
    const key = exact in routes ? exact : keyOf(input, init);
    if (!(key in routes)) return respond(404, { error: "not_found", message: `No mock for ${key}` });
    let handler = routes[key];
    // A handler may be async, so a test can hold one response back and release it later.
    if (typeof handler === "function") handler = await handler(init.body ? JSON.parse(String(init.body)) : undefined, init);
    return handler instanceof Reply ? respond(handler.status, handler.body) : respond(200, handler);
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

/** The parsed JSON bodies of every request the mock received for `key`, e.g. "POST /api/demo-clock". */
export function requestsTo(fn: ReturnType<typeof mockApi>, key: string): unknown[] {
  return fn.mock.calls
    .filter(([input, init]) => keyOf(input, init) === key)
    .map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : undefined));
}

/** The language a request asked the server to answer in (its Accept-Language). */
export function askedIn(init: RequestInit): string | null {
  return new Headers(init.headers).get("Accept-Language");
}
