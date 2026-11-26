import { ApiError, apiFetch, TOKEN_KEY } from "./client";

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

test("attaches bearer token and JSON content type", async () => {
  sessionStorage.setItem(TOKEN_KEY, "abc");
  const fetchMock = mockFetch(200, { ok: true });
  await expect(apiFetch("/api/items", { method: "POST", body: JSON.stringify({ a: 1 }) })).resolves.toEqual({ ok: true });
  const headers = fetchMock.mock.calls[0][1].headers as Headers;
  expect(headers.get("Authorization")).toBe("Bearer abc");
  expect(headers.get("Content-Type")).toBe("application/json");
});

test("sends no Authorization header without a token", async () => {
  const fetchMock = mockFetch(200, []);
  await apiFetch("/api/items");
  expect((fetchMock.mock.calls[0][1].headers as Headers).has("Authorization")).toBe(false);
});

test("401 clears token", async () => {
  sessionStorage.setItem(TOKEN_KEY, "abc");
  mockFetch(401, { error: "invalid_token", message: "Please sign in." });
  await expect(apiFetch("/api/auth/me")).rejects.toBeInstanceOf(ApiError);
  expect(sessionStorage.getItem(TOKEN_KEY)).toBeNull();
});

test("a wrong signing password (401) does not sign the user out", async () => {
  sessionStorage.setItem(TOKEN_KEY, "abc");
  mockFetch(401, { error: "wrong_password", message: "Password is incorrect" });
  const err = await apiFetch("/api/meetings/1/responses").catch((e) => e);
  expect(err).toMatchObject({ status: 401, error: "wrong_password" });
  expect(sessionStorage.getItem(TOKEN_KEY)).toBe("abc");
});

test("domain errors keep their code and message", async () => {
  mockFetch(409, { error: "group_full", message: "This group already has 4 members" });
  const err = await apiFetch("/api/join").catch((e) => e);
  expect(err).toMatchObject({ status: 409, error: "group_full", message: "This group already has 4 members" });
});

test("validation errors become a readable message", async () => {
  mockFetch(422, { detail: [{ loc: ["body", "password"], msg: "String should have at least 8 characters" }] });
  const err = await apiFetch("/api/auth/register").catch((e) => e);
  expect(err).toMatchObject({ status: 422, error: "validation_error", message: "password: String should have at least 8 characters" });
});
