// Task 11B: the staff pages other than the board share one order. One page header (the h1, the line under it, the
// page's main action or stamp at the right); the senior's record opens on the senior as one card; every block under
// the header is a section named by an h2; every empty list says what will appear beside a picture, with the action
// that fills it where there is one.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type {
  AuditOut,
  CheckinDayOut,
  OutboxOut,
  SeniorDetailOut,
  SeniorListOut,
  StaffTaskOut,
  StockOut,
  TodayRow,
} from "../../api/types";
import { renderAt, signedInAs } from "../../test/app";
import { expectNoEnglish } from "../../test/chinese";
import { testUser } from "../../test/users";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const STAFF = testUser({ id: 1, name: "Priya Nair", role: "staff", centre_id: 1 });
const CLOCK = { now: "2026-12-01T01:15:00Z", offset_minutes: 0, is_demo: false }; // 1 Dec, 09:15 in Singapore

const LIM_FIELDS: Omit<SeniorListOut, "contact_count"> = {
  id: 739,
  name: "Lim Boon Huat",
  phone: "+6580000002",
  address: "Blk 118 Bukit Merah View, #08-34",
  checkin_start: "07:00:00",
  checkin_end: "10:00:00",
  diet_flags: ["soft"],
};
const LIM_ROW: SeniorListOut = { ...LIM_FIELDS, contact_count: 1 };
const LIM: SeniorDetailOut = {
  ...LIM_FIELDS,
  x: 26420,
  y: 29780,
  weekly_meal_credit_cents: 3000,
  consent_at: "2026-10-28T01:00:00Z",
  staff_notes: "Daughter works shifts",
  care_note: "Hard of hearing, ring twice and wait",
  contacts: [{ family_id: 728, family_name: "Lim Mei Ling", priority: 1 }],
  language: "en",
};

function todayRow(fields: Partial<TodayRow> = {}): TodayRow {
  return {
    senior_id: 739,
    name: "Lim Boon Huat",
    state: "WAITING",
    checked_in_at: null,
    escalation_id: null,
    escalation_stage: null,
    unclosed_earlier: 0,
    meals: [],
    goods: [],
    overdue_deliveries: 0,
    family_asked_at: null,
    centre_alerted_at: null,
    follow_up: null,
    concerns: [],
    ...fields,
  };
}

const TASK: StaffTaskOut = {
  id: 31,
  kind: "meal",
  senior_id: 739,
  senior_name: "Lim Boon Huat",
  address: "Blk 118 Bukit Merah View, #08-34",
  window_start: "2026-12-01T04:00:00Z",
  window_end: "2026-12-01T05:00:00Z",
  status: "open",
  volunteer_id: null,
  volunteer_name: null,
  what: "Fishball noodles from Ah Seng, Redhill Food Centre",
  escalation_id: null,
  seen_well: null,
  note: null,
  completed_at: null,
  overdue: false,
};

const STOCK: StockOut = {
  lots: [
    {
      id: 81,
      category: "cooking_oil",
      name: "Cooking oil (2 L)",
      qty_remaining: 9,
      expiry_date: "2027-03-01",
      near_expiry: false,
      expired: false,
      received_at: "2026-11-14T02:00:00Z",
      pledge_id: 70,
    },
  ],
  totals: [{ category: "cooking_oil", name: "Cooking oil (2 L)", qty_remaining: 9, qty_available: 9 }],
};
const NO_STOCK: StockOut = { lots: [], totals: [{ category: "cooking_oil", name: "Cooking oil (2 L)", qty_remaining: 0, qty_available: 0 }] };

const SENT: OutboxOut[] = [
  { id: 547, recipient_name: "Lim Mei Ling", body: "DailyHello: Lim Boon Huat has not checked in today.", created_at: "2026-12-01T02:00:00Z" },
];
const ENTRIES: AuditOut[] = [
  {
    id: 1,
    actor_id: 1,
    actor_name: "Priya Nair",
    action: "senior.viewed",
    entity_type: "senior",
    entity_id: "739",
    subject: "Lim Boon Huat",
    detail: {},
    at: "2026-12-01T01:00:00Z",
  },
];
const HISTORY: CheckinDayOut[] = [{ day: "2026-12-01", state: "CHECKED_IN", at: "2026-12-01T00:12:00Z", source: "self", mood: "good" }];

/** Every route the staff pages ask for, full; `routes` replace some. */
function staffApi(routes: Record<string, unknown> = {}) {
  return signedInAs(STAFF, {
    "GET /api/demo-clock": CLOCK,
    "GET /api/seniors": [LIM_ROW],
    "GET /api/seniors/739": LIM,
    "GET /api/today": { rows: [todayRow()] },
    "GET /api/seniors/739/absences": [],
    "GET /api/seniors/739/checkins": HISTORY,
    "GET /api/users?role=family": [],
    "GET /api/users?role=volunteer": [],
    "GET /api/tasks?scope=todo": [TASK],
    "GET /api/tasks?scope=today": [TASK],
    "GET /api/pledges?status=pledged": [],
    "GET /api/stock": STOCK,
    "GET /api/item-requests": [],
    "GET /api/outbox": SENT,
    "GET /api/audit?limit=50": ENTRIES,
    ...routes,
  });
}

function main() {
  return within(screen.getByRole("main"));
}

/** The page's one h1, once it is on screen. */
async function pageTitle(name: string | RegExp) {
  const h1 = await main().findByRole("heading", { level: 1, name });
  expect(main().getAllByRole("heading", { level: 1 })).toEqual([h1]);
  return h1;
}

/** The page header's pattern: the h1 and the line under it in one block, the page's action or stamp beside it. */
function expectHeader(h1: HTMLElement, line: string | RegExp) {
  const header = h1.closest("header")!;
  expect(header).toHaveClass("staff-head");
  const answer = h1.parentElement!;
  expect(answer).toHaveClass("staff-answer"); // the title block: the h1, then its line
  expect(answer.querySelector(".staff-answer-rest")).toHaveTextContent(line);
  return header;
}

/** Every block on the page that is a section is named by an h2; no heading under the h1 is deeper than a card's h3. */
function expectSectionsAreH2(names: string[]) {
  const regions = main().queryAllByRole("region");
  for (const region of regions) {
    const label = document.getElementById(region.getAttribute("aria-labelledby") ?? "");
    expect(label, `a section with no heading: ${region.textContent?.slice(0, 40)}`).not.toBeNull();
    expect(label!.tagName).toBe("H2");
  }
  expect(regions.map((r) => document.getElementById(r.getAttribute("aria-labelledby")!)!.textContent)).toEqual(names);
  for (const h of main().queryAllByRole("heading")) {
    const level = Number(h.tagName.slice(1));
    expect(level).toBeLessThanOrEqual(3);
    if (level === 3) expect(h.closest("section")?.querySelector("h2")).not.toBeNull();
  }
}

/** An empty list's designed state: the picture, the line saying what will appear, and its action if it has one. */
function emptyState(title: string) {
  const line = main().getByText(title);
  const panel = line.closest(".empty-state") as HTMLElement;
  expect(panel, `no designed empty state around "${title}"`).not.toBeNull();
  return panel;
}

// --- one h1, one header pattern, sections under h2s ---------------------------------------------------------------

test("every staff page has one h1 and its sections are h2", async () => {
  staffApi();
  let view = renderAt("/staff/seniors");
  await main().findByRole("table", { name: "Seniors" });
  let h1 = await pageTitle("Seniors");
  expect(within(expectHeader(h1, "1 senior in this centre")).getByRole("link", { name: "Enrol a senior" })).toBeInTheDocument();
  expectSectionsAreH2([]);
  view.unmount();

  view = renderAt("/staff/seniors/new");
  h1 = await pageTitle("Enrol a senior");
  expectHeader(h1, "Only what the centre needs to look after them");
  expectSectionsAreH2(["Who", "Where", "Check-in time", "Food", "Notes", "Consent"]);
  view.unmount();

  view = renderAt("/staff/tasks");
  h1 = await pageTitle("Tasks");
  await main().findByRole("table", { name: "Tasks" });
  expectHeader(h1, "1 to do, 1 to assign"); // the count is the line under the title, as on every staff page
  view.unmount();

  view = renderAt("/staff/stock");
  h1 = await pageTitle("Stock");
  expectHeader(h1, "Donated goods, from the pledge to the senior who gets them");
  await userEvent.click(await main().findByRole("tab", { name: /^In stock/ }));
  // The tab's two blocks are sections under their own h2s: the totals, then the lots
  expect(await main().findByRole("list", { name: "Totals by item" })).toBeInTheDocument();
  expect(main().getByRole("table", { name: "Stock lots" })).toBeInTheDocument();
  expectSectionsAreH2(["Totals by item", "Stock lots"]);
  view.unmount();

  view = renderAt("/staff/outbox");
  h1 = await pageTitle("Outbox");
  await main().findByRole("table", { name: "Text messages" });
  expect(expectHeader(h1, "Simulated. Nothing is sent to a real phone")).toHaveTextContent("1 message");
  expectSectionsAreH2([]);
  view.unmount();

  view = renderAt("/staff/audit");
  h1 = await pageTitle("Activity");
  await main().findByRole("table", { name: "Activity" });
  expectHeader(h1, "Entries cannot be changed or deleted");
  expectSectionsAreH2([]);
  view.unmount();

  renderAt("/staff/seniors/739");
  h1 = await pageTitle("Lim Boon Huat");
  await main().findByRole("list", { name: "Check-ins, newest first" });
  expectSectionsAreH2([
    "Today",
    "Contact and address",
    "Notes",
    "Family contacts",
    "Away dates",
    "Check-in time and diet notes",
    "PIN",
    "Check-ins",
  ]);
});

// --- the senior's record: the object header and one grid -------------------------------------------------------

test("the record opens on the senior as one card: name, phone, address and check-in time, today's check-in at its right", async () => {
  staffApi();
  renderAt("/staff/seniors/739");
  const h1 = await pageTitle("Lim Boon Huat");
  const head = h1.closest("header")!;
  expect(head).toHaveClass("card"); // the senior as one card
  const meta = within(within(head).getByRole("list", { name: "Lim Boon Huat" }));
  // The phone is a way to reach them; the address and the check-in window say where and when
  expect(meta.getByRole("link", { name: "+65 8000 0002" })).toHaveAttribute("href", "tel:+6580000002");
  expect(meta.getByText("Blk 118 Bukit Merah View, #08-34")).toBeInTheDocument();
  expect(meta.getByText("Check-in time").closest("li")).toHaveTextContent(/^Check-in time\s*07:00 to 10:00$/);
  expect(within(head).getByText("Opening this record is noted in the activity log")).toBeInTheDocument();
  // The record's main action is in its header: today's check-in, with today's state beside its title
  const today = within(within(head).getByRole("region", { name: "Today" }));
  expect(today.getByText("Not yet")).toBeInTheDocument();
  expect(today.getByRole("button", { name: "Record check-in" })).toHaveClass("btn-primary");
});

test("checked in, the record's header says so once, under Today", async () => {
  staffApi({ "GET /api/today": { rows: [todayRow({ state: "CHECKED_IN", checked_in_at: "2026-12-01T00:12:00Z" })] } });
  renderAt("/staff/seniors/739");
  const h1 = await pageTitle("Lim Boon Huat");
  const head = within(h1.closest("header")!);
  const today = within(head.getByRole("region", { name: "Today" }));
  expect(await today.findByText("Checked in 08:12")).toBeInTheDocument();
  expect(head.getAllByText("Checked in 08:12")).toHaveLength(1); // no badge saying it again beside the name
  expect(today.queryByRole("button", { name: "Record check-in" })).not.toBeInTheDocument();
});

test("the record's cards stand in rows of two on one grid, the check-ins across its width", async () => {
  staffApi();
  renderAt("/staff/seniors/739");
  await pageTitle("Lim Boon Huat");
  await main().findByRole("list", { name: "Check-ins, newest first" });
  const grid = main().getByRole("region", { name: "Contact and address" }).parentElement!;
  expect(grid).toHaveClass("record-grid");
  // Each card is the grid's own child (no column wrappers), so the cards of a row share its lines
  expect([...grid.children].map((c) => c.querySelector("h2")?.textContent)).toEqual([
    "Contact and address",
    "Notes",
    "Family contacts",
    "Away dates",
    "Check-in time and diet notes",
    "PIN",
    "Check-ins",
  ]);
  expect(main().getByRole("region", { name: "Check-ins" })).toHaveClass("record-wide");
});

test("the record's header in Chinese has no English left", async () => {
  staffApi();
  const { container } = renderAt("/staff/seniors/739", { lang: "zh" });
  const h1 = await pageTitle("Lim Boon Huat");
  const head = within(h1.closest("header")!);
  expect(head.getByText("报平安时段").closest("li")).toHaveTextContent(/^报平安时段\s*07:00 至 10:00$/);
  expect(head.getByRole("region", { name: "今天" })).toBeInTheDocument();
  await main().findByRole("list", { name: "报平安记录，最新的在前" });
  // People, the address, the notes staff typed and the map's own names are data, never translated
  expectNoEnglish(container, [
    "Lim Boon Huat",
    "Lim Mei Ling",
    "Blk 118 Bukit Merah View, #08-34",
    "Priya Nair",
    "Hard of hearing, ring twice and wait",
    "Daughter works shifts",
    "SVY21",
    "OneMap",
  ]);
});

// --- designed empty states --------------------------------------------------------------------------------------

test("an empty register says what will appear, beside the door, and offers the action that fills it", async () => {
  staffApi({ "GET /api/seniors": [] });
  renderAt("/staff/seniors");
  await pageTitle("Seniors");
  const panel = within(emptyState(await main().findByText("No seniors enrolled yet").then((e) => e.textContent!)));
  expect(panel.getByText("Enrol a senior, with their consent, to start their daily check-in")).toBeInTheDocument();
  expect(panel.getByRole("link", { name: "Enrol a senior" })).toHaveAttribute("href", "/staff/seniors/new");
  expect(panel.getByRole("link", { name: "Enrol a senior" })).toHaveClass("btn-primary");
  expect(main().getByText("No seniors enrolled yet").closest(".empty-state")!.querySelector("[data-picture='door']")).not.toBeNull();
  // The action moved to where the list will be: the screen keeps one primary button
  expect(main().getAllByRole("link", { name: "Enrol a senior" })).toHaveLength(1);
});

test("a filter that matches no one says so beside the door, and offers to clear it", async () => {
  staffApi();
  renderAt("/staff/seniors");
  await main().findByRole("table", { name: "Seniors" });
  await userEvent.type(main().getByLabelText("Find by name"), "zz");
  const panel = emptyState("No senior's name has “zz” in it");
  expect(panel.querySelector("[data-picture='door']")).not.toBeNull();
  expect(within(panel).getByRole("button", { name: "Clear the filter" })).toBeInTheDocument();
});

test("an empty tasks list says what will appear, beside its picture, and offers no action it does not have", async () => {
  staffApi({ "GET /api/tasks?scope=todo": [], "GET /api/tasks?scope=today": [] });
  renderAt("/staff/tasks");
  const panel = emptyState(await main().findByText("Nothing to do right now").then((e) => e.textContent!));
  expect(within(panel).getByText("New meal orders, item deliveries and visits will appear here")).toBeInTheDocument();
  expect(panel.querySelector("[data-picture='door']")).not.toBeNull();
  // Tasks come from meal orders, goods requests and follow-up visits: no button here makes one
  expect(within(panel).queryByRole("button")).not.toBeInTheDocument();
  expect(within(panel).queryByRole("link")).not.toBeInTheDocument();
  // The header's line says its zeros, as a count does
  expectHeader(main().getByRole("heading", { level: 1, name: "Tasks" }), "0 to do, 0 to assign");
  await userEvent.click(main().getByRole("tab", { name: "Today" }));
  const today = emptyState(await main().findByText("No tasks today").then((e) => e.textContent!));
  expect(within(today).getByText("Tasks whose delivery window falls on today will appear here")).toBeInTheDocument();
});

test("each empty stock tab says what will appear beside the goods' picture", async () => {
  staffApi({ "GET /api/stock": NO_STOCK });
  renderAt("/staff/stock");
  const receive = emptyState(await main().findByText("Nothing to receive").then((e) => e.textContent!));
  expect(receive.querySelector("[data-picture='box']")).not.toBeNull();
  await userEvent.click(main().getByRole("tab", { name: /^In stock/ }));
  const lots = emptyState(await main().findByText("Nothing in stock").then((e) => e.textContent!));
  expect(lots.querySelector("[data-picture='box']")).not.toBeNull();
  // The empty lots keep their section and its heading; the totals still print their honest zeros
  expect(lots.closest("section")!.querySelector("h2")).toHaveTextContent("Stock lots");
  expect(within(main().getByRole("list", { name: "Totals by item" })).getByText("0")).toBeInTheDocument();
  await userEvent.click(main().getByRole("tab", { name: /^Requests/ }));
  const requests = emptyState(await main().findByText("No requests yet").then((e) => e.textContent!));
  expect(requests.querySelector("[data-picture='provision-bag']")).not.toBeNull();
});

test("an empty outbox, an empty log and a senior with no check-ins say what will appear beside a picture", async () => {
  staffApi({ "GET /api/outbox": [], "GET /api/audit?limit=50": [], "GET /api/seniors/739/checkins": [] });
  let view = renderAt("/staff/outbox");
  const outbox = emptyState(await main().findByText("No text messages yet").then((e) => e.textContent!));
  expect(outbox.querySelector("[data-picture='telephone']")).not.toBeNull();
  view.unmount();

  view = renderAt("/staff/audit");
  const log = emptyState(await main().findByText("No activity yet").then((e) => e.textContent!));
  expect(log.querySelector("[data-picture='door']")).not.toBeNull();
  view.unmount();

  renderAt("/staff/seniors/739");
  const history = within(await main().findByRole("region", { name: "Check-ins" }));
  const none = (await history.findByText("No check-ins yet")).closest(".empty-state")!;
  expect(none.querySelector("[data-picture='door']")).not.toBeNull();
});

test("a senior with no away dates says so beside the suitcase, Add in the card's header", async () => {
  staffApi();
  renderAt("/staff/seniors/739");
  const away = within(await main().findByRole("region", { name: "Away dates" }));
  const panel = (await away.findByText("No away dates")).closest(".empty-state")!;
  expect(panel.querySelector("[data-picture='suitcase']")).not.toBeNull();
  expect(within(panel as HTMLElement).getByText("While they are away, they are not asked to check in and no one is alerted")).toBeInTheDocument();
  expect(away.getByRole("button", { name: "Add" })).toBeInTheDocument();
});

test("a senior with no family contact says so beside the telephone, the way to add one under it", async () => {
  staffApi({ "GET /api/seniors/739": { ...LIM, contacts: [] } });
  renderAt("/staff/seniors/739");
  const family = within(await main().findByRole("region", { name: "Family contacts" }));
  const panel = family
    .getByText("No family contact yet. The centre is alerted straight away when they miss a check-in")
    .closest(".empty-state")!;
  expect(panel.querySelector("[data-picture='telephone']")).not.toBeNull();
  expect(family.getByRole("button", { name: "Add a family contact" })).toBeInTheDocument();
});

test("the empty lists in Chinese have no English left", async () => {
  staffApi({
    "GET /api/seniors": [],
    "GET /api/tasks?scope=todo": [],
    "GET /api/outbox": [],
    "GET /api/audit?limit=50": [],
    "GET /api/stock": NO_STOCK,
  });
  for (const [path, title] of [
    ["/staff/seniors", "还没有登记长者"],
    ["/staff/tasks", "暂时没有待办任务"],
    ["/staff/stock", "没有待接收的物资"],
    ["/staff/outbox", "还没有短信"],
    ["/staff/audit", "暂无操作记录"],
  ]) {
    const view = renderAt(path, { lang: "zh" });
    emptyState(await main().findByText(title).then((e) => e.textContent!));
    expectNoEnglish(view.container, ["Priya Nair"]);
    view.unmount();
  }
});
