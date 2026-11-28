import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AbsenceOut } from "../../api/types";
import { expectNoEnglish } from "../../test/chinese";
import { reply, requestsTo } from "../../test/mockApi";
import { CHECKED_IN_DAY, renderAt, signedInAsSenior } from "../../test/senior";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

/** A native date field set the way a picker sets it: the whole value at once. */
function setDate(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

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
  expect(main().getByLabelText("Last day away")).toHaveValue("2026-12-01"); // never empty: it starts as the first day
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
  setDate(await main().findByLabelText("Last day away"), "2026-12-03");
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
  setDate(await main().findByLabelText("Last day away"), "2026-12-03");
  await userEvent.click(main().getByRole("button", { name: "Save away dates" }));
  await waitFor(() => expect(window.location.pathname).toBe("/senior"));
  expect(requestsTo(fetchMock, "POST /api/seniors/114/absences")).toEqual([
    { start_day: "2026-12-01", end_day: "2026-12-03", reason: null },
  ]);
});

test("a cleared last day is asked for beside its field, without sending", async () => {
  const fetchMock = signedInAsSenior("08:30");
  renderAt("/senior/away");
  setDate(await main().findByLabelText("Last day away"), "");
  await userEvent.click(main().getByRole("button", { name: "Save away dates" }));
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
  ["case_open", "First day away", "Check in first. Then you can add your away dates"],
])("the server's %s is said in words beside %s", async (code, field, words) => {
  signedInAsSenior("08:30", {
    "POST /api/seniors/114/absences": reply(code === "overlaps" || code === "case_open" ? 409 : 422, {
      error: code,
      message: "refused",
    }),
  });
  renderAt("/senior/away");
  setDate(await main().findByLabelText("Last day away"), "2026-12-03");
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
  setDate(await main().findByLabelText("Last day away"), "2026-12-03");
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

test("the last day follows the first when the first is moved past it, and stays when it is not", async () => {
  signedInAsSenior("08:30");
  renderAt("/senior/away");
  const first = await main().findByLabelText("First day away");
  const last = main().getByLabelText("Last day away");
  setDate(first, "2026-12-05");
  expect(last).toHaveValue("2026-12-05");
  setDate(last, "2026-12-09");
  setDate(first, "2026-12-07");
  expect(last).toHaveValue("2026-12-09");
});

test("opening the step from the home puts the focus on its heading", async () => {
  signedInAsSenior("08:30", { "GET /api/me/today": CHECKED_IN_DAY });
  renderAt("/senior");
  await userEvent.click(await main().findByRole("link", { name: "I will be away" }));
  // Task 16 (S2): one rule for every senior step: the step's own heading, as on the meal and items steps.
  await waitFor(() => expect(main().getByRole("heading", { level: 2, name: "When will you be away?" })).toHaveFocus());
  expect(main().getByRole("heading", { level: 1, name: "I will be away" })).not.toHaveAttribute("tabindex");
});

test("the reasons' lead-in is balanced, so no word is left alone on its line", async () => {
  signedInAsSenior("08:30");
  renderAt("/senior/away");
  expect(await main().findByText("Why? You can leave this out")).toHaveClass("away-why");
});

// --- in Chinese ---------------------------------------------------------------------------------------------------

const ZH = { lang: "zh" } as const;
const NAMES = ["Tan Ah Mei"];

test("the away step in Chinese has no English left, and the reason chosen is sent as its English sentence", async () => {
  let rows: AbsenceOut[] = [];
  const fetchMock = signedInAsSenior("08:30", {
    "GET /api/me/today": CHECKED_IN_DAY,
    "GET /api/seniors/114/absences": () => rows,
    "POST /api/seniors/114/absences": () => {
      rows = [{ ...SAVED, reason: "Travelling", start_day: "2026-12-05", end_day: "2026-12-08", in_progress: false }];
      return reply(201, rows[0]);
    },
  });
  const { container } = renderAt("/senior/away", ZH);
  expect(await main().findByRole("heading", { name: "您什么时候外出？" })).toBeInTheDocument();
  expect(main().getByRole("heading", { level: 1, name: "我要外出" })).toBeInTheDocument();
  expect(main().getByText("这些日子不会请您报平安")).toBeInTheDocument();
  expect(main().getByLabelText("外出第一天")).toHaveValue("2026-12-01");
  const reasons = within(main().getByRole("group", { name: /原因/ })).getAllByRole("button");
  expect(reasons.map((b) => b.textContent)).toEqual(["住院", "外出旅行", "到家人家里住", "其他原因"]);
  expect(main().getByRole("button", { name: "返回" })).toBeInTheDocument();
  expectNoEnglish(container, NAMES);

  setDate(main().getByLabelText("外出最后一天"), "2026-12-03");
  await userEvent.click(main().getByRole("button", { name: "外出旅行" }));
  await userEvent.click(main().getByRole("button", { name: "保存外出日期" }));
  expect(await screen.findByRole("region", { name: /^外出 12月5日/ })).toBeInTheDocument();
  // The reason is sent as its English sentence, whoever chooses it, and read back in the reader's language.
  expect(requestsTo(fetchMock, "POST /api/seniors/114/absences")).toEqual([
    { start_day: "2026-12-01", end_day: "2026-12-03", reason: "Travelling" },
  ]);
  expect(await screen.findByText("外出旅行")).toBeInTheDocument();
});

test.each([
  ["bad_range", 422, "外出最后一天", "最后一天不能早于第一天"],
  ["too_long", 422, "外出最后一天", "最多只能选 60 天"],
  ["start_in_past", 422, "外出第一天", "第一天不能早于今天"],
  ["overlaps", 409, "外出最后一天", "这些日子里有几天您已标记为外出"],
  ["case_open", 409, "外出第一天", "请先报平安，然后再添加外出日期"],
])("the server's %s is said in Chinese beside its field, with no English left", async (code, status, field, words) => {
  signedInAsSenior("08:30", { "POST /api/seniors/114/absences": reply(status, { error: code, message: "refused" }) });
  const { container } = renderAt("/senior/away", ZH);
  setDate(await main().findByLabelText("外出最后一天"), "2026-12-03");
  await userEvent.click(main().getByRole("button", { name: "保存外出日期" }));
  await waitFor(() => expect(main().getByLabelText(field)).toHaveAccessibleDescription(words));
  expectNoEnglish(container, NAMES);
});

test("a cleared day, and a save that fails, are said in Chinese", async () => {
  signedInAsSenior("08:30", { "POST /api/seniors/114/absences": reply(500, { error: "server_error", message: "boom" }) });
  const { container } = renderAt("/senior/away", ZH);
  setDate(await main().findByLabelText("外出最后一天"), "");
  await userEvent.click(main().getByRole("button", { name: "保存外出日期" }));
  expect(main().getByLabelText("外出最后一天")).toHaveAccessibleDescription("请选择您外出的最后一天");
  expectNoEnglish(container, NAMES);

  setDate(main().getByLabelText("外出最后一天"), "2026-12-03");
  await userEvent.click(main().getByRole("button", { name: "保存外出日期" }));
  expect(await main().findByRole("alert")).toHaveTextContent("没能保存您的外出日期。请再试一次");
  expectNoEnglish(container, NAMES);
});
