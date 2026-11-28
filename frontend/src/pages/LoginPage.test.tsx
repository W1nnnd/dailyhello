import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { TOKEN_KEY } from "../api/client";
import App from "../App";
import { renderAt } from "../test/app";
import { expectNoEnglish } from "../test/chinese";
import { mockApi, reply, requestsTo } from "../test/mockApi";

const SENIOR = { id: 11, name: "Tan Ah Lian", role: "senior", centre_id: 1 };
const VOLUNTEER = { id: 13, name: "Ahmad Ismail", role: "volunteer", centre_id: 1 };
const AHMAD_EMAIL = "ahmad@example.com"; // the seed's reserved domain (spec §11), taste-skill-ignore

function renderLogin(path = "/login") {
  window.history.pushState({}, "", path);
  render(<App />);
}

async function signInAsSenior(phone: string, pin: string) {
  await userEvent.click(screen.getByRole("button", { name: "Seniors" }));
  await userEvent.type(screen.getByLabelText("Phone number"), phone);
  await userEvent.type(screen.getByLabelText("PIN"), pin);
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

async function signInWithEmail(email: string, password: string) {
  await userEvent.type(screen.getByLabelText("Email"), email);
  await userEvent.type(screen.getByLabelText("Password"), password);
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

test("senior mode signs in with phone and PIN and lands on /senior", async () => {
  const fetchMock = mockApi({ "POST /api/auth/senior-login": { access_token: "tok", token_type: "bearer", user: SENIOR } });
  renderLogin();
  await signInAsSenior("8000 0001", "135790");

  expect(await screen.findByRole("heading", { name: /Tan Ah Lian/ })).toBeInTheDocument();
  expect(window.location.pathname).toBe("/senior");
  expect(requestsTo(fetchMock, "POST /api/auth/senior-login")).toEqual([{ phone: "+6580000001", pin: "135790" }]);
  expect(sessionStorage.getItem(TOKEN_KEY)).toBe("tok");
});

test("the PIN field is a masked 6-digit number pad", async () => {
  mockApi({});
  renderLogin("/login?mode=senior");
  const pin = await screen.findByLabelText("PIN");
  expect(pin).toHaveAttribute("type", "password");
  expect(pin).toHaveAttribute("inputmode", "numeric");
  expect(pin).toHaveAttribute("autocomplete", "one-time-code");
  expect(pin).toHaveAttribute("maxlength", "6");
});

test("a full +65 number typed by the senior is sent once, without spaces", async () => {
  const fetchMock = mockApi({ "POST /api/auth/senior-login": { access_token: "tok", token_type: "bearer", user: SENIOR } });
  renderLogin();
  await signInAsSenior("+65 8000 0001", "135790");
  await screen.findByRole("heading", { name: /Tan Ah Lian/ });
  expect(requestsTo(fetchMock, "POST /api/auth/senior-login")).toEqual([{ phone: "+6580000001", pin: "135790" }]);
});

test("a wrong PIN says the phone number or PIN is incorrect", async () => {
  mockApi({ "POST /api/auth/senior-login": reply(401, { error: "invalid_credentials", message: "Phone or PIN is incorrect" }) });
  renderLogin();
  await signInAsSenior("80000001", "111111");
  expect(await screen.findByRole("alert")).toHaveTextContent("Phone number or PIN is incorrect");
  expect(window.location.pathname).toBe("/login");
});

test("a locked senior account is told to wait or ask the centre", async () => {
  mockApi({ "POST /api/auth/senior-login": reply(423, { error: "account_locked", message: "Too many wrong attempts" }) });
  renderLogin();
  await signInAsSenior("80000001", "111111");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Too many tries. Please wait 15 minutes, or ask the centre to reset your PIN",
  );
});

test("a short PIN is caught before it is sent", async () => {
  const fetchMock = mockApi({});
  renderLogin();
  await signInAsSenior("80000001", "2468");
  expect(await screen.findByRole("alert")).toHaveTextContent("Enter your 6-digit PIN");
  expect(requestsTo(fetchMock, "POST /api/auth/senior-login")).toHaveLength(0);
});

test("email mode signs in and lands on the person's home", async () => {
  const fetchMock = mockApi({ "POST /api/auth/login": { access_token: "tok", token_type: "bearer", user: VOLUNTEER } });
  renderLogin();
  await signInWithEmail(AHMAD_EMAIL, "test-pass-1");
  expect(await screen.findByRole("heading", { name: "My tasks" })).toBeInTheDocument();
  expect(window.location.pathname).toBe("/volunteer");
  expect(requestsTo(fetchMock, "POST /api/auth/login")).toEqual([{ email: AHMAD_EMAIL, password: "test-pass-1" }]);
});

test("a wrong password says the email or password is incorrect", async () => {
  mockApi({ "POST /api/auth/login": reply(401, { error: "invalid_credentials", message: "Email or password is incorrect" }) });
  renderLogin();
  await signInWithEmail(AHMAD_EMAIL, "wrong-pass");
  expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is incorrect");
});

test("the email mode links donors to registration", async () => {
  mockApi({});
  renderLogin();
  expect(screen.getByRole("link", { name: "Create a donor account" })).toHaveAttribute("href", "/register");
});

test("the sign-in page shows the centre's day, with the morning check-in first", async () => {
  mockApi({});
  renderLogin("/login?mode=senior");
  const day = await screen.findByRole("region", { name: "Every day at the centre" });
  const times = Array.from(day.querySelectorAll("dt")).map((dt) => dt.textContent);
  expect(times).toEqual(["07:00 to 10:00", "10:30", "12:00 to 13:00", "15:30", "18:00 to 19:00"]);
});

test("the email tab shows a short label on narrow screens but keeps its full name", async () => {
  mockApi({});
  renderLogin("/login?mode=senior");
  const tab = screen.getByRole("button", { name: "Staff, volunteers, family and donors" });
  expect(within(tab).getByText("Staff and others")).toBeInTheDocument();
  expect(within(tab).getByText("Staff, volunteers, family and donors")).toBeInTheDocument();
});

describe("the sign-in page in Chinese has no English left", () => {
  test("in email mode, with a wrong password shown", async () => {
    mockApi({ "POST /api/auth/login": reply(401, { error: "invalid_credentials", message: "电子邮箱或密码不正确" }) });
    const { container } = renderAt("/login", { lang: "zh" });
    expectNoEnglish(container);
    await userEvent.type(screen.getByLabelText("电子邮箱"), AHMAD_EMAIL);
    await userEvent.type(screen.getByLabelText("密码"), "wrong-pass");
    await userEvent.click(screen.getByRole("button", { name: "登录" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("电子邮箱或密码不对");
    expectNoEnglish(container, [AHMAD_EMAIL]);
  });

  test("in senior mode, with each of its errors", async () => {
    let answer = reply(423, { error: "account_locked", message: "试错次数太多" });
    mockApi({ "POST /api/auth/senior-login": () => answer });
    const { container } = renderAt("/login?mode=senior", { lang: "zh" });
    expectNoEnglish(container);

    await userEvent.type(screen.getByLabelText("手机号码"), "800");
    await userEvent.click(screen.getByRole("button", { name: "登录" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("请输入您手机号码的 8 位数字");
    expectNoEnglish(container);

    await userEvent.type(screen.getByLabelText("手机号码"), "00001");
    await userEvent.type(screen.getByLabelText("6 位数字密码"), "2468");
    await userEvent.click(screen.getByRole("button", { name: "登录" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("请输入您的 6 位数字密码");
    expectNoEnglish(container);

    await userEvent.type(screen.getByLabelText("6 位数字密码"), "13");
    await userEvent.click(screen.getByRole("button", { name: "登录" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("请等 15 分钟");
    expectNoEnglish(container);

    answer = reply(401, { error: "invalid_credentials", message: "手机号码或密码不正确" });
    await userEvent.click(screen.getByRole("button", { name: "登录" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("手机号码或 6 位数字密码不对");
    expectNoEnglish(container);
  });

  test("when the server cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const { container } = renderAt("/login", { lang: "zh" });
    await userEvent.type(screen.getByLabelText("电子邮箱"), AHMAD_EMAIL);
    await userEvent.type(screen.getByLabelText("密码"), "a-pass");
    await userEvent.click(screen.getByRole("button", { name: "登录" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("连不上服务器");
    expectNoEnglish(container, [AHMAD_EMAIL]);
  });
});

test("an error already shown is rewritten when the language switches", async () => {
  const fetchMock = mockApi({});
  renderLogin("/login?mode=senior");
  await signInAsSenior("80000001", "2468");
  expect(await screen.findByRole("alert")).toHaveTextContent("Enter your 6-digit PIN");
  await userEvent.click(screen.getByRole("button", { name: "切换到中文" }));
  expect(screen.getByRole("alert")).toHaveTextContent("请输入您的 6 位数字密码");
  expect(requestsTo(fetchMock, "POST /api/auth/senior-login")).toHaveLength(0);
});
