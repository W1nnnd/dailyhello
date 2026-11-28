import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { StaffTaskOut, StaffUserOut } from "../../api/types";
import { renderAt, signedInAs } from "../../test/app";
import { testUser } from "../../test/users";
import { reply, requestsTo } from "../../test/mockApi";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const STAFF = testUser({ id: 1, name: "Nur Aisyah", role: "staff", centre_id: 1 });

function sgt(hhmm: string, day = 1): string {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(2026, 11, day, h - 8, m)).toISOString();
}

function task(id: number, fields: Partial<StaffTaskOut> = {}): StaffTaskOut {
  return {
    id,
    kind: "meal",
    senior_id: 354,
    senior_name: "Tan Ah Mei",
    address: "Blk 85 Redhill Lane, #05-12",
    window_start: sgt("12:00"),
    window_end: sgt("13:00"),
    status: "open",
    volunteer_id: null,
    volunteer_name: null,
    what: "Fishball noodles from Ah Seng, Redhill Food Centre",
    escalation_id: null,
    seen_well: null,
    note: null,
    completed_at: null,
    overdue: false,
    ...fields,
  };
}

const MEAL = task(31);
const VISIT = task(32, {
  kind: "visit",
  senior_id: 355,
  senior_name: "Lim Boon Huat",
  what: "Home visit",
  window_start: sgt("11:05"),
  window_end: sgt("13:05"),
  status: "assigned",
  volunteer_id: 340,
  volunteer_name: "Ahmad Ismail",
  escalation_id: 97,
});
const GOODS = task(33, {
  kind: "goods",
  senior_id: 360,
  senior_name: "Goh Kim Seng",
  what: "Adult diapers (pack) × 2",
  window_start: sgt("10:15", 1),
  window_end: sgt("18:00", 3),
});
const LATE = task(34, { window_start: sgt("08:00"), window_end: sgt("09:00"), overdue: true, status: "assigned", volunteer_id: 341, volunteer_name: "Ong Wei Jie" });
const FAILED = task(35, {
  status: "failed",
  volunteer_id: 342,
  volunteer_name: "Siti Rahman",
  note: "No one answered the door",
  completed_at: sgt("12:40"),
});

const VOLUNTEERS: StaffUserOut[] = [
  { id: 340, name: "Ahmad Ismail", email: "ahmad@example.com", role: "volunteer" }, // taste-skill-ignore: spec §11 uses example.com addresses
  { id: 341, name: "Ong Wei Jie", email: "weijie@example.com", role: "volunteer" }, // taste-skill-ignore: spec §11 uses example.com addresses
  { id: 342, name: "Siti Rahman", email: "siti@example.com", role: "volunteer" }, // taste-skill-ignore: spec §11 uses example.com addresses
];

function tasksApi(todo: () => StaffTaskOut[], today: () => StaffTaskOut[] = () => [], routes: Record<string, unknown> = {}) {
  return signedInAs(STAFF, {
    "GET /api/demo-clock": { now: sgt("11:01"), offset_minutes: 0, is_demo: false },
    "GET /api/tasks?scope=todo": todo,
    "GET /api/tasks?scope=today": today,
    "GET /api/users?role=volunteer": VOLUNTEERS,
    ...routes,
  });
}

function main() {
  return within(screen.getByRole("main"));
}

async function rowsOf() {
  const table = await main().findByRole("table", { name: "Tasks" });
  return within(table).getAllByRole("row").slice(1);
}

test("the two tabs ask for the two scopes", async () => {
  const api = tasksApi(() => [MEAL], () => [FAILED]);
  renderAt("/staff/tasks");
  expect(await main().findByRole("heading", { level: 1, name: "Tasks" })).toBeInTheDocument();
  const todoTab = main().getByRole("tab", { name: "To do" });
  expect(todoTab).toHaveAttribute("aria-selected", "true");
  await rowsOf();
  expect(requestsTo(api, "GET /api/tasks").length).toBe(1);
  expect(api.mock.calls.some(([url]) => String(url).endsWith("/api/tasks?scope=todo"))).toBe(true);

  await userEvent.click(main().getByRole("tab", { name: "Today" }));
  await waitFor(() => expect(api.mock.calls.some(([url]) => String(url).endsWith("/api/tasks?scope=today"))).toBe(true));
  const [failed] = await rowsOf();
  expect(failed).toHaveTextContent("No one answered the door");
  expect(main().getByRole("tab", { name: "Today" })).toHaveAttribute("aria-selected", "true");
});

test("one row per task: kind in words, senior, what, when, status and volunteer", async () => {
  tasksApi(() => [LATE, MEAL, VISIT, GOODS]);
  renderAt("/staff/tasks");
  const [late, meal, visit, goods] = await rowsOf();
  expect(meal).toHaveTextContent("Meal delivery");
  expect(meal).toHaveTextContent("Tan Ah Mei");
  expect(meal).toHaveTextContent("Fishball noodles from Ah Seng, Redhill Food Centre");
  expect(meal).toHaveTextContent("12:00 to 13:00");
  expect(within(meal).getByText("Open")).toHaveClass("state-waiting");
  expect(visit).toHaveTextContent("Home visit");
  expect(within(visit).getByText("Assigned")).toBeInTheDocument();
  expect(visit).toHaveTextContent("Ahmad Ismail");
  expect(goods).toHaveTextContent("Goods delivery");
  expect(goods).toHaveTextContent("1 Dec 10:15 to 3 Dec 18:00");
  expect(late).toHaveTextContent("Late");
  expect(meal).not.toHaveTextContent("Late");
});

test("an open task is assigned in its row, which then shows the volunteer and Change", async () => {
  const api = tasksApi(() => [MEAL], () => [], { "POST /api/tasks/31/assign": {} });
  renderAt("/staff/tasks");
  const [meal] = await rowsOf();
  await userEvent.selectOptions(within(meal).getByRole("combobox", { name: "Volunteer for Tan Ah Mei" }), "Siti Rahman");
  await userEvent.click(within(meal).getByRole("button", { name: "Assign" }));
  await waitFor(() => expect(requestsTo(api, "POST /api/tasks/31/assign")).toEqual([{ volunteer_id: 342 }]));
  const [updated] = await rowsOf();
  expect(await within(updated).findByText("Siti Rahman")).toBeInTheDocument();
  expect(within(updated).getByText("Assigned")).toBeInTheDocument();
  expect(within(updated).getByRole("button", { name: "Change" })).toBeInTheDocument();
});

test("Assign without a volunteer asks for one and posts nothing", async () => {
  const api = tasksApi(() => [MEAL]);
  renderAt("/staff/tasks");
  const [meal] = await rowsOf();
  await userEvent.click(within(meal).getByRole("button", { name: "Assign" }));
  expect(within(meal).getByRole("alert")).toHaveTextContent("Choose a volunteer");
  expect(requestsTo(api, "POST /api/tasks/31/assign")).toEqual([]);
});

test("Change on an assigned task offers the volunteer select again", async () => {
  const api = tasksApi(() => [VISIT], () => [], { "POST /api/tasks/32/assign": {} });
  renderAt("/staff/tasks");
  const [visit] = await rowsOf();
  await userEvent.click(within(visit).getByRole("button", { name: "Change" }));
  await userEvent.selectOptions(within(visit).getByRole("combobox", { name: "Volunteer for Lim Boon Huat" }), "Ong Wei Jie");
  await userEvent.click(within(visit).getByRole("button", { name: "Assign" }));
  await waitFor(() => expect(requestsTo(api, "POST /api/tasks/32/assign")).toEqual([{ volunteer_id: 341 }]));
  expect(await within((await rowsOf())[0]).findByText("Ong Wei Jie")).toBeInTheDocument();
});

test("a failed assignment says why in the row", async () => {
  tasksApi(() => [MEAL], () => [], {
    "POST /api/tasks/31/assign": reply(409, { error: "task_not_assignable", message: "This task is already finished" }),
  });
  renderAt("/staff/tasks");
  const [meal] = await rowsOf();
  await userEvent.selectOptions(within(meal).getByRole("combobox"), "Ahmad Ismail");
  await userEvent.click(within(meal).getByRole("button", { name: "Assign" }));
  expect(await within(meal).findByRole("alert")).toHaveTextContent("This task is already finished");
});

test("the empty states are designed", async () => {
  tasksApi(() => [], () => []);
  renderAt("/staff/tasks");
  expect(await main().findByText("Nothing to do right now")).toBeInTheDocument();
  await userEvent.click(main().getByRole("tab", { name: "Today" }));
  expect(await main().findByText("No tasks today")).toBeInTheDocument();
});

test("a list that cannot load says so", async () => {
  tasksApi(() => [], () => [], { "GET /api/tasks?scope=todo": reply(500, { error: "boom", message: "boom" }) });
  renderAt("/staff/tasks");
  expect(await main().findByRole("alert")).toHaveTextContent("We cannot load the tasks");
});

test("switching tabs quickly never shows the slower, older list", async () => {
  let releaseTodo: (() => void) | null = null;
  let todoCalls = 0;
  tasksApi(
    () => [MEAL],
    () => [FAILED],
    {
      "GET /api/tasks?scope=todo": async () => {
        todoCalls += 1;
        if (todoCalls === 1) await new Promise<void>((resolve) => (releaseTodo = resolve));
        return [MEAL];
      },
    },
  );
  renderAt("/staff/tasks");
  await userEvent.click(await main().findByRole("tab", { name: "Today" }));
  const [failed] = await rowsOf();
  expect(failed).toHaveTextContent("No one answered the door");
  await act(async () => releaseTodo?.());
  const rows = await rowsOf();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toHaveTextContent("No one answered the door");
});

test("an item keeps its count on its own line", async () => {
  tasksApi(() => [GOODS]);
  renderAt("/staff/tasks");
  const [goods] = await rowsOf();
  expect(within(goods).getByText(/Adult diapers/).textContent).toBe("Adult diapers (pack)\u00a0×\u00a02");
});

// Task 16 (W4): a task done with "No. I did not see them, or they were not well" says so in the row, with what the
// volunteer found, for a visit and for a delivery.
test.each([
  ["visit", { ...VISIT, escalation_id: null }],
  ["meal delivery", MEAL],
])("a %s done as 'not seen, or not well' shows those words and what was found", async (_, base) => {
  const done: StaffTaskOut = { ...base, status: "done", seen_well: false, note: "Feverish, could not stand", completed_at: sgt("12:20") };
  tasksApi(() => [], () => [done]);
  renderAt("/staff/tasks");
  await userEvent.click(await main().findByRole("tab", { name: "Today" }));
  const [row] = await rowsOf();
  expect(row).toHaveTextContent("Did not see them, or they were not well");
  expect(row).toHaveTextContent("Feverish, could not stand");
});

// Fix round 1: in the two-line rows the status sits under the kind and the time under the senior.
test("the visible headers are Task, Senior and time, What and Volunteer", async () => {
  tasksApi(() => [MEAL]);
  renderAt("/staff/tasks");
  const table = await main().findByRole("table", { name: "Tasks" });
  const headers = within(table).getAllByRole("columnheader").map((h) => h.textContent);
  expect(headers).toEqual(["Task", "Senior and time", "What", "When", "Status", "Volunteer"]);
});

// Fix round 2: a task finished with "No" is not shown as a plain green "Done".
test("a task done with 'No' reads 'Concern raised' in the caution style; 'Yes' keeps the green Done", async () => {
  const no: StaffTaskOut = { ...MEAL, status: "done", seen_well: false, note: "Looked pale", completed_at: sgt("12:20") };
  const yes: StaffTaskOut = { ...MEAL, id: 40, status: "done", seen_well: true, completed_at: sgt("12:30") };
  tasksApi(() => [], () => [no, yes]);
  renderAt("/staff/tasks");
  await userEvent.click(await main().findByRole("tab", { name: "Today" }));
  const [first, second] = await rowsOf();
  const caution = within(first).getByText("Concern raised");
  expect(caution).toHaveClass("state-family");
  expect(caution.querySelector("svg")).not.toBeNull();
  expect(within(second).getByText("Done")).toHaveClass("state-ok");
});
