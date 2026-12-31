import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { TOKEN_KEY } from "./api/client";
import type { DemoClockOut, Role, UserOut } from "./api/types";
import App from "./App";
import { mockApi, requestsTo } from "./test/mockApi";
import { testUser } from "./test/users";

const USERS: Record<Role, UserOut> = {
  senior: testUser({ id: 11, name: "Tan Ah Lian", role: "senior", centre_id: 1 }),
  family: testUser({ id: 12, name: "Lim Mei Ling", role: "family", centre_id: 1 }),
  volunteer: testUser({ id: 13, name: "Ahmad Ismail", role: "volunteer", centre_id: 1 }),
  donor: testUser({ id: 14, name: "Grace Ong", role: "donor", centre_id: 1 }),
  staff: testUser({ id: 15, name: "Priya Nair", role: "staff", centre_id: 1 }),
};

const HOMES: Record<Role, { path: string; title: string | RegExp }> = {
  senior: { path: "/senior", title: /Tan Ah Lian/ }, // the greeting: "Good morning, Tan Ah Lian"
  family: { path: "/family", title: "Family updates" },
  volunteer: { path: "/volunteer", title: "My tasks" },
  donor: { path: "/donor", title: "My donations" },
  staff: { path: "/staff", title: "Today" },
};

// 00:30 UTC on 1 Dec is 08:30 on 1 Dec in Singapore.
const DEMO_0830: DemoClockOut = { now: "2026-12-01T00:30:00Z", offset_minutes: -90, is_demo: true };
const REAL_CENTRE: DemoClockOut = { now: "2026-12-01T00:30:00Z", offset_minutes: 0, is_demo: false };

function signedInAs(role: Role, routes: Record<string, unknown> = {}) {
  sessionStorage.setItem(TOKEN_KEY, "token");
  return mockApi({ "GET /api/auth/me": USERS[role], "GET /api/demo-clock": REAL_CENTRE, ...routes });
}

function renderAt(path: string) {
  window.history.pushState({}, "", path);
  return render(<App />);
}

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

test("each role lands on its own home", async () => {
  for (const role of Object.keys(USERS) as Role[]) {
    signedInAs(role);
    const { unmount } = renderAt("/");
    expect(await screen.findByRole("heading", { name: HOMES[role].title })).toBeInTheDocument();
    expect(window.location.pathname).toBe(HOMES[role].path);
    unmount();
    vi.unstubAllGlobals();
  }
});

test("a family member opening /staff is sent to /family", async () => {
  signedInAs("family");
  renderAt("/staff");
  expect(await screen.findByRole("heading", { name: "Family updates" })).toBeInTheDocument();
  expect(window.location.pathname).toBe("/family");
});

test("a signed-out visitor opening a role page is sent to sign in", async () => {
  mockApi({});
  renderAt("/staff/stock");
  expect(await screen.findByRole("button", { name: "Sign in" })).toBeInTheDocument();
  expect(window.location.pathname).toBe("/login");
});

test("every staff page has its own route and title", async () => {
  const pages: [string, string][] = [
    ["/staff", "Today"],
    ["/staff/seniors", "Seniors"],
    ["/staff/seniors/7", "Senior record"],
    ["/staff/seniors/new", "Enrol a senior"],
    ["/staff/tasks", "Tasks"],
    ["/staff/stock", "Stock"],
    ["/staff/outbox", "Outbox"],
    ["/staff/audit", "Activity"],
  ];
  for (const [path, title] of pages) {
    signedInAs("staff");
    const { unmount } = renderAt(path);
    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument();
    expect(window.location.pathname).toBe(path);
    unmount();
    vi.unstubAllGlobals();
  }
});

test("staff see the staff navigation, their name and Sign out", async () => {
  signedInAs("staff");
  renderAt("/staff");
  const nav = await screen.findByRole("navigation", { name: "Staff" });
  const links = within(nav).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]);
  expect(links).toEqual([
    ["Today", "/staff"],
    ["Seniors", "/staff/seniors"],
    ["Tasks", "/staff/tasks"],
    ["Stock", "/staff/stock"],
    ["Outbox", "/staff/outbox"],
    ["Activity", "/staff/audit"],
  ]);
  expect(screen.getByText("Priya Nair")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(window.location.pathname).toBe("/login");
  expect(sessionStorage.getItem(TOKEN_KEY)).toBeNull();
});

test("other roles get no navigation beyond their home", async () => {
  signedInAs("volunteer");
  renderAt("/volunteer");
  await screen.findByRole("heading", { name: "My tasks" });
  expect(screen.queryByRole("navigation", { name: "Staff" })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "DailyHello" })).toHaveAttribute("href", "/volunteer");
});

test("a senior page uses the senior layout and Sign out returns to the senior sign-in", async () => {
  signedInAs("senior");
  const { container } = renderAt("/senior/meal?meal=lunch");
  expect(await screen.findByRole("heading", { name: "Order lunch" })).toBeInTheDocument();
  expect(container.querySelector(".senior")).not.toBeNull();
  expect(container.querySelector(".staff")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(window.location.pathname).toBe("/login");
  expect(window.location.search).toBe("?mode=senior");
  expect(await screen.findByLabelText("PIN")).toBeInTheDocument();
});

test("the demo clock shows only for staff of the demo centre", async () => {
  // Staff of the demo centre: the clock shows the demo time in Singapore time.
  signedInAs("staff", { "GET /api/demo-clock": DEMO_0830 });
  let view = renderAt("/staff");
  const clock = await screen.findByRole("group", { name: "Demo clock" });
  expect(within(clock).getByText(/Demo time/)).toHaveTextContent("Demo time 08:30");
  for (const label of ["08:30", "10:00", "11:00", "12:00", "Real time"]) {
    expect(within(clock).getByRole("button", { name: label })).toBeInTheDocument();
  }
  expect(within(clock).getByRole("button", { name: "08:30" })).toHaveAttribute("aria-current", "step");
  expect(within(clock).getByRole("button", { name: "12:00" })).toHaveAccessibleDescription("Lunch");
  view.unmount();
  vi.unstubAllGlobals();

  // Staff of a centre that is not the demo centre: no clock.
  const fetchMock = signedInAs("staff");
  view = renderAt("/staff");
  await screen.findByRole("heading", { name: "Today" });
  // The shell asks (the today board also reads the centre's time for its stamp), and shows no clock.
  await waitFor(() => expect(requestsTo(fetchMock, "GET /api/demo-clock").length).toBeGreaterThan(0));
  expect(screen.queryByRole("group", { name: "Demo clock" })).not.toBeInTheDocument();
  view.unmount();
  vi.unstubAllGlobals();

  // Every other role, even in the demo centre: no clock. The shell never asks for it; only the senior home reads
  // the centre's time, for the greeting and for which meal is still open, the family page, for the away dates, and
  // the donor page, for today's drop-off date.
  for (const role of ["senior", "family", "volunteer", "donor"] as Role[]) {
    const roleFetch = signedInAs(role, { "GET /api/demo-clock": DEMO_0830 });
    view = renderAt("/");
    await screen.findByRole("heading", { name: HOMES[role].title });
    expect(screen.queryByRole("group", { name: "Demo clock" })).not.toBeInTheDocument();
    expect(requestsTo(roleFetch, "GET /api/demo-clock")).toHaveLength(role === "volunteer" ? 0 : 1);
    view.unmount();
    vi.unstubAllGlobals();
  }
});

test("a demo clock quick button sets today's Singapore date at that time", async () => {
  let clock = DEMO_0830;
  const fetchMock = signedInAs("staff", {
    "GET /api/demo-clock": () => clock,
    "POST /api/demo-clock": () => {
      clock = { now: "2026-12-01T02:00:00Z", offset_minutes: 0, is_demo: true };
      return clock;
    },
  });
  renderAt("/staff");
  const group = await screen.findByRole("group", { name: "Demo clock" });
  await userEvent.click(within(group).getByRole("button", { name: "10:00" }));
  await waitFor(() => expect(within(group).getByText(/Demo time/)).toHaveTextContent("Demo time 10:00"));
  expect(requestsTo(fetchMock, "POST /api/demo-clock")).toEqual([{ set_to: "2026-12-01T10:00:00+08:00" }]);
});

test("Real time puts the demo centre back on the real clock", async () => {
  let clock = DEMO_0830;
  const fetchMock = signedInAs("staff", {
    "GET /api/demo-clock": () => clock,
    "DELETE /api/demo-clock": () => {
      clock = { now: "2026-12-01T02:00:00Z", offset_minutes: 0, is_demo: true };
      return clock;
    },
  });
  renderAt("/staff");
  const group = await screen.findByRole("group", { name: "Demo clock" });
  await userEvent.click(within(group).getByRole("button", { name: "Real time" }));
  await waitFor(() => expect(within(group).getByText(/Demo time/)).toHaveTextContent("Demo time 10:00"));
  expect(requestsTo(fetchMock, "DELETE /api/demo-clock")).toHaveLength(1);
});

test("the staff header names the centre it works for", async () => {
  signedInAs("staff", { "GET /api/centres": [{ id: 1, name: "Demo Active Ageing Centre" }, { id: 2, name: "Kampung Admiralty AAC" }] });
  renderAt("/staff");
  expect(await screen.findByText("Demo Active Ageing Centre")).toBeInTheDocument();
  expect(screen.queryByText("Kampung Admiralty AAC")).not.toBeInTheDocument();
});

test("on a phone the staff menu opens and closes the navigation", async () => {
  signedInAs("staff");
  renderAt("/staff");
  const menu = await screen.findByRole("button", { name: "Menu" });
  expect(menu).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(menu);
  expect(menu).toHaveAttribute("aria-expanded", "true");
  await userEvent.click(within(screen.getByRole("navigation", { name: "Staff" })).getByRole("link", { name: "Stock" }));
  expect(await screen.findByRole("heading", { name: "Stock" })).toBeInTheDocument();
  expect(menu).toHaveAttribute("aria-expanded", "false");
});

test("while a stored session is being checked, the signed-out layout never shows", async () => {
  sessionStorage.setItem(TOKEN_KEY, "token");
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {}))); // /api/auth/me has not answered yet
  const { container } = renderAt("/staff");
  expect(screen.getByRole("status")).toHaveTextContent("Loading");
  expect(container.querySelector(".public")).toBeNull();
  expect(screen.queryByRole("link", { name: "DailyHello" })).not.toBeInTheDocument();
});
