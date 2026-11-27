import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AbsenceOut } from "../../api/types";
import { reply, requestsTo } from "../../test/mockApi";
import { CHECKED_IN_DAY, renderAt, signedInAsSenior } from "../../test/senior";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

function main() {
  return within(screen.getByRole("main"));
}

const SAVED: AbsenceOut = { id: 40, start_day: "2026-12-01", end_day: "2026-12-03", reason: "Travelling", in_progress: true };

test("the step: two dates with labels above, the first today, four optional reasons, one primary and Back", async () => {
  signedInAsSenior("08:30", { "GET /api/me/today": CHECKED_IN_DAY });
  renderAt("/senior/away");
  expect(await main().findByRole("heading", { name: "When will you be away?" })).toBeInTheDocument();
  expect(main().getByLabelText("First day away")).toHaveValue("2026-12-01");
  expect(main().getByLabelText("First day away")).toHaveAttribute("type", "date");
  expect(main().getByLabelText("Last day away")).toHaveValue("");
  const reasons = within(main().getByRole("group", { name: /Why/ })).getAllByRole("button");
  expect(reasons.map((b) => b.textContent)).toEqual(["In hospital", "Travelling", "Staying with family", "Something else"]);
  expect(reasons.every((b) => b.getAttribute("aria-pressed") === "false")).toBe(true);
  expect(main().getByRole("button", { name: "Save away dates" })).toHaveClass("btn-primary");
  expect(main().getByRole("button", { name: "Back" })).toHaveClass("btn-secondary");
  expect(main().getAllByRole("button").filter((b) => b.classList.contains("btn-primary"))).toHaveLength(1);
});

test("one reason at most, and a second tap takes it back", async () => {
  signedInAsSenior("08:30");
  renderAt("/senior/away");
  const hospital = await main().findByRole("button", { name: "In hospital" });
  const travelling = main().getByRole("button", { name: "Travelling" });
  await userEvent.click(hospital);
  expect(hospital).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(travelling);
  expect(hospital).toHaveAttribute("aria-pressed", "false");
  expect(travelling).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(travelling);
  expect(travelling).toHaveAttribute("aria-pressed", "false");
});

test("saving sends the dates and the chosen words, then the home shows the period, focused", async () => {
  let rows: AbsenceOut[] = [];
  const fetchMock = signedInAsSenior("08:30", {
    "GET /api/me/today": CHECKED_IN_DAY,
    "GET /api/seniors/114/absences": () => rows,
    "POST /api/seniors/114/absences": () => {
      rows = [SAVED];
      return reply(201, SAVED);
    },
  });
  renderAt("/senior/away");
  await userEvent.type(await main().findByLabelText("Last day away"), "2026-12-03");
  await userEvent.click(main().getByRole("button", { name: "Travelling" }));
  await userEvent.click(main().getByRole("button", { name: "Save away dates" }));

  const card = await screen.findByRole("region", { name: "You are marked away until 3 Dec" });
  expect(requestsTo(fetchMock, "POST /api/seniors/114/absences")).toEqual([
    { start_day: "2026-12-01", end_day: "2026-12-03", reason: "Travelling" },
  ]);
  expect(window.location.pathname).toBe("/senior");
  await waitFor(() => expect(card).toHaveFocus());
});

test("no reason chosen sends none", async () => {
  const fetchMock = signedInAsSenior("08:30", {
    "GET /api/me/today": CHECKED_IN_DAY,
    "POST /api/seniors/114/absences": reply(201, { ...SAVED, reason: null }),
  });
  renderAt("/senior/away");
  await userEvent.type(await main().findByLabelText("Last day away"), "2026-12-03");
  await userEvent.click(main().getByRole("button", { name: "Save away dates" }));
  await waitFor(() => expect(window.location.pathname).toBe("/senior"));
  expect(requestsTo(fetchMock, "POST /api/seniors/114/absences")).toEqual([
    { start_day: "2026-12-01", end_day: "2026-12-03", reason: null },
  ]);
});

test("a missing last day is asked for beside its field, without sending", async () => {
  const fetchMock = signedInAsSenior("08:30");
  renderAt("/senior/away");
  await userEvent.click(await main().findByRole("button", { name: "Save away dates" }));
  const last = main().getByLabelText("Last day away");
  expect(last).toHaveAttribute("aria-invalid", "true");
  expect(last).toHaveAccessibleDescription("Choose your last day away");
  expect(last).toHaveFocus();
  expect(requestsTo(fetchMock, "POST /api/seniors/114/absences")).toHaveLength(0);
});

test.each([
  ["bad_range", "Last day away", "The last day must be on or after the first day"],
  ["too_long", "Last day away", "Choose 60 days or fewer"],
  ["start_in_past", "First day away", "The first day cannot be in the past"],
  ["overlaps", "Last day away", "You are already marked away on some of these days"],
])("the server's %s is said in words beside %s", async (code, field, words) => {
  signedInAsSenior("08:30", {
    "POST /api/seniors/114/absences": reply(code === "overlaps" ? 409 : 422, { error: code, message: "refused" }),
  });
  renderAt("/senior/away");
  await userEvent.type(await main().findByLabelText("Last day away"), "2026-12-03");
  await userEvent.click(main().getByRole("button", { name: "Save away dates" }));
  const input = main().getByLabelText(field);
  await waitFor(() => expect(input).toHaveAccessibleDescription(words));
  expect(input).toHaveAttribute("aria-invalid", "true");
  expect(input).toHaveFocus();
  expect(main().getByText(words)).toHaveAttribute("role", "alert");
});

test("a save that fails for another reason says so above the button", async () => {
  signedInAsSenior("08:30", { "POST /api/seniors/114/absences": reply(500, { error: "server_error", message: "boom" }) });
  renderAt("/senior/away");
  await userEvent.type(await main().findByLabelText("Last day away"), "2026-12-03");
  await userEvent.click(main().getByRole("button", { name: "Save away dates" }));
  expect(await main().findByRole("alert")).toHaveTextContent("We could not save your away dates. Please try again");
});

test("Back goes home without saving", async () => {
  const fetchMock = signedInAsSenior("08:30", { "GET /api/me/today": CHECKED_IN_DAY });
  renderAt("/senior/away");
  await userEvent.click(await main().findByRole("button", { name: "Back" }));
  await waitFor(() => expect(window.location.pathname).toBe("/senior"));
  expect(requestsTo(fetchMock, "POST /api/seniors/114/absences")).toHaveLength(0);
});
