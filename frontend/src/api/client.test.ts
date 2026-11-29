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

test("a 401 that is not an invalid token does not sign the user out", async () => {
  sessionStorage.setItem(TOKEN_KEY, "abc");
  mockFetch(401, { error: "wrong_secret", message: "Secret is incorrect" });
  const err = await apiFetch("/api/items/1/confirm").catch((e) => e);
  expect(err).toMatchObject({ status: 401, error: "wrong_secret" });
  expect(sessionStorage.getItem(TOKEN_KEY)).toBe("abc");
});

test("domain errors keep their code and message", async () => {
  mockFetch(409, { error: "item_full", message: "This item already has 4 entries" });
  const err = await apiFetch("/api/items/1/join").catch((e) => e);
  expect(err).toMatchObject({ status: 409, error: "item_full", message: "This item already has 4 entries" });
});

test("validation errors become a readable message", async () => {
  mockFetch(422, { detail: [{ loc: ["body", "secret"], msg: "String should have at least 8 characters" }] });
  const err = await apiFetch("/api/items").catch((e) => e);
  expect(err).toMatchObject({ status: 422, error: "validation_error", message: "secret: String should have at least 8 characters" });
});

test("a validation error asked for in Chinese names no field: the server's Chinese sentences alone, joined in Chinese", async () => {
  mockFetch(422, {
    detail: [
      { loc: ["body", "email"], msg: "请输入有效的电邮地址" },
      { loc: ["body", "password"], msg: "至少需要 8 个字符" },
    ],
  });
  const err = (await apiFetch("/api/auth/register-donor", { headers: { "Accept-Language": "zh" } }).catch((e) => e)) as ApiError;
  expect(err).toMatchObject({ status: 422, error: "validation_error", message: "请输入有效的电邮地址；至少需要 8 个字符" });
  expect(err.fields).toEqual({ email: "请输入有效的电邮地址", password: "至少需要 8 个字符" });
});

test("validation errors list the fields that failed, so a form can show each one beside its field", async () => {
  mockFetch(422, {
    detail: [
      { loc: ["body", "phone"], msg: "Value error, Phone must be +65 followed by 8 digits" },
      { loc: ["body", "x"], msg: "Input should be greater than or equal to 2000" },
      { loc: ["body"], msg: "Value error, The check-in window must end after it starts" },
    ],
  });
  const err = (await apiFetch("/api/seniors").catch((e) => e)) as ApiError;
  expect(err.fields).toEqual({
    phone: "Value error, Phone must be +65 followed by 8 digits",
    x: "Input should be greater than or equal to 2000",
    "": "Value error, The check-in window must end after it starts",
  });
});

test("a domain error has no field list", async () => {
  mockFetch(409, { error: "phone_taken", message: "An account with this phone number already exists" });
  const err = (await apiFetch("/api/seniors").catch((e) => e)) as ApiError;
  expect(err.fields).toEqual({});
});

test("every request says which language the reader reads", async () => {
  const fetchMock = mockFetch(200, []);
  await apiFetch("/api/items");
  expect((fetchMock.mock.calls[0][1].headers as Headers).get("Accept-Language")).toBe("en");
});
