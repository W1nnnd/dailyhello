import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { TOKEN_KEY } from "../api/client";
import App from "../App";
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
  await signInAsSenior("8000 0001", "246810");

  expect(await screen.findByRole("heading", { name: /Tan Ah Lian/ })).toBeInTheDocument();
  expect(window.location.pathname).toBe("/senior");
  expect(requestsTo(fetchMock, "POST /api/auth/senior-login")).toEqual([{ phone: "+6580000001", pin: "246810" }]);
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
  await signInAsSenior("+65 8000 0001", "246810");
  await screen.findByRole("heading", { name: /Tan Ah Lian/ });
  expect(requestsTo(fetchMock, "POST /api/auth/senior-login")).toEqual([{ phone: "+6580000001", pin: "246810" }]);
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
  await signInWithEmail(AHMAD_EMAIL, "demo-pass-2026");
  expect(await screen.findByRole("heading", { name: "My tasks" })).toBeInTheDocument();
  expect(window.location.pathname).toBe("/volunteer");
  expect(requestsTo(fetchMock, "POST /api/auth/login")).toEqual([{ email: AHMAD_EMAIL, password: "demo-pass-2026" }]);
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
