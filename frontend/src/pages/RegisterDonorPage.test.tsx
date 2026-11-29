import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import App from "../App";
import { renderAt } from "../test/app";
import { expectNoEnglish } from "../test/chinese";
import { mockApi, reply, requestsTo } from "../test/mockApi";

const CENTRES = [
  { id: 1, name: "Demo Active Ageing Centre" },
  { id: 2, name: "Kampung Admiralty AAC" },
];
const DONOR = { id: 21, name: "Grace Ong", role: "donor", centre_id: 2 };
const GRACE_EMAIL = "grace@example.com"; // the seed's reserved domain (spec §11), taste-skill-ignore

function renderRegister() {
  window.history.pushState({}, "", "/register");
  render(<App />);
}

async function fillAndSubmit() {
  await userEvent.type(screen.getByLabelText("Your name"), "Grace Ong");
  await userEvent.type(screen.getByLabelText("Email"), GRACE_EMAIL);
  await userEvent.type(screen.getByLabelText("Password"), "give-rice-2026");
  await screen.findByRole("option", { name: "Kampung Admiralty AAC" }); // the centres have loaded
  await userEvent.selectOptions(screen.getByLabelText("Centre"), "Kampung Admiralty AAC");
  await userEvent.click(screen.getByRole("button", { name: "Create donor account" }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

test("a new donor registers, is signed in with the same details and lands on /donor", async () => {
  const fetchMock = mockApi({
    "GET /api/centres": CENTRES,
    "POST /api/auth/register-donor": reply(201, DONOR),
    "POST /api/auth/login": { access_token: "tok", token_type: "bearer", user: DONOR },
  });
  renderRegister();
  await fillAndSubmit();

  expect(await screen.findByRole("heading", { name: "My donations" })).toBeInTheDocument();
  expect(window.location.pathname).toBe("/donor");
  expect(requestsTo(fetchMock, "POST /api/auth/register-donor")).toEqual([
    { name: "Grace Ong", email: GRACE_EMAIL, password: "give-rice-2026", centre_id: 2, language: "en" },
  ]);
  expect(requestsTo(fetchMock, "POST /api/auth/login")).toEqual([{ email: GRACE_EMAIL, password: "give-rice-2026" }]);
});

test("an email already in use is reported and the donor stays on the form", async () => {
  mockApi({
    "GET /api/centres": CENTRES,
    "POST /api/auth/register-donor": reply(409, { error: "email_taken", message: "An account with this email already exists" }),
  });
  renderRegister();
  await fillAndSubmit();
  expect(await screen.findByRole("alert")).toHaveTextContent("An account with this email already exists");
  expect(window.location.pathname).toBe("/register");
});

test("the server's check of a field is shown in English as FastAPI words it, after the field's name", async () => {
  mockApi({
    "GET /api/centres": CENTRES,
    "POST /api/auth/register-donor": reply(422, {
      detail: [{ type: "value_error", loc: ["body", "email"], msg: "value is not a valid email address", input: "grace@example" }],
    }),
  });
  renderRegister();
  await fillAndSubmit();
  expect(await screen.findByRole("alert")).toHaveTextContent(/^email: value is not a valid email address$/);
  expect(window.location.pathname).toBe("/register");
});

test("the registration page keeps its title, its form and what a donor will see, beside the scene", async () => {
  mockApi({ "GET /api/centres": CENTRES });
  window.history.pushState({}, "", "/register");
  const { container } = render(<App />);
  const h1 = screen.getAllByRole("heading", { level: 1 });
  expect(h1).toHaveLength(1);
  expect(h1[0]).toHaveTextContent("Create a donor account");
  expect(screen.getByText("Pledge goods to a centre, then follow how many were received and given out")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "DailyHello" })).toHaveAttribute("href", "/");

  const form = screen.getByRole("region", { name: "Your details" });
  for (const label of ["Your name", "Email", "Password", "Centre"]) {
    expect(within(form).getByLabelText(label)).toBeInTheDocument();
  }
  expect(within(form).getByRole("button", { name: "Create donor account" })).toHaveAttribute("type", "submit");
  expect(within(form).getByRole("link", { name: "I already have an account" })).toHaveAttribute("href", "/login");

  const view = screen.getByRole("region", { name: "What you will see" });
  expect(within(view).getByRole("heading", { level: 2, name: "What you will see" })).toBeInTheDocument();
  expect(Array.from(view.querySelectorAll("dt")).map((dt) => dt.textContent)).toEqual([
    "Pledged",
    "Received",
    "Given out",
    "In stock",
    "Written off",
  ]);
  expect(within(view).getByText("Who received your goods stays private")).toBeInTheDocument();
  expect(within(view).getByText("Food needs at least 30 days before it expires, and electrical items must be new")).toBeInTheDocument();

  const scenes = container.querySelectorAll("svg.picture-scene");
  expect(scenes).toHaveLength(1);
  expect(scenes[0]).toHaveAttribute("aria-hidden", "true");
  // The centres arrive before the test ends, so the page's update is part of it (no act warning on a slow machine).
  await screen.findByRole("option", { name: "Kampung Admiralty AAC" });
});

describe("the donor registration page in Chinese has no English left", () => {
  const NAMES = ["Demo Active Ageing Centre", "Kampung Admiralty AAC", "Grace Ong", GRACE_EMAIL];

  async function fillInChinese() {
    await userEvent.type(screen.getByLabelText("您的姓名"), "Grace Ong");
    await userEvent.type(screen.getByLabelText("电邮"), GRACE_EMAIL);
    await userEvent.type(screen.getByLabelText("密码"), "give-rice-2026");
    await screen.findByRole("option", { name: "Kampung Admiralty AAC" });
    await userEvent.selectOptions(screen.getByLabelText("中心"), "Kampung Admiralty AAC");
    await userEvent.click(screen.getByRole("button", { name: "注册捐赠者账户" }));
  }

  test("while the centres load, and once they have", async () => {
    let release: (list: unknown) => void = () => {};
    mockApi({ "GET /api/centres": () => new Promise((resolve) => (release = resolve)) });
    const { container } = renderAt("/register", { lang: "zh" });
    expect(screen.getByRole("option", { name: "正在加载中心…" })).toBeInTheDocument();
    expectNoEnglish(container);
    release(CENTRES);
    expect(await screen.findByRole("option", { name: "请选择中心" })).toBeInTheDocument();
    expectNoEnglish(container, NAMES);
  });

  test("with the server's error shown", async () => {
    mockApi({
      "GET /api/centres": CENTRES,
      "POST /api/auth/register-donor": reply(409, { error: "email_taken", message: "这个电邮地址已经注册过账户了" }),
    });
    const { container } = renderAt("/register", { lang: "zh" });
    await fillInChinese();
    expect(await screen.findByRole("alert")).toHaveTextContent("这个电邮地址已经注册过账户了");
    expectNoEnglish(container, NAMES);
  });

  test("with the server's check of a field shown, and no English field name before it", async () => {
    // An address the browser accepts and the server's email check refuses (no dot after the @).
    mockApi({
      "GET /api/centres": CENTRES,
      "POST /api/auth/register-donor": reply(422, {
        detail: [{ type: "value_error", loc: ["body", "email"], msg: "请输入有效的电邮地址", input: "grace@example" }],
      }),
    });
    const { container } = renderAt("/register", { lang: "zh" });
    await fillInChinese();
    expect(await screen.findByRole("alert")).toHaveTextContent(/^请输入有效的电邮地址$/);
    expectNoEnglish(container, NAMES);
  });

  test("a donor who registers in Chinese gets an account in Chinese and lands on a Chinese /donor", async () => {
    // The server keeps the language it is sent ("en" when none), and the sign-in answers with the stored account.
    let stored = "en";
    const fetchMock = mockApi({
      "GET /api/centres": CENTRES,
      "POST /api/auth/register-donor": (body: { language?: string }) => {
        stored = body.language ?? "en";
        return reply(201, { ...DONOR, language: stored });
      },
      "POST /api/auth/login": () => ({ access_token: "tok", token_type: "bearer", user: { ...DONOR, language: stored } }),
    });
    renderAt("/register", { lang: "zh" });
    await fillInChinese();

    expect(await screen.findByRole("heading", { name: "我的捐赠" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/donor");
    expect(document.documentElement.lang).toBe("zh-Hans");
    expect(requestsTo(fetchMock, "POST /api/auth/register-donor")).toEqual([
      { name: "Grace Ong", email: GRACE_EMAIL, password: "give-rice-2026", centre_id: 2, language: "zh" },
    ]);
  });

  test("when the centres cannot be loaded", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const { container } = renderAt("/register", { lang: "zh" });
    expect(await screen.findByRole("alert")).toHaveTextContent("连不上服务器");
    expectNoEnglish(container);
  });
});
