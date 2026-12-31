import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type {
  DemoClockOut,
  EscalationDetailOut,
  FollowUpOut,
  SeniorDetailOut,
  StaffUserOut,
  TodayRow,
} from "../../api/types";
import { renderAt, renderStrictAt, signedInAs } from "../../test/app";
import { testUser } from "../../test/users";
import { expectNoEnglish } from "../../test/chinese";
import { reply, requestsTo } from "../../test/mockApi";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const STAFF = testUser({ id: 1, name: "Nur Aisyah", role: "staff", centre_id: 1 });

/** "10:01" → the UTC instant of that Singapore time on 1 Dec 2026. */
function sgt(hhmm: string, day = 1): string {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(2026, 11, day, h - 8, m)).toISOString();
}

function row(name: string, id: number, fields: Partial<TodayRow> = {}): TodayRow {
  return {
    senior_id: id,
    name,
    state: "CHECKED_IN",
    checked_in_at: sgt("07:42"),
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

const LIM_CENTRE = row("Lim Boon Huat", 355, {
  state: "CENTRE_ALERTED",
  checked_in_at: null,
  escalation_id: 97,
  escalation_stage: "centre",
  family_asked_at: sgt("10:01"),
  centre_alerted_at: sgt("11:01"),
});
const LIM_FAMILY = { ...LIM_CENTRE, state: "FAMILY_ALERTED" as const, escalation_stage: "family" as const, centre_alerted_at: null };
const RAJAN = row("Rajan Pillai", 357, { checked_in_at: sgt("07:17"), escalation_id: 96, unclosed_earlier: 1 });
const TAN_WAITING = row("Tan Ah Mei", 354, { state: "WAITING", checked_in_at: null });
const LIM_WAITING = row("Lim Boon Huat", 355, { state: "WAITING", checked_in_at: null });
const GOH = row("Goh Kim Seng", 360, {
  checked_in_at: sgt("07:42"),
  meals: [
    {
      meal: "lunch",
      dish_name: "Fish porridge",
      stall_name: "Ah Lim Stall",
      window_start: sgt("12:00"),
      window_end: sgt("13:00"),
      status: "placed",
    },
  ],
  goods: [{ category: "adult_diapers", category_name: "Adult diapers (pack)", qty: 2, status: "allocated", task_status: "open" }],
  overdue_deliveries: 1,
});
const OPEN_CALL = { id: 77, reason: "mood_not_good" as const, created_at: sgt("07:47"), done_at: null, note: null, detail: null };
const WONG_UNWELL = row("Wong Siew Lan", 356, { checked_in_at: sgt("07:47"), follow_up: OPEN_CALL });
const CHEN_AWAY = row("Chen Mei Hua", 358, { state: "AWAY", checked_in_at: null });
const HAL_CLOSED = row("Hal Closed", 362, { state: "CLOSED", checked_in_at: null, escalation_id: 90 });

const MORNING = [RAJAN, LIM_WAITING, TAN_WAITING, GOH, CHEN_AWAY];
const ELEVEN = [LIM_CENTRE, RAJAN, GOH, CHEN_AWAY];

const CLOCK: DemoClockOut = { now: sgt("11:01"), offset_minutes: 181, is_demo: true };

const LIM: SeniorDetailOut = {
  id: 355,
  name: "Lim Boon Huat",
  phone: "+6580000002",
  address: "Blk 79 Redhill Lane, #08-03",
  x: 26000,
  y: 30000,
  checkin_start: "07:00:00",
  checkin_end: "10:00:00",
  diet_flags: [],
  weekly_meal_credit_cents: 3000,
  consent_at: sgt("09:00", 2),
  staff_notes: null,
  care_note: "Ring the bell and wait; he walks slowly",
  contacts: [{ family_id: 20, family_name: "Lim Mei Ling", priority: 1 }],
};

const CASE: EscalationDetailOut = {
  id: 97,
  senior_id: 355,
  senior_name: "Lim Boon Huat",
  day: "2026-12-01",
  opened_at: sgt("10:01"),
  family_contact_name: "Lim Mei Ling",
  family_notified_at: sgt("10:01"),
  family_reply: null,
  family_reply_at: null,
  centre_alerted_at: sgt("11:01"),
  closed_at: null,
  outcome: null,
  note: null,
  visits: [],
};
const VISITING: EscalationDetailOut = {
  ...CASE,
  visits: [
    {
      id: 400,
      volunteer_name: "Ahmad Ismail",
      status: "assigned",
      window_end: sgt("13:05"),
      completed_at: null,
      seen_well: null,
      note: null,
    },
  ],
};
const CLOSED: EscalationDetailOut = {
  ...VISITING,
  visits: [{ ...VISITING.visits[0], status: "done", completed_at: sgt("11:40"), seen_well: true, note: "Phone battery was flat" }],
  closed_at: sgt("11:40"),
  outcome: "volunteer_seen_well",
};

const VOLUNTEERS: StaffUserOut[] = [
  { id: 340, name: "Ahmad Ismail", email: "ahmad@example.com", role: "volunteer" }, // taste-skill-ignore: spec §11 uses example.com addresses
  { id: 341, name: "Ong Wei Jie", email: "weijie@example.com", role: "volunteer" }, // taste-skill-ignore: spec §11 uses example.com addresses
];

function board(rows: () => TodayRow[], routes: Record<string, unknown> = {}) {
  return signedInAs(STAFF, {
    "GET /api/today": () => ({ rows: rows() }),
    "GET /api/demo-clock": CLOCK,
    "GET /api/seniors/355": LIM,
    "GET /api/users?role=volunteer": VOLUNTEERS,
    "GET /api/escalations/97": CASE,
    ...routes,
  });
}

function main() {
  return within(screen.getByRole("main"));
}

let TABLE = "Today's seniors"; // the board's name: the Chinese tests change it
afterEach(() => {
  TABLE = "Today's seniors";
  PANEL = "Follow up: ";
  FOLLOW_UP = "Follow up";
});
let PANEL = "Follow up: ";
let FOLLOW_UP = "Follow up";

async function boardRows() {
  const table = await main().findByRole("table", { name: TABLE });
  return within(table).getAllByRole("row").slice(1); // the first row is the header
}

async function rowOf(name: string) {
  const rows = await boardRows();
  const found = rows.find((r) => within(r).queryByText(name, { selector: "th *, th" }));
  if (!found) throw new Error(`No row for ${name}`);
  return found;
}

async function openPanel() {
  const lim = await rowOf("Lim Boon Huat");
  await userEvent.click(within(lim).getByRole("button", { name: FOLLOW_UP }));
  return within(await screen.findByRole("region", { name: `${PANEL}Lim Boon Huat` }));
}

// --- the board ---------------------------------------------------------------------------------------------------

test("the board puts centre-alerted seniors first, tinted red with words, with Send a visit and Close with outcome", async () => {
  board(() => ELEVEN);
  renderAt("/staff");
  const [first] = await boardRows();
  expect(first).toHaveTextContent("Lim Boon Huat");
  expect(first).toHaveClass("row-centre");
  expect(within(first).getByText("No check-in")).toHaveClass("state-centre");
  expect(first).toHaveTextContent("Centre alerted at 11:01");

  const panel = await openPanel();
  expect(await panel.findByRole("button", { name: "Send" })).toBeInTheDocument();
  expect(panel.getByRole("combobox", { name: "Send a visit" })).toBeInTheDocument();
  expect(panel.getByRole("button", { name: "Close with outcome" })).toBeInTheDocument();
});

test.each([
  ["the morning", MORNING, "1 senior needs follow-up now", "2 have not checked in yet"],
  ["11:01", [LIM_CENTRE, { ...RAJAN }, { ...LIM_FAMILY, senior_id: 400, name: "Wong Siew Lan" }, CHEN_AWAY],
    "2 seniors need follow-up now", "1 family is being asked"],
  ["10:01", [LIM_FAMILY, { ...LIM_FAMILY, senior_id: 354, name: "Tan Ah Mei" }, GOH],
    "No one needs follow-up now", "2 families are being asked"],
  ["a quiet day", [GOH, CHEN_AWAY, HAL_CLOSED], "Everyone has checked in or is accounted for", null],
])("the title row answers who needs me now: %s", async (_label, rows, lead, rest) => {
  board(() => rows as TodayRow[]);
  renderAt("/staff");
  const heading = await main().findByRole("heading", { level: 1, name: lead });
  const titleRow = heading.closest("header")!;
  if (rest) expect(titleRow).toHaveTextContent(`${lead}${rest}`);
  else expect(titleRow.querySelector(".staff-answer")).toHaveTextContent(new RegExp(`^${lead}$`));
});

test("the summary strip counts each state, and follow-up apart", async () => {
  // A board has one row per senior: the second senior still to check in is another senior, not Lim again
  board(() => [LIM_CENTRE, RAJAN, { ...LIM_WAITING, senior_id: 359, name: "Ng Poh Choo" }, TAN_WAITING, GOH, CHEN_AWAY]);
  renderAt("/staff");
  const strip = within(await main().findByRole("list", { name: "Today in numbers" }));
  const count = (label: string) => strip.getByText(label).closest("li");
  expect(count("Needs follow-up")).toHaveTextContent("2");
  expect(count("Checked in")).toHaveTextContent("2");
  expect(count("Still to check in")).toHaveTextContent("2");
  expect(count("Family asked")).toHaveTextContent("0");
  expect(count("Away")).toHaveTextContent("1");
});

test("row actions appear only where there is something to do", async () => {
  board(() => [LIM_FAMILY, RAJAN, TAN_WAITING, GOH, CHEN_AWAY, HAL_CLOSED]);
  renderAt("/staff");
  const buttons = async (name: string) =>
    within(await rowOf(name))
      .queryAllByRole("button")
      .map((b) => b.textContent);
  expect(await buttons("Lim Boon Huat")).toEqual(["Follow up"]);
  expect(await buttons("Rajan Pillai")).toEqual(["Follow up"]);
  expect(await buttons("Tan Ah Mei")).toEqual(["Check in"]);
  // A short label in the row, and a full name for screen readers.
  expect(within(await rowOf("Tan Ah Mei")).getByRole("button", { name: "Record check-in for Tan Ah Mei" })).toHaveTextContent(
    "Check in",
  );
  expect(await buttons("Goh Kim Seng")).toEqual([]);
  expect(await buttons("Chen Mei Hua")).toEqual([]);
  expect(await buttons("Hal Closed")).toEqual([]);
});

test("each row says its stage, its meals and goods, and late deliveries in words", async () => {
  board(() => [LIM_FAMILY, RAJAN, GOH]);
  renderAt("/staff");
  expect(await rowOf("Lim Boon Huat")).toHaveTextContent("Family asked at 10:01");
  expect(await rowOf("Rajan Pillai")).toHaveTextContent("Open from an earlier day");
  const goh = await rowOf("Goh Kim Seng");
  expect(within(goh).getByText(/Checked in/)).toHaveTextContent("Checked in 07:42");
  expect(goh).toHaveTextContent("Lunch 12:00 to 13:00");
  expect(goh).toHaveTextContent("Adult diapers (pack) × 2, to assign");
  expect(goh).toHaveTextContent("1 delivery late");
});

test("Record check-in posts for the senior and refreshes the board", async () => {
  let rows = [TAN_WAITING, GOH];
  const api = board(() => rows, {
    "POST /api/seniors/354/checkins": () => {
      rows = [{ ...TAN_WAITING, state: "CHECKED_IN", checked_in_at: sgt("09:10") }, GOH];
      return reply(201, {});
    },
  });
  renderAt("/staff");
  await userEvent.click(within(await rowOf("Tan Ah Mei")).getByRole("button", { name: "Record check-in for Tan Ah Mei" }));
  await waitFor(() => expect(requestsTo(api, "POST /api/seniors/354/checkins")).toEqual([{}]));
  expect(await rowOf("Tan Ah Mei")).toHaveTextContent("Checked in 09:10");
});

test("a board that cannot load says so and offers to try again", async () => {
  board(() => ELEVEN, { "GET /api/today": reply(500, { error: "boom", message: "boom" }) });
  renderAt("/staff");
  expect(await main().findByRole("alert")).toHaveTextContent("We cannot load today's board");
  expect(main().getByRole("button", { name: "Try again" })).toBeInTheDocument();
});

test("the board refetches every 15 seconds", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const api = board(() => ELEVEN);
  renderAt("/staff");
  await boardRows();
  const before = requestsTo(api, "GET /api/today").length;
  await act(async () => {
    vi.advanceTimersByTime(15_000);
  });
  await waitFor(() => expect(requestsTo(api, "GET /api/today").length).toBeGreaterThan(before));
});

// --- the follow-up panel -----------------------------------------------------------------------------------------

test("the panel shows who, the contacts and the case as a timeline in plain words", async () => {
  board(() => ELEVEN, { "GET /api/escalations/97": VISITING });
  renderAt("/staff");
  const panel = await openPanel();
  expect(await panel.findByText("+65 8000 0002")).toBeInTheDocument();
  expect(panel.getByText("Blk 79 Redhill Lane, #08-03")).toBeInTheDocument();
  expect(panel.getByText("Ring the bell and wait; he walks slowly")).toBeInTheDocument();
  expect(panel.getByText("Lim Mei Ling")).toBeInTheDocument();
  const steps = within(panel.getByRole("list", { name: "What has happened" }))
    .getAllByRole("listitem")
    .map((li) => li.textContent);
  expect(steps).toEqual([
    "10:00No check-in",
    "10:01Lim Mei Ling asked by SMS",
    "11:01No reply. Centre alerted",
    "11:05Ahmad Ismail sent to visit, due by 13:05",
  ]);
});

test("a failed volunteer lookup can be retried without reading the senior's record again", async () => {
  let attempts = 0;
  const api = board(() => ELEVEN, {
    "GET /api/users?role=volunteer": () => ++attempts === 1 ? reply(503, { message: "Unavailable" }) : VOLUNTEERS,
  });
  renderStrictAt("/staff");
  const panel = await openPanel();
  expect(await panel.findByText(LIM.address)).toBeInTheDocument();
  expect(panel.getByRole("button", { name: "Send" })).toBeDisabled();
  // A successful refresh of the case must not dismiss the volunteer error.
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(panel.getByRole("alert")).toHaveTextContent("We cannot load the volunteer list");
  const reads = requestsTo(api, "GET /api/escalations/97").length;
  await userEvent.click(panel.getByRole("button", { name: "Try again" }));
  await userEvent.selectOptions(panel.getByRole("combobox", { name: "Send a visit" }), "Ahmad Ismail");
  expect(panel.getByRole("button", { name: "Send" })).toBeEnabled();
  expect(panel.queryByRole("alert")).toBeNull();
  expect(attempts).toBe(2);
  expect(requestsTo(api, "GET /api/seniors/355")).toHaveLength(1);
  expect(requestsTo(api, "GET /api/escalations/97")).toHaveLength(reads);
});

test("in Chinese a failed lookup is distinct from an empty volunteer list", async () => {
  inChinese();
  let attempts = 0;
  board(() => ELEVEN, {
    "GET /api/users?role=volunteer": () => ++attempts === 1 ? reply(503, { message: "服务暂时不可用" }) : [],
  });
  renderAt("/staff", ZH);
  const panel = await openPanel();
  expect(await panel.findByRole("alert")).toHaveTextContent("没能加载义工名单");
  await userEvent.click(panel.getByRole("button", { name: "再试一次" }));
  expect(panel.queryByRole("alert")).toBeNull();
  expect(panel.getByRole("combobox")).toHaveDisplayValue("暂无可选的义工");
  expect(panel.getByRole("button", { name: "发送" })).toBeDisabled();
  expect(panel.getByRole("button", { name: "选择结果并结案" })).toBeEnabled();
});

test("a senior record retry keeps the case timeline and the volunteer picked for a visit", async () => {
  let attempts = 0;
  const api = board(() => ELEVEN, {
    "GET /api/seniors/355": () => ++attempts === 1 ? reply(503, { message: "Unavailable" }) : LIM,
  });
  renderAt("/staff");
  const panel = await openPanel();
  expect(await panel.findByRole("alert")).toHaveTextContent("We cannot load this record");
  expect(panel.getByText("Lim Mei Ling asked by SMS")).toBeInTheDocument();
  await userEvent.selectOptions(panel.getByRole("combobox"), "Ong Wei Jie");
  await userEvent.click(panel.getByRole("button", { name: "Try again" }));
  expect(await panel.findByText(LIM.address)).toBeInTheDocument();
  expect(panel.getByRole("combobox")).toHaveDisplayValue("Ong Wei Jie");
  expect(requestsTo(api, "GET /api/users")).toHaveLength(1);
  expect(requestsTo(api, "GET /api/escalations/97")).toHaveLength(1);
});

test("retrying the first case load reuses the successful record and volunteer reads", async () => {
  let attempts = 0;
  const api = board(() => ELEVEN, {
    "GET /api/escalations/97": () => ++attempts === 1 ? reply(503, { message: "Unavailable" }) : CASE,
  });
  renderAt("/staff");
  const panel = await openPanel();
  expect(await panel.findByRole("alert")).toHaveTextContent("We cannot load this case");
  await userEvent.click(panel.getByRole("button", { name: "Try again" }));
  expect(await panel.findByText(LIM.address)).toBeInTheDocument();
  expect(panel.getByRole("option", { name: "Ahmad Ismail" })).toBeInTheDocument();
  expect(requestsTo(api, "GET /api/seniors/355")).toHaveLength(1);
  expect(requestsTo(api, "GET /api/users")).toHaveLength(1);
});

test("a case refresh failure and retry preserve the unsaved closure note and outcome", async () => {
  let attempts = 0;
  const api = board(() => ELEVEN, {
    "GET /api/escalations/97": () => ++attempts === 2 ? reply(503, { message: "Unavailable" }) : CASE,
  });
  renderAt("/staff");
  const panel = await openPanel();
  await userEvent.click(await panel.findByRole("button", { name: "Close with outcome" }));
  await userEvent.click(panel.getByLabelText("Fine, they forgot to check in"));
  await userEvent.type(panel.getByLabelText("Note (optional)"), "Called twice");
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(await panel.findByRole("alert")).toHaveTextContent("Could not refresh this case");
  await userEvent.click(panel.getByRole("button", { name: "Try again" }));
  expect(panel.queryByRole("alert")).toBeNull();
  expect(panel.getByLabelText("Fine, they forgot to check in")).toBeChecked();
  expect(panel.getByLabelText("Note (optional)")).toHaveValue("Called twice");
  expect(attempts).toBe(3);
  expect(requestsTo(api, "GET /api/seniors/355")).toHaveLength(1);
});

test.each(["open", "failed"])("a late %s response cannot overwrite a newer closure", async (result) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  let attempts = 0;
  board(() => ELEVEN, {
    "GET /api/escalations/97": async () => {
      if (++attempts === 1) return CASE;
      if (attempts > 2) return CLOSED;
      await pending;
      return result === "open" ? VISITING : reply(503, { message: "Unavailable" });
    },
  });
  renderAt("/staff");
  const panel = await openPanel();
  await panel.findByRole("button", { name: "Send" });
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  await panel.findByRole("button", { name: "Done" });
  await act(async () => { release(); });
  expect(panel.getByRole("button", { name: "Done" })).toBeInTheDocument();
  expect(panel.queryByRole("alert")).toBeNull();
});

test("send a visit posts the chosen volunteer, then refreshes the panel and the board", async () => {
  let detail = CASE;
  const api = board(() => ELEVEN, {
    "GET /api/escalations/97": () => detail,
    "POST /api/escalations/97/visit": () => {
      detail = VISITING;
      return reply(201, {});
    },
  });
  renderAt("/staff");
  const panel = await openPanel();
  const send = await panel.findByRole("button", { name: "Send" });
  expect(send).toHaveClass("btn-primary");
  await userEvent.selectOptions(panel.getByRole("combobox", { name: "Send a visit" }), "Ong Wei Jie");
  const boardLoads = requestsTo(api, "GET /api/today").length;
  await userEvent.click(send);
  await waitFor(() => expect(requestsTo(api, "POST /api/escalations/97/visit")).toEqual([{ volunteer_id: 341 }]));
  expect(await panel.findByText("Ahmad Ismail sent to visit, due by 13:05")).toBeInTheDocument();
  expect(requestsTo(api, "GET /api/today").length).toBeGreaterThan(boardLoads);
  // A visit is on its way: sending another is no longer the main action.
  expect(panel.getByRole("button", { name: "Send" })).not.toHaveClass("btn-primary");
});

test("closing needs one of the five outcomes, then posts it with the note", async () => {
  let detail = VISITING;
  const api = board(() => ELEVEN, {
    "GET /api/escalations/97": () => detail,
    "POST /api/escalations/97/close": () => {
      detail = CLOSED;
      return {};
    },
  });
  renderAt("/staff");
  const panel = await openPanel();
  await userEvent.click(await panel.findByRole("button", { name: "Close with outcome" }));
  const group = within(panel.getByRole("group", { name: "What happened?" }));
  expect(group.getAllByRole("radio").map((r) => r.closest("label")?.textContent)).toEqual([
    "Fine, they forgot to check in",
    "A volunteer saw them and they are well",
    "Unwell, referred for help",
    "Away and did not tell us",
    "Could not reach them. Emergency steps taken",
  ]);
  await userEvent.click(panel.getByRole("button", { name: "Close case" }));
  expect(panel.getByRole("alert")).toHaveTextContent("Choose what happened");
  expect(requestsTo(api, "POST /api/escalations/97/close")).toEqual([]);

  await userEvent.click(group.getByLabelText("A volunteer saw them and they are well"));
  await userEvent.type(panel.getByLabelText("Note (optional)"), "Phone battery was flat");
  await userEvent.click(panel.getByRole("button", { name: "Close case" }));
  await waitFor(() =>
    expect(requestsTo(api, "POST /api/escalations/97/close")).toEqual([
      { outcome: "volunteer_seen_well", note: "Phone battery was flat" },
    ]),
  );
  expect(await panel.findByText("Case closed: a volunteer saw them and they are well")).toBeInTheDocument();
  expect(panel.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();
  await userEvent.click(panel.getByRole("button", { name: "Done" }));
  expect(screen.queryByRole("region", { name: "Follow up: Lim Boon Huat" })).not.toBeInTheDocument();
});

test("a case closed elsewhere says so and refreshes", async () => {
  let detail = CASE;
  const api = board(() => ELEVEN, {
    "GET /api/escalations/97": () => detail,
    "POST /api/escalations/97/close": () => {
      detail = { ...CASE, closed_at: sgt("11:10"), outcome: "late_checkin" };
      return reply(409, { error: "escalation_closed", message: "This case is already closed" });
    },
  });
  renderAt("/staff");
  const panel = await openPanel();
  await userEvent.click(await panel.findByRole("button", { name: "Close with outcome" }));
  await userEvent.click(panel.getByLabelText("Fine, they forgot to check in"));
  const loads = requestsTo(api, "GET /api/escalations/97").length;
  await userEvent.click(panel.getByRole("button", { name: "Close case" }));
  expect(await panel.findByRole("alert")).toHaveTextContent("This case has already been closed");
  await waitFor(() => expect(requestsTo(api, "GET /api/escalations/97").length).toBeGreaterThan(loads));
  expect(await panel.findByText("Case closed: they checked in late")).toBeInTheDocument();
});

test("Record check-in in the panel posts for the senior", async () => {
  const api = board(() => ELEVEN, { "POST /api/seniors/355/checkins": reply(201, {}) });
  renderAt("/staff");
  const panel = await openPanel();
  await userEvent.click(await panel.findByRole("button", { name: "Record check-in" }));
  await waitFor(() => expect(requestsTo(api, "POST /api/seniors/355/checkins")).toEqual([{}]));
});

test("moving the demo clock refetches the board and keeps the panel open with what was typed", async () => {
  let rows = [LIM_FAMILY, RAJAN];
  const api = board(() => rows, {
    "POST /api/demo-clock": () => {
      rows = [LIM_CENTRE, RAJAN];
      return CLOCK;
    },
  });
  renderAt("/staff");
  const panel = await openPanel();
  await userEvent.click(await panel.findByRole("button", { name: "Close with outcome" }));
  await userEvent.type(panel.getByLabelText("Note (optional)"), "Called twice");
  const loads = requestsTo(api, "GET /api/today").length;

  await userEvent.click(screen.getByRole("button", { name: "11:00" }));
  await waitFor(() => expect(requestsTo(api, "GET /api/today").length).toBeGreaterThan(loads));
  expect(await rowOf("Lim Boon Huat")).toHaveTextContent("Centre alerted at 11:01");
  expect(screen.getByRole("region", { name: "Follow up: Lim Boon Huat" })).toBeInTheDocument();
  expect(panel.getByLabelText("Note (optional)")).toHaveValue("Called twice");
});

test("focus moves into the panel, and Escape returns it to the row's button", async () => {
  board(() => ELEVEN);
  renderAt("/staff");
  const lim = await rowOf("Lim Boon Huat");
  const follow = within(lim).getByRole("button", { name: "Follow up" });
  await userEvent.click(follow);
  const region = await screen.findByRole("region", { name: "Follow up: Lim Boon Huat" });
  await waitFor(() => expect(region.contains(document.activeElement)).toBe(true));
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("region", { name: "Follow up: Lim Boon Huat" })).not.toBeInTheDocument();
  expect(within(await rowOf("Lim Boon Huat")).getByRole("button", { name: "Follow up" })).toHaveFocus();
});

// --- fix round 1 ---------------------------------------------------------------------------------------------------

test("Follow up opens the case the row points to, an open earlier one when today's is closed", async () => {
  const earlier = { ...CASE, id: 96, senior_id: 357, senior_name: "Rajan Pillai", day: "2026-11-30" };
  const api = board(() => [RAJAN], {
    "GET /api/escalations/96": earlier,
    "GET /api/seniors/357": { ...LIM, id: 357, name: "Rajan Pillai", contacts: [] },
  });
  renderAt("/staff");
  expect(await rowOf("Rajan Pillai")).toHaveTextContent("Open from an earlier day");
  await userEvent.click(within(await rowOf("Rajan Pillai")).getByRole("button", { name: "Follow up" }));
  await screen.findByRole("region", { name: "Follow up: Rajan Pillai" });
  await waitFor(() => expect(requestsTo(api, "GET /api/escalations/96")).toHaveLength(1));
});

test("Escape inside the note does not close the panel or lose the note", async () => {
  board(() => ELEVEN);
  renderAt("/staff");
  const panel = await openPanel();
  await userEvent.click(await panel.findByRole("button", { name: "Close with outcome" }));
  const note = panel.getByLabelText("Note (optional)");
  await userEvent.type(note, "Called twice{Escape}");
  expect(screen.getByRole("region", { name: "Follow up: Lim Boon Huat" })).toBeInTheDocument();
  expect(note).toHaveValue("Called twice");
  await userEvent.click(panel.getByLabelText("Fine, they forgot to check in"));
  await userEvent.keyboard("{Escape}");
  expect(screen.getByRole("region", { name: "Follow up: Lim Boon Huat" })).toBeInTheDocument();
});

test("a 15-second refresh reloads the case but never re-reads the senior's record", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const api = board(() => ELEVEN);
  renderAt("/staff");
  const panel = await openPanel();
  await panel.findByText("Lim Mei Ling asked by SMS");
  const cases = requestsTo(api, "GET /api/escalations/97").length;
  await act(async () => {
    vi.advanceTimersByTime(15_000);
  });
  await waitFor(() => expect(requestsTo(api, "GET /api/escalations/97").length).toBeGreaterThan(cases));
  expect(requestsTo(api, "GET /api/seniors/355")).toHaveLength(1);
});

test("a slower earlier board response never overwrites a newer one", async () => {
  let release: (() => void) | null = null;
  let calls = 0;
  board(() => [LIM_FAMILY, RAJAN], {
    "GET /api/today": async () => {
      calls += 1;
      if (calls === 2) {
        await new Promise<void>((resolve) => (release = resolve)); // the first refresh hangs
        return { rows: [LIM_FAMILY, RAJAN] };
      }
      return { rows: calls === 1 ? [LIM_FAMILY, RAJAN] : [LIM_CENTRE, RAJAN] };
    },
    "POST /api/demo-clock": CLOCK,
  });
  renderAt("/staff");
  expect(await rowOf("Lim Boon Huat")).toHaveTextContent("Family asked at 10:01");
  await act(async () => {
    window.dispatchEvent(new Event("focus")); // refresh 2: hangs
  });
  await userEvent.click(screen.getByRole("button", { name: "11:00" })); // refresh 3: centre alerted
  await waitFor(async () => expect(await rowOf("Lim Boon Huat")).toHaveTextContent("Centre alerted at 11:01"));
  await act(async () => release?.());
  expect(await rowOf("Lim Boon Huat")).toHaveTextContent("Centre alerted at 11:01");
});

test("below 1024px the panel is a modal dialog that keeps focus inside", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width: 1024px"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  board(() => ELEVEN);
  renderAt("/staff");
  const lim = await rowOf("Lim Boon Huat");
  await userEvent.click(within(lim).getByRole("button", { name: "Follow up" }));
  const dialog = await screen.findByRole("dialog", { name: "Follow up: Lim Boon Huat" });
  expect(dialog).toHaveAttribute("aria-modal", "true");
  expect(document.body.style.overflow).toBe("hidden");
  await within(dialog).findByRole("button", { name: "Close with outcome" });
  for (let i = 0; i < 12; i += 1) {
    await userEvent.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
  }
  await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  expect(document.body.style.overflow).toBe("");
});

// --- the call-back of a senior who does not feel well ---------------------------------------------------------------

test("a senior who does not feel well has a call-back in words and Mark called, apart from Follow up", async () => {
  board(() => [LIM_FAMILY, WONG_UNWELL, TAN_WAITING, GOH]);
  renderAt("/staff");
  const wong = await rowOf("Wong Siew Lan");
  expect(wong).toHaveTextContent("Not feeling well. Call them");
  expect(within(wong).getAllByRole("button").map((b) => b.textContent)).toEqual(["Mark called"]);
  expect(within(wong).getByRole("button", { name: "Mark called: Wong Siew Lan" })).toHaveClass("btn-secondary");
  expect(within(await rowOf("Lim Boon Huat")).getAllByRole("button").map((b) => b.textContent)).toEqual(["Follow up"]);
  const strip = within(main().getByRole("list", { name: "Today in numbers" }));
  expect(strip.getByText("To call back").closest("li")).toHaveTextContent("1");
  expect(main().getByRole("heading", { level: 1 }).closest("header")).toHaveTextContent("1 senior to call back");
});

test("Mark called opens a form in the row; Save call posts what they said and the row reads Called back", async () => {
  let rows = [WONG_UNWELL, GOH];
  const api = board(() => rows, {
    "POST /api/follow-ups/77/done": () => {
      const done = { ...OPEN_CALL, done_at: sgt("09:40"), note: "Has a cold, resting at home" };
      rows = [{ ...WONG_UNWELL, follow_up: done }, GOH];
      return done;
    },
  });
  renderAt("/staff");
  await userEvent.click(within(await rowOf("Wong Siew Lan")).getByRole("button", { name: "Mark called: Wong Siew Lan" }));
  const form = within(await main().findByRole("form", { name: "Call back Wong Siew Lan" }));
  const field = form.getByRole("textbox", { name: "What they said (optional)" });
  expect(field).toHaveFocus();
  // While its form is open the row's trigger is hidden, as on the stock page.
  expect(within(await rowOf("Wong Siew Lan")).queryByRole("button", { name: "Mark called: Wong Siew Lan" })).toBeNull();
  expect(form.getByRole("button", { name: "Save call" })).toHaveClass("btn-primary");
  expect(main().getAllByRole("button").filter((b) => b.classList.contains("btn-primary"))).toHaveLength(1);
  await userEvent.type(field, "  Has a cold, resting at home ");
  await userEvent.click(form.getByRole("button", { name: "Save call" }));
  await waitFor(() =>
    expect(requestsTo(api, "POST /api/follow-ups/77/done")).toEqual([{ note: "Has a cold, resting at home" }]),
  );
  const wong = await rowOf("Wong Siew Lan");
  await waitFor(() => expect(wong).toHaveTextContent("Called back at 09:40"));
  expect(within(wong).queryAllByRole("button")).toEqual([]);
  // What they said, under the time, as its own line.
  expect(within(wong).getByText("Has a cold, resting at home")).toHaveClass("called-note");
  expect(main().queryByRole("form", { name: "Call back Wong Siew Lan" })).not.toBeInTheDocument();
  expect(within(wong).getByText("Called back at 09:40")).toHaveFocus();
});

test("Save call with nothing typed sends no note; Cancel closes the form and returns focus", async () => {
  const api = board(() => [WONG_UNWELL], { "POST /api/follow-ups/77/done": { ...OPEN_CALL, done_at: sgt("09:40") } });
  renderAt("/staff");
  const markCalled = async () =>
    within(await rowOf("Wong Siew Lan")).getByRole("button", { name: "Mark called: Wong Siew Lan" });
  await userEvent.click(await markCalled());
  await userEvent.click(within(main().getByRole("form", { name: "Call back Wong Siew Lan" })).getByRole("button", { name: "Cancel" }));
  expect(main().queryByRole("form")).not.toBeInTheDocument();
  expect(await markCalled()).toHaveFocus();
  await userEvent.click(await markCalled());
  await userEvent.click(within(main().getByRole("form")).getByRole("button", { name: "Save call" }));
  await waitFor(() => expect(requestsTo(api, "POST /api/follow-ups/77/done")).toEqual([{}]));
});

test("a call-back that cannot be saved says so in the form and keeps what was typed", async () => {
  board(() => [WONG_UNWELL], { "POST /api/follow-ups/77/done": reply(500, { error: "boom", message: "Server error" }) });
  renderAt("/staff");
  await userEvent.click(within(await rowOf("Wong Siew Lan")).getByRole("button", { name: "Mark called: Wong Siew Lan" }));
  const form = within(main().getByRole("form", { name: "Call back Wong Siew Lan" }));
  await userEvent.type(form.getByRole("textbox", { name: "What they said (optional)" }), "No answer");
  await userEvent.click(form.getByRole("button", { name: "Save call" }));
  expect(await form.findByRole("alert")).toHaveTextContent("We could not save the call");
  expect(form.getByRole("textbox", { name: "What they said (optional)" })).toHaveValue("No answer");
});

test("a call-back already marked by someone else refreshes the board to show it", async () => {
  let rows = [WONG_UNWELL];
  board(() => rows, {
    "POST /api/follow-ups/77/done": () => {
      rows = [{ ...WONG_UNWELL, follow_up: { ...OPEN_CALL, done_at: sgt("09:31") } }];
      return reply(409, { error: "already_done", message: "This call-back is already marked done" });
    },
  });
  renderAt("/staff");
  await userEvent.click(within(await rowOf("Wong Siew Lan")).getByRole("button", { name: "Mark called: Wong Siew Lan" }));
  await userEvent.click(within(main().getByRole("form")).getByRole("button", { name: "Save call" }));
  await waitFor(async () => expect(await rowOf("Wong Siew Lan")).toHaveTextContent("Called back at 09:31"));
  expect(main().queryByRole("form")).not.toBeInTheDocument();
});

test("the call-back form and the follow-up panel are never open together", async () => {
  board(() => [LIM_CENTRE, WONG_UNWELL]);
  renderAt("/staff");
  await userEvent.click(within(await rowOf("Wong Siew Lan")).getByRole("button", { name: "Mark called: Wong Siew Lan" }));
  expect(main().getByRole("form", { name: "Call back Wong Siew Lan" })).toBeInTheDocument();
  await openPanel();
  expect(main().queryByRole("form", { name: "Call back Wong Siew Lan" })).not.toBeInTheDocument();
  await userEvent.click(within(await rowOf("Wong Siew Lan")).getByRole("button", { name: "Mark called: Wong Siew Lan" }));
  expect(screen.queryByRole("region", { name: "Follow up: Lim Boon Huat" })).not.toBeInTheDocument();
  // Focus stays in the form just opened, not on the closed panel's "Follow up" button.
  await waitFor(() =>
    expect(within(main().getByRole("form", { name: "Call back Wong Siew Lan" })).getByRole("textbox")).toHaveFocus(),
  );
  await new Promise((r) => setTimeout(r, 50));
  expect(within(main().getByRole("form", { name: "Call back Wong Siew Lan" })).getByRole("textbox")).toHaveFocus();
});

test("a call-back saved without a note shows only the time", async () => {
  board(() => [{ ...WONG_UNWELL, follow_up: { ...OPEN_CALL, done_at: sgt("09:40") } }]);
  renderAt("/staff");
  const wong = await rowOf("Wong Siew Lan");
  expect(wong).toHaveTextContent("Called back at 09:40");
  expect(wong.querySelector(".called-note")).toBeNull();
});

// Task 16 (W6): reading a senior's record is audited, so one opening of the panel reads it once: not again after the
// panel's own actions, and not twice when the app mounts effects twice (StrictMode in development, as in main.tsx).
test("open, send a visit and close: the senior's record is read once", async () => {
  let detail = CASE;
  const api = board(() => ELEVEN, {
    "GET /api/escalations/97": () => detail,
    "POST /api/escalations/97/visit": () => {
      detail = VISITING;
      return reply(201, {});
    },
    "POST /api/escalations/97/close": () => {
      detail = CLOSED;
      return {};
    },
  });
  renderStrictAt("/staff");
  const panel = await openPanel();
  await userEvent.selectOptions(await panel.findByRole("combobox", { name: "Send a visit" }), "Ong Wei Jie");
  await userEvent.click(panel.getByRole("button", { name: "Send" }));
  expect(await panel.findByText("Ahmad Ismail sent to visit, due by 13:05")).toBeInTheDocument();
  await userEvent.click(panel.getByRole("button", { name: "Close with outcome" }));
  await userEvent.click(panel.getByLabelText("A volunteer saw them and they are well"));
  await userEvent.click(panel.getByRole("button", { name: "Close case" }));
  expect(await panel.findByText("Case closed: a volunteer saw them and they are well")).toBeInTheDocument();
  await userEvent.click(panel.getByRole("button", { name: "Done" }));
  expect(requestsTo(api, "GET /api/seniors/355")).toHaveLength(1);
});

// --- Fix round 1: a volunteer's "No" with no open case becomes a call-back -----------------------------------------

const CONCERN = {
  id: 78,
  reason: "volunteer_concern" as const,
  created_at: sgt("12:20"),
  done_at: null,
  note: null,
  detail: "No answer at the door. Neighbour says she has not been out since Sunday",
};

const CONCERN_WORDS = { id: 78, words: CONCERN.detail, volunteer_name: "Ahmad Ismail", at: sgt("12:20") };

function concernLine() {
  return main().getByText((_, el) => el?.classList.contains("concern-words") ?? false);
}

test("a volunteer's concern with no case open: the phrase, the attributed words under the row, and Mark called", async () => {
  let rows = [{ ...WONG_UNWELL, follow_up: CONCERN, concerns: [CONCERN_WORDS] }, GOH];
  const api = board(() => rows, {
    "POST /api/follow-ups/78/done": () => {
      const done = { ...CONCERN, done_at: sgt("12:40"), note: "She was at the clinic" };
      rows = [{ ...WONG_UNWELL, follow_up: done, concerns: [] }, GOH];
      return done;
    },
  });
  renderAt("/staff");
  const wong = await rowOf("Wong Siew Lan");
  expect(wong).toHaveTextContent("Volunteer has a concern. Call them");
  expect(wong).not.toHaveTextContent("No answer at the door"); // the words are in a line of their own
  const words = concernLine();
  expect(words).toHaveTextContent(`Concern from Ahmad Ismail, 12:20: “${CONCERN.detail}”`);
  expect(words.closest("tr")?.previousElementSibling).toBe(wong);
  expect(words.closest("td")).toHaveAttribute("colspan", "5");
  const strip = within(main().getByRole("list", { name: "Today in numbers" }));
  expect(strip.getByText("To call back").closest("li")).toHaveTextContent("1");

  await userEvent.click(within(wong).getByRole("button", { name: "Mark called: Wong Siew Lan" }));
  // row, the volunteer's words, then the form
  const form = main().getByLabelText("What they said (optional)").closest("tr");
  expect(form?.previousElementSibling).toBe(concernLine().closest("tr"));
  await userEvent.type(main().getByLabelText("What they said (optional)"), "She was at the clinic");
  await userEvent.click(main().getByRole("button", { name: "Save call" }));
  await waitFor(() => expect(requestsTo(api, "POST /api/follow-ups/78/done")).toEqual([{ note: "She was at the clinic" }]));
  expect(await within(await rowOf("Wong Siew Lan")).findByText(/Called back at 12:40/)).toBeInTheDocument();
  expect(main().queryByText((_, el) => el?.classList.contains("concern-words") ?? false)).toBeNull();
});

test("with a case open the concern's words show and the row keeps Follow up; once the case closes, Mark called", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let rows: TodayRow[] = [
    { ...LIM_FAMILY, follow_up: { ...CONCERN, id: 79 }, concerns: [{ ...CONCERN_WORDS, id: 79, words: "No answer at the door" }] },
  ];
  board(() => rows);
  renderAt("/staff");
  let lim = await rowOf("Lim Boon Huat");
  expect(concernLine()).toHaveTextContent("Concern from Ahmad Ismail, 12:20: “No answer at the door”");
  expect(within(lim).getAllByRole("button").map((b) => b.textContent)).toEqual(["Follow up"]);
  expect(lim).not.toHaveTextContent("Call them");
  // The family reaches him: the case closes and, at the next refresh, the concern becomes the row's action.
  rows = [{ ...rows[0], state: "CLOSED", escalation_stage: null }];
  await act(async () => {
    vi.advanceTimersByTime(15_000);
  });
  await waitFor(async () => expect(await rowOf("Lim Boon Huat")).toHaveTextContent("Volunteer has a concern. Call them"));
  lim = await rowOf("Lim Boon Huat");
  expect(within(lim).getByRole("button", { name: "Mark called: Lim Boon Huat" })).toBeInTheDocument();
  vi.useRealTimers();
});

test("a mood call-back and a concern both open: Mark called takes the mood first, then the concern", async () => {
  const MOOD: FollowUpOut = { ...OPEN_CALL };
  let rows: TodayRow[] = [{ ...WONG_UNWELL, follow_up: MOOD, concerns: [CONCERN_WORDS] }];
  const api = board(() => rows, {
    "POST /api/follow-ups/77/done": () => {
      rows = [{ ...WONG_UNWELL, follow_up: CONCERN, concerns: [CONCERN_WORDS] }];
      return { ...MOOD, done_at: sgt("12:30") };
    },
  });
  renderAt("/staff");
  let wong = await rowOf("Wong Siew Lan");
  expect(wong).toHaveTextContent("Not feeling well. Call them");
  expect(concernLine()).toHaveTextContent("Ahmad Ismail");
  const strip = within(main().getByRole("list", { name: "Today in numbers" }));
  expect(strip.getByText("To call back").closest("li")).toHaveTextContent("1");
  await userEvent.click(within(wong).getByRole("button", { name: "Mark called: Wong Siew Lan" }));
  await userEvent.click(main().getByRole("button", { name: "Save call" }));
  await waitFor(() => expect(requestsTo(api, "POST /api/follow-ups/77/done")).toHaveLength(1));
  wong = await rowOf("Wong Siew Lan");
  await waitFor(() => expect(wong).toHaveTextContent("Volunteer has a concern. Call them"));
  expect(within(wong).getByRole("button", { name: "Mark called: Wong Siew Lan" })).toBeInTheDocument();
});

test("the strip's 'To call back' counts both reasons", async () => {
  board(() => [WONG_UNWELL, { ...GOH, follow_up: CONCERN }]);
  renderAt("/staff");
  await rowOf("Goh Kim Seng");
  const strip = within(main().getByRole("list", { name: "Today in numbers" }));
  expect(strip.getByText("To call back").closest("li")).toHaveTextContent("2");
});

test("the panel's timeline gives a visit recorded as 'No' with the volunteer's words", async () => {
  const noVisit = {
    ...VISITING,
    visits: [{ ...VISITING.visits[0], status: "done", completed_at: sgt("11:02"), seen_well: false, note: "No answer at the door" }],
  };
  board(() => ELEVEN, { "GET /api/escalations/97": noVisit });
  renderAt("/staff");
  const panel = await openPanel();
  const step = await panel.findByText("Ahmad Ismail visited: did not see them, or they were not well");
  const item = step.closest("li") as HTMLElement;
  expect(item).toHaveTextContent("11:02");
  expect(item).toHaveTextContent("“No answer at the door”");
});

// --- Fix round 3 ---------------------------------------------------------------------------------------------------

test("the concern's words line spans the visible columns: five, and four while the panel is open", async () => {
  board(() => [ELEVEN[0], { ...WONG_UNWELL, follow_up: CONCERN, concerns: [CONCERN_WORDS] }, ...ELEVEN.slice(1)]);
  renderAt("/staff");
  await rowOf("Wong Siew Lan");
  expect(concernLine().closest("td")).toHaveAttribute("colspan", "5");
  await openPanel();
  expect(concernLine().closest("td")).toHaveAttribute("colspan", "4");
});

test("a row with a concern is marked has-concern, not has-form, until its form opens", async () => {
  board(() => [{ ...WONG_UNWELL, follow_up: CONCERN, concerns: [CONCERN_WORDS] }]);
  renderAt("/staff");
  const wong = await rowOf("Wong Siew Lan");
  expect(wong).toHaveClass("has-concern");
  expect(wong).not.toHaveClass("has-form");
  await userEvent.click(within(wong).getByRole("button", { name: "Mark called: Wong Siew Lan" }));
  expect(await rowOf("Wong Siew Lan")).toHaveClass("has-form");
});

test("a concern waiting on an earlier case: the mood item is offered, the strip counts only what can be called now", async () => {
  const waiting = row("Tan Ah Mei", 354, {
    checked_in_at: sgt("08:10"),
    escalation_id: 90,
    unclosed_earlier: 1,
    follow_up: { ...OPEN_CALL, id: 80 },
    concerns: [{ ...CONCERN_WORDS, id: 81, words: "No answer at the door" }],
  });
  const onlyConcern = row("Goh Kim Seng", 360, {
    escalation_id: 91,
    unclosed_earlier: 1,
    follow_up: { ...CONCERN, id: 82 },
    concerns: [{ ...CONCERN_WORDS, id: 82 }],
  });
  board(() => [waiting, onlyConcern]);
  renderAt("/staff");
  const tan = await rowOf("Tan Ah Mei");
  expect(tan).toHaveTextContent("Not feeling well. Call them");
  expect(within(tan).getByRole("button", { name: "Mark called: Tan Ah Mei" })).toBeInTheDocument();
  expect((tan.nextElementSibling as HTMLElement).querySelector(".concern-words")).toHaveTextContent("No answer at the door");
  const goh = await rowOf("Goh Kim Seng");
  expect(within(goh).queryByRole("button", { name: /Mark called/ })).not.toBeInTheDocument();
  const strip = within(main().getByRole("list", { name: "Today in numbers" }));
  expect(strip.getByText("To call back").closest("li")).toHaveTextContent("1");
  expect(main().getByRole("heading", { level: 1 }).closest("header")).toHaveTextContent("1 senior to call back");
});

test("a delivery line keeps its status whole: the item and its comma, then the status that never breaks", async () => {
  board(() => [GOH]);
  renderAt("/staff");
  const goh = await rowOf("Goh Kim Seng");
  const status = within(goh).getByText(/^(to assign|on its way|delivered|not delivered)$/);
  expect(status).toHaveClass("delivery-status");
  expect(status.previousElementSibling?.textContent).toBe("Adult diapers (pack) × 2,");
  expect(status.parentElement).toHaveTextContent("Adult diapers (pack) × 2, to assign");
});

// --- Fix round 4 ---------------------------------------------------------------------------------------------------

/** The words line of a senior's row: the row right under it. */
function wordsRowOf(seniorRow: HTMLElement): HTMLElement {
  const next = seniorRow.nextElementSibling as HTMLElement;
  expect(next).toHaveClass("row-concern");
  return next;
}

test("the words line names itself in every state: 'Concern from' the volunteer, or 'a volunteer' when unnamed", async () => {
  const waiting = { ...LIM_FAMILY, follow_up: { ...CONCERN, id: 79 }, concerns: [{ ...CONCERN_WORDS, id: 79, words: "No answer at the door" }] };
  const unnamed = { ...WONG_UNWELL, follow_up: CONCERN, concerns: [{ ...CONCERN_WORDS, volunteer_name: null, words: "Curtains drawn" }] };
  board(() => [waiting, unnamed, RAJAN]);
  renderAt("/staff");
  const lim = await rowOf("Lim Boon Huat");
  expect(wordsRowOf(lim).textContent).toBe("Concern from Ahmad Ismail, 12:20: “No answer at the door”");
  expect(wordsRowOf(await rowOf("Wong Siew Lan")).textContent).toBe("Concern from a volunteer, 12:20: “Curtains drawn”");
  // Beside another senior's panel the line reads the same
  await userEvent.click(within(await rowOf("Rajan Pillai")).getByRole("button", { name: "Follow up" }));
  expect(wordsRowOf(await rowOf("Lim Boon Huat")).textContent).toBe("Concern from Ahmad Ismail, 12:20: “No answer at the door”");
});

test("the words line is tinted with its senior's row: selected with the panel or the form, and centre alerted", async () => {
  const alerted = { ...LIM_CENTRE, follow_up: { ...CONCERN, id: 79 }, concerns: [{ ...CONCERN_WORDS, id: 79 }] };
  const callable = { ...WONG_UNWELL, follow_up: CONCERN, concerns: [CONCERN_WORDS] };
  board(() => [alerted, callable, RAJAN]);
  renderAt("/staff");
  let lim = await rowOf("Lim Boon Huat");
  let wong = await rowOf("Wong Siew Lan");
  expect(lim).toHaveClass("row-centre");
  expect(wordsRowOf(lim)).toHaveClass("row-centre");
  expect(wordsRowOf(lim)).not.toHaveClass("row-selected");
  expect(wordsRowOf(wong)).not.toHaveClass("row-centre");
  expect(wordsRowOf(wong)).not.toHaveClass("row-selected");

  // The form open in Wong's row: row, words and form are one selected block
  await userEvent.click(within(wong).getByRole("button", { name: "Mark called: Wong Siew Lan" }));
  wong = await rowOf("Wong Siew Lan");
  expect(wong).toHaveClass("row-selected");
  expect(wordsRowOf(wong)).toHaveClass("row-selected");

  // Lim's panel open: his row and his words line are selected, Wong's are not
  await openPanel();
  lim = await rowOf("Lim Boon Huat");
  wong = await rowOf("Wong Siew Lan");
  expect(lim).toHaveClass("row-selected");
  expect(wordsRowOf(lim)).toHaveClass("row-selected");
  expect(wordsRowOf(lim)).toHaveClass("row-centre");
  expect(wong).not.toHaveClass("row-selected");
  expect(wordsRowOf(wong)).not.toHaveClass("row-selected");
});

test("under the full-screen sheet the board is not folded: no has-panel, and the words line spans all five columns", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width: 1024px"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  board(() => [ELEVEN[0], { ...WONG_UNWELL, follow_up: CONCERN, concerns: [CONCERN_WORDS] }, ...ELEVEN.slice(1)]);
  renderAt("/staff");
  const lim = await rowOf("Lim Boon Huat");
  await userEvent.click(within(lim).getByRole("button", { name: "Follow up" }));
  await screen.findByRole("dialog", { name: "Follow up: Lim Boon Huat" });
  const layout = document.querySelector(".board-layout") as HTMLElement;
  expect(layout).not.toHaveClass("has-panel");
  const words = layout.querySelector(".concern-words") as HTMLElement;
  expect(words.closest("td")).toHaveAttribute("colspan", "5");
  expect(layout.querySelectorAll("thead th")).toHaveLength(5);
});

test("beside the panel the board is folded: has-panel, and the words line spans the four columns left", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("min-width: 1025px"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  board(() => [ELEVEN[0], { ...WONG_UNWELL, follow_up: CONCERN, concerns: [CONCERN_WORDS] }, ...ELEVEN.slice(1)]);
  renderAt("/staff");
  await rowOf("Wong Siew Lan");
  const layout = document.querySelector(".board-layout") as HTMLElement;
  expect(layout).not.toHaveClass("has-panel");
  await openPanel();
  expect(layout).toHaveClass("has-panel");
  expect(concernLine().closest("td")).toHaveAttribute("colspan", "4");
});

test("a concern to call: the full phrase is read once, and the short one for the folded board breaks before 'Call them'", async () => {
  board(() => [{ ...WONG_UNWELL, follow_up: CONCERN, concerns: [CONCERN_WORDS] }]);
  renderAt("/staff");
  const wong = await rowOf("Wong Siew Lan");
  const full = wong.querySelector(".phrase-long") as HTMLElement;
  const short = wong.querySelector(".phrase-short") as HTMLElement;
  expect(full.textContent).toBe("Volunteer has a concern. Call\u00a0them");
  expect(full.closest("[aria-hidden]")).toBeNull();
  expect(short).toHaveAttribute("aria-hidden", "true");
  // "Concern raised." then "Call them", held together by a no-break space: two clean lines in the narrow Case column
  expect(short.textContent).toBe("Concern raised. Call\u00a0them");
  // Assistive technology reads the instruction exactly once
  expect(within(wong).getAllByText(/Call.them/)).toHaveLength(2);
  expect(within(wong).getAllByText(/Call.them/).filter((el) => !el.closest("[aria-hidden='true']"))).toHaveLength(1);
});

test("a case closed today with a concern to call: 'Closed today' is marked, so the folded board can give its line away", async () => {
  const closed = { ...LIM_FAMILY, state: "CLOSED" as const, escalation_stage: null, follow_up: CONCERN, concerns: [CONCERN_WORDS] };
  board(() => [closed, { ...HAL_CLOSED }]);
  renderAt("/staff");
  const lim = await rowOf("Lim Boon Huat");
  const lines = lim.querySelector(".stage-lines") as HTMLElement;
  expect([...lines.children].map((el) => el.className)).toEqual(["stage stage-closed", "stage stage-call"]);
  expect(lines.children[0]).toHaveTextContent("Closed today");
  expect(within(lim).getByText("Case closed")).toBeInTheDocument(); // the chip says the same
  // On its own (no call-back) the line is the cell's only content, not inside stage-lines
  const hal = await rowOf("Hal Closed");
  expect(hal.querySelector(".stage-lines")).toBeNull();
  expect(within(hal).getByText("Closed today")).toHaveClass("stage-closed");
});

// --- Fix round 4, part 2 -------------------------------------------------------------------------------------------

test("'Call them' never splits: a no-break space holds it in the full concern phrase and in the mood phrase", async () => {
  board(() => [WONG_UNWELL, { ...GOH, follow_up: CONCERN, concerns: [CONCERN_WORDS] }]);
  renderAt("/staff");
  const mood = (await rowOf("Wong Siew Lan")).querySelector(".stage-call") as HTMLElement;
  const concern = (await rowOf("Goh Kim Seng")).querySelector(".phrase-long") as HTMLElement;
  // A wrap can only fall after the full stop: "Not feeling well." / "Call them"
  expect(mood.textContent).toBe("Not feeling well. Call\u00a0them");
  expect(concern.textContent).toBe("Volunteer has a concern. Call\u00a0them");
  // Read and matched as the plain words: a no-break space is still a space
  expect(mood).toHaveTextContent("Not feeling well. Call them");
  expect(concern).toHaveTextContent("Volunteer has a concern. Call them");
});

// --- Final fix wave: every "No" is its own call-back, and it stays until it is called ------------------------------

test("two open concerns on one senior: a words line each, oldest first, one block with the row", async () => {
  const SECOND = { id: 83, words: "Still no answer", volunteer_name: "Siti Rahman", at: sgt("12:50") };
  const NEXT = { ...CONCERN, id: 83, created_at: sgt("12:50"), detail: "Still no answer" };
  let rows: TodayRow[] = [{ ...WONG_UNWELL, follow_up: CONCERN, concerns: [CONCERN_WORDS, SECOND] }, GOH];
  const api = board(() => rows, {
    "POST /api/follow-ups/78/done": () => {
      rows = [{ ...WONG_UNWELL, follow_up: NEXT, concerns: [SECOND] }, GOH]; // the first is called: the second is next
      return { ...CONCERN, done_at: sgt("13:00") };
    },
  });
  renderAt("/staff");
  let wong = await rowOf("Wong Siew Lan");
  const first = wordsRowOf(wong);
  const second = wordsRowOf(first);
  expect(first.textContent).toBe(`Concern from Ahmad Ismail, 12:20: “${CONCERN.detail}”`);
  expect(second.textContent).toBe("Concern from Siti Rahman, 12:50: “Still no answer”");
  expect(second.nextElementSibling).toBe(await rowOf("Goh Kim Seng"));
  // The row, and a words line with another under it, drop the rule under them: the three read as one block
  expect(wong).toHaveClass("has-concern");
  expect(first).toHaveClass("has-concern");
  expect(second).not.toHaveClass("has-concern");
  // One senior to call, one button
  expect(within(wong).getAllByRole("button").map((b) => b.textContent)).toEqual(["Mark called"]);
  const strip = within(main().getByRole("list", { name: "Today in numbers" }));
  expect(strip.getByText("To call back").closest("li")).toHaveTextContent("1");

  // The form opens under the last words line, and both lines are selected with the row
  await userEvent.click(within(wong).getByRole("button", { name: "Mark called: Wong Siew Lan" }));
  const form = main().getByLabelText("What they said (optional)").closest("tr");
  expect(form?.previousElementSibling).toBe(second);
  expect(first).toHaveClass("row-selected");
  expect(second).toHaveClass("row-selected");
  await userEvent.click(main().getByRole("button", { name: "Save call" }));
  await waitFor(() => expect(requestsTo(api, "POST /api/follow-ups/78/done")).toHaveLength(1));

  // Marking the first called reveals the second: one words line left, and "Mark called" again
  await waitFor(() => expect(main().getAllByText((_, el) => el?.classList.contains("concern-words") ?? false)).toHaveLength(1));
  wong = await rowOf("Wong Siew Lan");
  expect(wordsRowOf(wong).textContent).toBe("Concern from Siti Rahman, 12:50: “Still no answer”");
  expect(within(wong).getByRole("button", { name: "Mark called: Wong Siew Lan" })).toBeInTheDocument();
});

test("a concern from an earlier day carries its day in the label; today's carries the time alone", async () => {
  // The board's clock reads 11:01 on 1 Dec. Ahmad's dinner delivery was at 18:30 on 30 Nov
  const YESTERDAY = { id: 84, words: "Nobody came to the door", volunteer_name: "Ahmad Ismail", at: sgt("18:30", 0) };
  const THIS_MORNING = { id: 85, words: "Looked pale", volunteer_name: "Siti Rahman", at: sgt("09:10") };
  const open = { ...CONCERN, id: 84, created_at: sgt("18:30", 0), detail: "Nobody came to the door" };
  board(() => [{ ...WONG_UNWELL, follow_up: open, concerns: [YESTERDAY, THIS_MORNING] }]);
  renderAt("/staff");
  const wong = await rowOf("Wong Siew Lan");
  const first = wordsRowOf(wong);
  expect(first).toHaveTextContent("Concern from Ahmad Ismail, 30 Nov 18:30: “Nobody came to the door”");
  // The date and its time are held together by no-break spaces
  expect(first.textContent).toBe("Concern from Ahmad Ismail, 30\u00a0Nov\u00a018:30: “Nobody came to the door”");
  expect(wordsRowOf(first).textContent).toBe("Concern from Siti Rahman, 09:10: “Looked pale”");
  // It is still the row's call-back to make
  expect(wong).toHaveTextContent("Volunteer has a concern. Call them");
  expect(within(wong).getByRole("button", { name: "Mark called: Wong Siew Lan" })).toBeInTheDocument();
});

test("an alerted row that has no case yet offers Check in; with its case it offers Follow up", async () => {
  // Past the window, before the scheduled check has opened the case: the state is already "alerted", with no case id
  const noCaseYet = { ...LIM_CENTRE, escalation_id: null, family_asked_at: null, centre_alerted_at: null };
  const familyNoCase = row("Tan Ah Mei", 354, { state: "FAMILY_ALERTED", checked_in_at: null, escalation_stage: "family" });
  let rows: TodayRow[] = [noCaseYet, familyNoCase];
  const api = board(() => rows, {
    "POST /api/seniors/355/checkins": () => {
      rows = [row("Lim Boon Huat", 355, { checked_in_at: sgt("11:05") }), familyNoCase];
      return reply(201, {});
    },
  });
  renderAt("/staff");
  const lim = await rowOf("Lim Boon Huat");
  const tan = await rowOf("Tan Ah Mei");
  expect(within(lim).getAllByRole("button").map((b) => b.textContent)).toEqual(["Check in"]);
  expect(within(tan).getAllByRole("button").map((b) => b.textContent)).toEqual(["Check in"]);
  expect(lim.querySelector(".col-action")).not.toHaveClass("is-empty");
  await userEvent.click(within(lim).getByRole("button", { name: "Record check-in for Lim Boon Huat" }));
  await waitFor(() => expect(requestsTo(api, "POST /api/seniors/355/checkins")).toEqual([{}]));
  expect(await within(await rowOf("Lim Boon Huat")).findByText("Checked in 11:05")).toBeInTheDocument();

  // Once the case exists the row's action is the case, as before
  rows = [LIM_CENTRE, LIM_FAMILY].map((r, i) => (i === 0 ? r : { ...r, senior_id: 354, name: "Tan Ah Mei", escalation_id: 98 }));
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  await waitFor(async () =>
    expect(within(await rowOf("Lim Boon Huat")).getAllByRole("button").map((b) => b.textContent)).toEqual(["Follow up"]),
  );
  expect(within(await rowOf("Tan Ah Mei")).getAllByRole("button").map((b) => b.textContent)).toEqual(["Follow up"]);
});

test("a case from an earlier day offers Send and Close with outcome, and no Record check-in", async () => {
  // "Record check-in" records today's check-in: it cannot close an earlier day's case, and when the senior has
  // already checked in today (as Rajan has) it would change nothing on screen
  const earlier = { ...CASE, id: 96, senior_id: 357, senior_name: "Rajan Pillai", day: "2026-11-30" };
  board(() => [LIM_CENTRE, RAJAN], {
    "GET /api/escalations/96": earlier,
    "GET /api/seniors/357": { ...LIM, id: 357, name: "Rajan Pillai", contacts: [] },
  });
  renderAt("/staff");
  await userEvent.click(within(await rowOf("Rajan Pillai")).getByRole("button", { name: "Follow up" }));
  const rajan = within(await screen.findByRole("region", { name: "Follow up: Rajan Pillai" }));
  expect(await rajan.findByText("Case from Mon 30 Nov")).toBeInTheDocument();
  const actions = within(rajan.getByRole("group", { name: "What to do" }));
  expect(actions.getAllByRole("button").map((b) => b.textContent)).toEqual(["Send", "Close with outcome"]);
  expect(actions.getByRole("button", { name: "Send" })).toHaveClass("btn-primary"); // still the one primary

  // Today's case keeps all three
  const lim = await openPanel();
  await lim.findByText("Centre alerted");
  const todays = within(lim.getByRole("group", { name: "What to do" }));
  expect(todays.getAllByRole("button").map((b) => b.textContent)).toEqual(["Send", "Record check-in", "Close with outcome"]);
});

// --- Task 11: the count cards filter the board ----------------------------------------------------------------------

const NG_WAITING = row("Ng Poh Choo", 361, { state: "WAITING", checked_in_at: null });
const TAN_FAMILY = row("Tan Ah Mei", 354, {
  state: "FAMILY_ALERTED",
  checked_in_at: null,
  escalation_id: 98,
  escalation_stage: "family",
  family_asked_at: sgt("10:31"),
});
/** Someone in every group: Lim and Rajan need follow-up, Ng is still to check in, Tan's family is asked, Wong is to
 *  call back; Rajan, Wong and Goh checked in; Chen is away and Hal's case closed today. */
const MIXED = [LIM_CENTRE, RAJAN, TAN_FAMILY, WONG_UNWELL, GOH, NG_WAITING, CHEN_AWAY, HAL_CLOSED];
const EVERYONE = ["Lim Boon Huat", "Rajan Pillai", "Tan Ah Mei", "Wong Siew Lan", "Goh Kim Seng", "Ng Poh Choo", "Chen Mei Hua", "Hal Closed"];

function numbers() {
  return within(main().getByRole("list", { name: "Today in numbers" }));
}
/** A count card, by the words of its label (its count follows them in its name). */
function card(label: string) {
  return numbers().getByRole("button", { name: new RegExp(`^${label}`) });
}
/** The seniors the board lists now, in order. */
async function listed() {
  return (await boardRows()).filter((r) => r.querySelector("th")).map((r) => r.querySelector("th")!.textContent);
}
/** The line under the list's heading that says how many are shown. */
function listCount() {
  return within(main().getByRole("heading", { level: 2 }).closest("section")!).getByRole("status");
}

test("the board's first tile is the count that needs follow-up: five cards that filter, the other counts under them", async () => {
  board(() => MIXED);
  renderAt("/staff");
  await boardRows();
  const cards = numbers().getAllByRole("button");
  expect(cards.map((c) => c.querySelector(".count-label")?.textContent)).toEqual([
    "Needs follow-up",
    "Still to check in",
    "Family asked",
    "To call back",
    "Checked in",
  ]);
  expect(cards.map((c) => c.querySelector(".count-value")?.textContent)).toEqual(["2", "1", "1", "1", "3"]);
  expect(cards[0]).toHaveClass("count-lead"); // the count that needs action carries the screen's largest figure
  for (const c of cards) expect(c).toHaveAttribute("aria-pressed", "false");
  // Each card carries its state's mark, as the rows' chips do
  expect(cards.map((c) => c.className.match(/tone-\w+/)?.[0])).toEqual([
    "tone-centre",
    "tone-waiting",
    "tone-family",
    "tone-waiting",
    "tone-ok",
  ]);
  for (const c of cards) expect(c.querySelector(".count-label svg")).not.toBeNull();
  // The counts that are not a group of their own stay readable under the cards
  expect(numbers().getByText("Centre alerted").closest("li")).toHaveTextContent(/^Centre alerted 1$/);
  expect(numbers().getByText("Away").closest("li")).toHaveTextContent(/^Away 1$/);
  expect(numbers().getByText("Case closed").closest("li")).toHaveTextContent(/^Case closed 1$/);
});

test("each card lists its group, and choosing the chosen card again returns to everyone", async () => {
  board(() => MIXED);
  renderAt("/staff");
  expect(await listed()).toEqual(EVERYONE);
  expect(main().getByRole("heading", { level: 2, name: "Today's seniors" })).toBeInTheDocument();
  expect(listCount()).toHaveTextContent("8 seniors");
  const groups: [string, string[]][] = [
    ["Needs follow-up", ["Lim Boon Huat", "Rajan Pillai"]],
    ["Still to check in", ["Ng Poh Choo"]],
    ["Family asked", ["Tan Ah Mei"]],
    ["To call back", ["Wong Siew Lan"]],
    ["Checked in", ["Rajan Pillai", "Wong Siew Lan", "Goh Kim Seng"]],
  ];
  for (const [label, names] of groups) {
    await userEvent.click(card(label));
    expect(card(label)).toHaveAttribute("aria-pressed", "true");
    expect(numbers().getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true")).toHaveLength(1);
    expect(await listed()).toEqual(names);
    // The list's heading names the group, and the line under it how many of all are shown
    expect(main().getByRole("heading", { level: 2, name: label })).toBeInTheDocument();
    expect(listCount()).toHaveTextContent(`${names.length} of 8 shown`);
  }
  await userEvent.click(card("Checked in"));
  expect(card("Checked in")).toHaveAttribute("aria-pressed", "false");
  expect(await listed()).toEqual(EVERYONE);
  expect(main().getByRole("heading", { level: 2, name: "Today's seniors" })).toBeInTheDocument();
  expect(listCount()).toHaveTextContent("8 seniors");
});

test("a card is a toggle button the keyboard reaches; Show all returns to everyone", async () => {
  board(() => MIXED);
  renderAt("/staff");
  await boardRows();
  card("To call back").focus();
  await userEvent.keyboard("{Enter}");
  expect(card("To call back")).toHaveAttribute("aria-pressed", "true");
  expect(await listed()).toEqual(["Wong Siew Lan"]);
  await userEvent.keyboard(" ");
  expect(card("To call back")).toHaveAttribute("aria-pressed", "false");
  expect(await listed()).toEqual(EVERYONE);
  expect(main().queryByRole("button", { name: "Show all" })).toBeNull(); // only while a group is chosen
  await userEvent.click(card("Needs follow-up"));
  await userEvent.click(main().getByRole("button", { name: "Show all" }));
  expect(card("Needs follow-up")).toHaveAttribute("aria-pressed", "false");
  expect(await listed()).toEqual(EVERYONE);
});

test("a group with no one in it prints 0 and says so in a line with a picture", async () => {
  let rows: TodayRow[] = [LIM_CENTRE, GOH, CHEN_AWAY]; // no family is being asked
  board(() => rows);
  renderAt("/staff");
  await boardRows();
  expect(card("Family asked").querySelector(".count-value")).toHaveTextContent(/^0$/);
  await userEvent.click(card("Family asked"));
  expect(main().queryByRole("table", { name: TABLE })).not.toBeInTheDocument();
  const line = main().getByText("No family is being asked now");
  expect(line.closest(".empty-state")?.querySelector("[data-picture]")).toHaveAttribute("data-picture", "telephone");
  expect(listCount()).toHaveTextContent("0 of 3 shown");
  // Each group says it in its own words; the empty follow-up group says the page's own answer
  const lines: [string, string, string][] = [
    ["Needs follow-up", "No one needs follow-up now", "door"],
    ["Still to check in", "No one is still to check in", "door"],
    ["To call back", "No one to call back now", "telephone"],
  ];
  rows = [CHEN_AWAY]; // a quiet board: only Chen, who is away
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  await waitFor(() => expect(card("Needs follow-up").querySelector(".count-value")).toHaveTextContent(/^0$/));
  for (const [label, words, picture] of lines) {
    await userEvent.click(card(label));
    expect(main().getByText(words).closest(".empty-state")?.querySelector("[data-picture]")).toHaveAttribute(
      "data-picture",
      picture,
    );
  }
  await userEvent.click(card("Checked in"));
  expect(main().getByText("No one has checked in yet")).toBeInTheDocument();
});

test("a refresh keeps the chosen group, and the group follows the new rows", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let rows: TodayRow[] = [LIM_CENTRE, NG_WAITING, TAN_WAITING, GOH];
  board(() => rows);
  renderAt("/staff");
  await boardRows();
  await userEvent.click(card("Still to check in"));
  expect(await listed()).toEqual(["Ng Poh Choo", "Tan Ah Mei"]);
  // Ng checks in on her phone: at the next refresh she leaves the group, and the group stays chosen
  rows = [LIM_CENTRE, { ...NG_WAITING, state: "CHECKED_IN", checked_in_at: sgt("09:10") }, TAN_WAITING, GOH];
  await act(async () => {
    vi.advanceTimersByTime(15_000);
  });
  await waitFor(async () => expect(await listed()).toEqual(["Tan Ah Mei"]));
  expect(card("Still to check in")).toHaveAttribute("aria-pressed", "true");
  expect(card("Still to check in").querySelector(".count-value")).toHaveTextContent(/^1$/);
  expect(listCount()).toHaveTextContent("1 of 4 shown");
  vi.useRealTimers();
});

test("a group that leaves out the senior whose call-back form is open closes the form; one that keeps them keeps it", async () => {
  board(() => MIXED);
  renderAt("/staff");
  await userEvent.click(within(await rowOf("Wong Siew Lan")).getByRole("button", { name: "Mark called: Wong Siew Lan" }));
  await userEvent.type(main().getByRole("textbox", { name: "What they said (optional)" }), "Resting at home");
  // Wong checked in: still listed, the form and what was typed stay
  await userEvent.click(card("Checked in"));
  expect(main().getByRole("textbox", { name: "What they said (optional)" })).toHaveValue("Resting at home");
  // Wong is not still to check in: the form closes with the row, and does not come back with everyone
  await userEvent.click(card("Still to check in"));
  expect(main().queryByRole("form")).not.toBeInTheDocument();
  await userEvent.click(card("Still to check in"));
  expect(main().queryByRole("form")).not.toBeInTheDocument();
  expect(within(await rowOf("Wong Siew Lan")).getByRole("button", { name: "Mark called: Wong Siew Lan" })).not.toHaveFocus();
});

test("a group that leaves out the senior whose call-back form is open keeps what was typed for Mark called; Cancel drops it", async () => {
  board(() => MIXED);
  renderAt("/staff");
  const note = () => main().getByRole("textbox", { name: "What they said (optional)" });
  const markCalled = async () =>
    userEvent.click(within(await rowOf("Wong Siew Lan")).getByRole("button", { name: "Mark called: Wong Siew Lan" }));
  await markCalled();
  await userEvent.type(note(), "Resting at home");
  // Wong is not still to check in: the form closes with the row, and what was typed is kept
  await userEvent.click(card("Still to check in"));
  expect(main().queryByRole("form")).not.toBeInTheDocument();
  await userEvent.click(main().getByRole("button", { name: "Show all" }));
  await markCalled();
  expect(note()).toHaveValue("Resting at home");
  // Cancel means "not now, and not this": the next form starts empty
  await userEvent.click(main().getByRole("button", { name: "Cancel" }));
  await markCalled();
  expect(note()).toHaveValue("");
});

test("with no seniors enrolled the board says so beside a picture and offers to enrol one", async () => {
  board(() => []);
  renderAt("/staff");
  const line = await main().findByText("No seniors are enrolled at this centre yet");
  const panel = line.closest(".empty-state") as HTMLElement;
  expect(panel.querySelector("[data-picture]")).toHaveAttribute("data-picture", "door");
  expect(within(panel).getByRole("link", { name: "Enrol a senior" })).toHaveAttribute("href", "/staff/seniors/new");
});

test("the board has one h1, and its list is a section under an h2 that names it", async () => {
  board(() => MIXED);
  renderAt("/staff");
  await boardRows();
  expect(main().getAllByRole("heading", { level: 1 })).toHaveLength(1);
  const list = main().getByRole("region", { name: "Today's seniors" });
  expect(within(list).getByRole("heading", { level: 2, name: "Today's seniors" })).toBeInTheDocument();
  expect(within(list).getByRole("table", { name: TABLE })).toBeInTheDocument();
});

test("the follow-up panel marks its case as scrolling on under the actions on the scroller itself", async () => {
  board(() => ELEVEN);
  renderAt("/staff");
  const panel = await openPanel();
  await panel.findByText("Lim Mei Ling asked by SMS");
  // jsdom lays nothing out, so nothing is cut off here: the mark is there, and says so
  expect(document.querySelector(".case-body")).toHaveAttribute("data-more", "false");
});

// --- Chinese -------------------------------------------------------------------------------------------------------

const ZH = { lang: "zh" } as const;
/** The helpers above find the board and the panel by their English names: point them at the Chinese ones. */
function inChinese() {
  TABLE = "今天的长者";
  PANEL = "跟进：";
  FOLLOW_UP = "跟进";
}
/** People, an address and what people typed are data: never translated. */
const DATA_WORDS = [
  "Nur Aisyah",
  "Lim Boon Huat",
  "Rajan Pillai",
  "Tan Ah Mei",
  "Wong Siew Lan",
  "Goh Kim Seng",
  "Chen Mei Hua",
  "Hal Closed",
  "Ng Soo Lian",
  "Ng Poh Choo",
  "Koh Lay Hoon",
  "Yeo Bee Lian",
  "Ho Kwee Eng",
  "Ahmad Ismail",
  "Siti Rahman",
  "Ong Wei Jie",
  "Lim Mei Ling",
  "Lim Mei Fong",
  "Blk 79 Redhill Lane, #08-03",
  "Ring the bell and wait; he walks slowly",
  "Has a cold, resting at home",
  "No answer at the door. Neighbour says she has not been out since Sunday",
  "Nobody came to the door",
  "Phone battery was flat",
  "No answer at the door",
  "Mystery box", // a category the dictionary does not know shows the server's own name
];

test("the board in Chinese has no English left", async () => {
  inChinese();
  const goods = (task_status: string) => ({ category: "adult_diapers", category_name: "Adult diapers (pack)", qty: 2, status: "allocated", task_status });
  const meal = (m: "lunch" | "dinner", status: "placed" | "delivered" | "failed") => ({
    meal: m,
    dish_name: "Fish porridge",
    stall_name: "Ah Lim Stall",
    window_start: sgt("12:00"),
    window_end: sgt("13:00"),
    status,
  });
  const YESTERDAY = { id: 84, words: "Nobody came to the door", volunteer_name: "Ahmad Ismail", at: sgt("18:30", 0) };
  const rows: TodayRow[] = [
    // centre alerted with a mood call-back: two actions on one row
    { ...LIM_CENTRE, follow_up: { ...OPEN_CALL, id: 80 } },
    // centre alerted, no case yet: Check in; family asked with and without a time; a case from earlier days
    row("Koh Lay Hoon", 365, { state: "CENTRE_ALERTED", checked_in_at: null }),
    row("Tan Ah Mei", 371, { state: "FAMILY_ALERTED", checked_in_at: null, escalation_id: 98, family_asked_at: sgt("10:01") }),
    row("Yeo Bee Lian", 366, { state: "FAMILY_ALERTED", checked_in_at: null, escalation_id: 99 }),
    row("Ng Soo Lian", 364, { unclosed_earlier: 2, escalation_id: 95 }),
    RAJAN,
    // a concern with a case open, then a concern with none, with an earlier day's words
    { ...row("Siti Rahman", 367, { state: "CENTRE_ALERTED", checked_in_at: null, escalation_id: 100 }), follow_up: { ...CONCERN, id: 90 }, concerns: [{ ...CONCERN_WORDS, id: 90 }] },
    { ...WONG_UNWELL, follow_up: { ...CONCERN, id: 84, created_at: sgt("18:30", 0) }, concerns: [YESTERDAY, { ...CONCERN_WORDS, id: 85 }] },
    row("Ho Kwee Eng", 368, { follow_up: { ...OPEN_CALL, id: 86, done_at: sgt("09:40"), note: "Has a cold, resting at home" } }),
    row("Ong Wei Jie", 369, { follow_up: { ...OPEN_CALL, id: 87, done_at: sgt("09:41") } }),
    TAN_WAITING,
    row("Chen Mei Hua", 358, { state: "NOT_YET", checked_in_at: null }),
    {
      ...GOH,
      meals: [meal("lunch", "placed"), meal("dinner", "delivered"), meal("dinner", "failed")],
      goods: [goods("open"), goods("assigned"), goods("done"), goods("failed")],
      overdue_deliveries: 2,
    },
    row("Lim Mei Ling", 370, { state: "AWAY", checked_in_at: null }),
    HAL_CLOSED,
  ];
  board(() => rows);
  const { container, unmount } = renderAt("/staff", ZH);
  const table = await main().findByRole("table", { name: "今天的长者" });
  expect(table).toBeInTheDocument();
  expectNoEnglish(container, DATA_WORDS);
  // the strip's counts and the headline are in Chinese, with their numbers
  expect(main().getByRole("list", { name: "今日概况" })).toHaveTextContent("需要跟进");
  expect(main().getByRole("heading", { level: 1 })).toHaveTextContent("需要跟进");
  // a row with two actions
  expect(within(await rowOf("Lim Boon Huat")).getAllByRole("button").map((b) => b.textContent)).toEqual(["跟进", "标记已回电"]);
  await userEvent.click(within(await rowOf("Wong Siew Lan")).getByRole("button", { name: "标记已回电：Wong Siew Lan" }));
  expectNoEnglish(container, DATA_WORDS); // the call-back form open under the row
  unmount();

  // the quiet day, the empty board and the board that cannot load
  board(() => [GOH, CHEN_AWAY, HAL_CLOSED].map((r) => ({ ...r, meals: [], goods: [], overdue_deliveries: 0 })));
  const quiet = renderAt("/staff", ZH);
  await main().findByRole("table", { name: "今天的长者" });
  expect(main().getByRole("heading", { level: 1 })).toHaveTextContent("所有长者都已报平安或已有安排");
  expectNoEnglish(quiet.container, DATA_WORDS);
  quiet.unmount();
  board(() => []);
  const empty = renderAt("/staff", ZH);
  expect(await main().findByText("这个中心还没有登记长者")).toBeInTheDocument();
  expectNoEnglish(empty.container, DATA_WORDS);
  empty.unmount();
  board(() => ELEVEN, { "GET /api/today": reply(500, { error: "boom", message: "服务器出错了" }) });
  const failed = renderAt("/staff", ZH);
  expect(await main().findByRole("alert")).toHaveTextContent("没能加载今天的看板");
  expectNoEnglish(failed.container, DATA_WORDS);
});

test("the board's headline counts in Chinese", async () => {
  inChinese();
  const rows = [LIM_CENTRE, { ...RAJAN, name: "Rajan Pillai" }, TAN_WAITING, { ...LIM_FAMILY, senior_id: 400, name: "Wong Siew Lan" }];
  board(() => rows);
  renderAt("/staff", ZH);
  const heading = await main().findByRole("heading", { level: 1 });
  expect(heading).toHaveTextContent("2 位长者需要跟进");
  expect(heading.closest("header")).toHaveTextContent("1 位还没报平安");
});

test("the count cards, a chosen group and an empty one in Chinese have no English left", async () => {
  inChinese();
  board(() => MIXED);
  const { container, unmount } = renderAt("/staff", ZH);
  await boardRows();
  const cards = within(main().getByRole("list", { name: "今日概况" })).getAllByRole("button");
  expect(cards.map((c) => c.querySelector(".count-label")?.textContent)).toEqual(["需要跟进", "尚未报平安", "已询问家属", "待回电", "已报平安"]);
  expect(main().getByRole("heading", { level: 2, name: "今天的长者" })).toBeInTheDocument();
  expect(main().getByText("共 8 位长者")).toBeInTheDocument();
  expectNoEnglish(container, DATA_WORDS);
  await userEvent.click(cards[1]); // still to check in
  expect(main().getByRole("heading", { level: 2, name: "尚未报平安" })).toBeInTheDocument();
  expect(main().getByText("共 8 位，显示 1 位")).toBeInTheDocument();
  expectNoEnglish(container, DATA_WORDS); // a chosen group, with Show all
  unmount();

  board(() => [CHEN_AWAY]);
  const quiet = renderAt("/staff", ZH);
  await boardRows();
  for (const [n, words] of [
    [0, "现在没有长者需要跟进"],
    [1, "没有尚未报平安的长者"],
    [2, "现在没有正在询问的家属"],
    [3, "现在没有待回电的长者"],
    [4, "还没有长者报平安"],
  ] as const) {
    await userEvent.click(within(main().getByRole("list", { name: "今日概况" })).getAllByRole("button")[n]);
    expect(main().getByText(words)).toBeInTheDocument();
    expectNoEnglish(quiet.container, DATA_WORDS);
  }
});

test("the follow-up panel in Chinese has no English left", async () => {
  inChinese();
  const visit = (over: Partial<EscalationDetailOut["visits"][0]>) => ({ ...VISITING.visits[0], ...over });
  const everything: EscalationDetailOut = {
    ...CASE,
    family_reply: "not_reached",
    family_reply_at: sgt("10:20"),
    visits: [
      visit({ id: 1 }),
      visit({ id: 2, status: "done", completed_at: sgt("11:40"), seen_well: true, note: "Phone battery was flat" }),
      visit({ id: 3, status: "done", completed_at: sgt("11:45"), seen_well: false, note: "No answer at the door" }),
      visit({ id: 4, status: "failed", completed_at: sgt("11:50"), note: "No answer at the door" }),
      visit({ id: 5, status: "cancelled" }),
    ],
    closed_at: sgt("12:00"),
    outcome: "volunteer_seen_well",
    note: "Phone battery was flat",
  };
  const withContacts = { ...LIM, contacts: [...LIM.contacts, { family_id: 21, family_name: "Lim Mei Fong", priority: 2 }] };
  board(() => ELEVEN, { "GET /api/escalations/97": CASE, "GET /api/seniors/355": withContacts });
  const { container, unmount } = renderAt("/staff", ZH);
  let panel = await openPanel();
  await panel.findByText("Lim Mei Ling", { selector: ".case-contacts span" });
  expectNoEnglish(container, DATA_WORDS); // family asked, then centre alerted: Who, contacts, care note, steps, actions
  await userEvent.click(panel.getByRole("button", { name: "发送" })); // no volunteer chosen
  expect(await panel.findByRole("alert")).toBeInTheDocument();
  expectNoEnglish(container, DATA_WORDS);
  await userEvent.click(panel.getByRole("button", { name: "选择结果并结案" }));
  await userEvent.click(panel.getByRole("button", { name: "结案" }));
  expect(await panel.findByRole("alert")).toBeInTheDocument();
  expectNoEnglish(container, DATA_WORDS); // the outcome form with its error
  await userEvent.click(panel.getByRole("button", { name: "取消" }));
  unmount();

  // Every step of a case, closed: the status line, each visit, the outcome and the Done button
  board(() => ELEVEN, { "GET /api/escalations/97": everything, "GET /api/seniors/355": { ...LIM, contacts: [], care_note: null } });
  const closed = renderAt("/staff", ZH);
  panel = await openPanel();
  expect(await panel.findByText(/个案已结案/)).toBeInTheDocument();
  expectNoEnglish(closed.container, DATA_WORDS);
  closed.unmount();

  // The case of an earlier day, a family that reached them, an unwell volunteer visit, and a load that fails
  const earlier = { ...CASE, id: 96, senior_id: 357, senior_name: "Rajan Pillai", day: "2026-11-30", family_reply: "reached_ok" as const, family_reply_at: sgt("10:20", 0) };
  board(() => [LIM_CENTRE, RAJAN], { "GET /api/escalations/96": earlier, "GET /api/seniors/357": { ...LIM, id: 357, name: "Rajan Pillai" } });
  const day = renderAt("/staff", ZH);
  await userEvent.click(within(await rowOf("Rajan Pillai")).getByRole("button", { name: "跟进" }));
  expect(await screen.findByText(/的个案/)).toBeInTheDocument();
  expectNoEnglish(day.container, DATA_WORDS);
  day.unmount();
  board(() => ELEVEN, { "GET /api/escalations/97": reply(500, { error: "boom", message: "服务器出错了" }) });
  const failed = renderAt("/staff", ZH);
  await userEvent.click(within(await rowOf("Lim Boon Huat")).getByRole("button", { name: "跟进" }));
  expect(await screen.findByText(/没能加载这个个案/)).toBeInTheDocument();
  expectNoEnglish(failed.container, DATA_WORDS);
});

test("the call-back form in Chinese has no English left", async () => {
  inChinese();
  board(() => [WONG_UNWELL], { "POST /api/follow-ups/77/done": reply(500, { error: "boom", message: "服务器出错了" }) });
  const { container } = renderAt("/staff", ZH);
  await userEvent.click(within(await rowOf("Wong Siew Lan")).getByRole("button", { name: "标记已回电：Wong Siew Lan" }));
  const form = within(main().getByRole("form", { name: "回电：Wong Siew Lan" }));
  expectNoEnglish(container, DATA_WORDS);
  await userEvent.type(form.getByRole("textbox", { name: "长者说了什么（可选）" }), "Has a cold, resting at home");
  await userEvent.click(form.getByRole("button", { name: "保存回电" }));
  expect(await form.findByRole("alert")).toHaveTextContent("没能保存这次回电");
  expectNoEnglish(container, DATA_WORDS);
});

test("a late-opened case for a senior with a contact does not say there is no family contact", async () => {
  // The tick opened the case a day late: the centre was alerted directly and the family was never asked
  const late = { ...CASE, family_notified_at: null };
  board(() => ELEVEN, { "GET /api/escalations/97": late });
  const { unmount } = renderAt("/staff");
  let panel = await openPanel();
  await panel.findByText(/Centre alerted/, { selector: ".case-step-text" });
  expect(within(panel.getByRole("list", { name: "What has happened" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
    "10:00No check-in",
    "11:01Centre alerted",
  ]);
  unmount();
  // A senior who really has no family contact still reads it
  board(() => ELEVEN, {
    "GET /api/escalations/97": { ...late, family_contact_name: null },
    "GET /api/seniors/355": { ...LIM, contacts: [] },
  });
  renderAt("/staff");
  panel = await openPanel();
  expect(await panel.findByText("No family contact. Centre alerted", { selector: ".case-step-text" })).toBeInTheDocument();
});

test("saving one of two call-backs moves focus to the other's button", async () => {
  const SECOND = { id: 83, words: "Still no answer", volunteer_name: "Siti Rahman", at: sgt("12:50") };
  let rows: TodayRow[] = [{ ...WONG_UNWELL, follow_up: CONCERN, concerns: [CONCERN_WORDS, SECOND] }];
  board(() => rows, {
    "POST /api/follow-ups/78/done": () => {
      rows = [{ ...WONG_UNWELL, follow_up: { ...CONCERN, id: 83, detail: "Still no answer" }, concerns: [SECOND] }];
      return { ...CONCERN, done_at: sgt("13:00") };
    },
  });
  renderAt("/staff");
  await userEvent.click(within(await rowOf("Wong Siew Lan")).getByRole("button", { name: "Mark called: Wong Siew Lan" }));
  await userEvent.click(main().getByRole("button", { name: "Save call" }));
  await waitFor(async () =>
    expect(within(await rowOf("Wong Siew Lan")).getByRole("button", { name: "Mark called: Wong Siew Lan" })).toHaveFocus(),
  );
});

test("a goods line in Chinese names the category from its code, with nothing after the full-width comma", async () => {
  inChinese();
  const goods = (category: string, category_name: string, task_status: string) => ({ category, category_name, qty: 2, status: "allocated", task_status });
  board(() => [{ ...GOH, meals: [], overdue_deliveries: 0, goods: [goods("adult_diapers", "Adult diapers (pack)", "open"), goods("mystery", "Mystery box", "assigned")] }]);
  renderAt("/staff", ZH);
  const lines = within(await rowOf("Goh Kim Seng")).getAllByText((_, el) => el?.classList.contains("delivery") ?? false);
  expect(lines.map((l) => l.textContent)).toEqual(["成人纸尿片（包） × 2，待安排", "Mystery box × 2，在途中"]);
});

test("a meal line in Chinese keeps one space between the meal and its time, and none before a word", async () => {
  inChinese();
  const meal = (m: "lunch" | "dinner", status: "placed" | "delivered" | "failed") => ({
    meal: m,
    dish_name: "Fish porridge",
    stall_name: "Ah Lim Stall",
    window_start: sgt("12:00"),
    window_end: sgt("13:00"),
    status,
  });
  board(() => [{ ...GOH, goods: [], overdue_deliveries: 0, meals: [meal("lunch", "placed"), meal("dinner", "delivered"), meal("dinner", "failed")] }]);
  renderAt("/staff", ZH);
  const lines = within(await rowOf("Goh Kim Seng")).getAllByText((_, el) => el?.classList.contains("delivery") ?? false);
  expect(lines.map((l) => l.textContent)).toEqual(["午餐 12:00 至 13:00", "晚餐已送达", "晚餐未送达"]);
});

test("the board's Chinese heading may break only between words, never inside 报平安, and its name reads whole", async () => {
  inChinese();
  board(() => [GOH, CHEN_AWAY, HAL_CLOSED]); // a quiet day: "所有长者都已报平安或已有安排"
  renderAt("/staff", ZH);
  // Each word is kept on one line in its own span, with no <wbr>: in Chrome a <wbr> puts spaces into the heading's
  // name ("现在 有 1 位"), spans do not. (The tests' DOM spaces any two elements in a name, so the text is read here.)
  await boardRows();
  const h1 = main().getByRole("heading", { level: 1 });
  expect(h1.textContent).toBe("所有长者都已报平安或已有安排");
  expect(h1.querySelector("wbr")).toBeNull();
  const words = Array.from(h1.querySelectorAll(":scope > .nobreak")).map((w) => w.textContent);
  expect(words.join("")).toBe("所有长者都已报平安或已有安排");
  expect(words.length).toBeGreaterThan(2);
  expect(words.some((w) => w?.includes("报平安"))).toBe(true);
});

test("with no seniors enrolled the page's heading says so, in either language", async () => {
  board(() => []);
  const en = renderAt("/staff");
  expect(await main().findByRole("heading", { level: 1, name: "No seniors enrolled yet" })).toBeInTheDocument();
  expect(main().getByText("No seniors are enrolled at this centre yet")).toBeInTheDocument();
  en.unmount();
  board(() => []);
  const zh = renderAt("/staff", ZH);
  expect(await main().findByText("这个中心还没有登记长者")).toBeInTheDocument();
  expect(main().getByRole("heading", { level: 1 }).textContent).toBe("还没有登记长者");
  expectNoEnglish(zh.container, DATA_WORDS);
});

test("a call-back saved when nothing focusable is left does not take focus on a later refresh", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  // The row's other call-back is a concern waiting on an open case: no button for it after the save
  const waiting = { ...LIM_FAMILY, follow_up: OPEN_CALL, concerns: [] as TodayRow["concerns"] };
  let rows: TodayRow[] = [waiting];
  board(() => rows, {
    "POST /api/follow-ups/77/done": () => {
      rows = [{ ...waiting, follow_up: { ...CONCERN, id: 79 }, concerns: [{ ...CONCERN_WORDS, id: 79 }] }];
      return { ...OPEN_CALL, done_at: sgt("12:30") };
    },
  });
  renderAt("/staff");
  await userEvent.click(within(await rowOf("Lim Boon Huat")).getByRole("button", { name: "Mark called: Lim Boon Huat" }));
  await userEvent.click(main().getByRole("button", { name: "Save call" }));
  await waitFor(() => expect(concernLine()).toBeInTheDocument());
  expect(within(await rowOf("Lim Boon Huat")).queryByRole("button", { name: /Mark called/ })).toBeNull();
  // The case closes at a later refresh and the concern becomes callable: focus is not taken
  rows = [{ ...rows[0], state: "CLOSED", escalation_stage: null }];
  await act(async () => {
    vi.advanceTimersByTime(15_000);
  });
  const button = await within(await rowOf("Lim Boon Huat")).findByRole("button", { name: "Mark called: Lim Boon Huat" });
  expect(button).not.toHaveFocus();
  vi.useRealTimers();
});

test("the history's lead follows the case's own contact while the senior's detail is absent", async () => {
  const late = { ...CASE, family_notified_at: null };
  const steps = () => within(screen.getByRole("list", { name: "What has happened" })).getAllByRole("listitem").map((li) => li.textContent);
  // the detail request fails: a named contact means no lead, none means the lead
  board(() => ELEVEN, { "GET /api/escalations/97": late, "GET /api/seniors/355": reply(500, { error: "boom", message: "Server error" }) });
  const first = renderAt("/staff");
  await openPanel();
  await waitFor(() => expect(steps()).toEqual(["10:01No check-in", "11:01Centre alerted"]));
  first.unmount();
  // the detail has not arrived (yet): the same
  board(() => ELEVEN, { "GET /api/escalations/97": late, "GET /api/seniors/355": () => new Promise(() => {}) });
  renderAt("/staff");
  await openPanel();
  await waitFor(() => expect(steps()).toEqual(["10:01No check-in", "11:01Centre alerted"]));
});

test("a case with no contact says so while the senior's detail has not arrived, and when it fails", async () => {
  const none = { ...CASE, family_notified_at: null, family_contact_name: null };
  for (const detail of [() => new Promise(() => {}), reply(500, { error: "boom", message: "Server error" })]) {
    board(() => ELEVEN, { "GET /api/escalations/97": none, "GET /api/seniors/355": detail });
    const { unmount } = renderAt("/staff");
    const panel = await openPanel();
    expect(await panel.findByText("No family contact. Centre alerted", { selector: ".case-step-text" })).toBeInTheDocument();
    unmount();
  }
});
