import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AbsenceOut, CheckinDayOut, SeniorDetailOut, StaffUserOut, TodayRow, UserOut } from "../../api/types";
import { DEMO_CLOCK_EVENT } from "../../components/DemoClock";
import { renderAt, signedInAs } from "../../test/app";
import { reply, requestsTo } from "../../test/mockApi";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const STAFF: UserOut = { id: 1, name: "Priya Nair", role: "staff", centre_id: 1 };

function sgt(hhmm: string, day = 1): string {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(2026, 11, day, h - 8, m)).toISOString();
}

const LIM: SeniorDetailOut = {
  id: 739,
  name: "Lim Boon Huat",
  phone: "+6580000002",
  address: "Blk 118 Bukit Merah View, #08-34",
  x: 26420,
  y: 29780,
  checkin_start: "07:00:00",
  checkin_end: "10:00:00",
  diet_flags: ["soft"],
  weekly_meal_credit_cents: 3000,
  consent_at: "2026-10-28T01:00:00Z",
  staff_notes: "Daughter works shifts",
  care_note: "Hard of hearing, ring twice and wait",
  contacts: [{ family_id: 728, family_name: "Lim Mei Ling", priority: 1 }],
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

const FAMILY: StaffUserOut[] = [
  { id: 728, name: "Lim Mei Ling", email: "meiling@example.com", role: "family" }, // taste-skill-ignore: spec §11 uses example.com addresses
  { id: 729, name: "Tan Wei Ming", email: "weiming@example.com", role: "family" }, // taste-skill-ignore: spec §11 uses example.com addresses
];

function recordApi(routes: Record<string, unknown> = {}) {
  let today: TodayRow = todayRow();
  const api = signedInAs(STAFF, {
    "GET /api/seniors/739": LIM,
    "GET /api/today": () => ({ rows: [today] }),
    "GET /api/demo-clock": { now: sgt("09:15"), offset_minutes: 0, is_demo: false },
    "GET /api/users?role=family": FAMILY,
    "GET /api/seniors/739/absences": [],
    "GET /api/seniors/739/checkins": [],
    ...routes,
  });
  return { api, setToday: (row: TodayRow) => (today = row) };
}

function main() {
  return within(screen.getByRole("main"));
}

function section(name: string) {
  return within(main().getByRole("region", { name }));
}

async function open() {
  renderAt("/staff/seniors/739");
  expect(await main().findByRole("heading", { level: 1, name: "Lim Boon Huat" })).toBeInTheDocument();
}

test("the header: the name, today's check-in as a badge, and the note that opening is logged", async () => {
  const { api } = recordApi();
  await open();
  expect(await main().findByText("Not yet")).toBeInTheDocument();
  expect(main().getByText("Opening this record is noted in the activity log")).toBeInTheDocument();
  expect(requestsTo(api, "GET /api/seniors/739")).toHaveLength(1);
});

test("the sections: contact, check-in and diet, the two notes labelled by who sees them, and the contacts", async () => {
  recordApi();
  await open();
  const contact = section("Contact and address");
  expect(contact.getByText("+65 8000 0002")).toBeInTheDocument();
  expect(contact.getByText("Blk 118 Bukit Merah View, #08-34")).toBeInTheDocument();
  expect(contact.getByText("26420, 29780")).toBeInTheDocument();
  const care = section("Check-in time and diet notes");
  expect(care.getByText("07:00 to 10:00")).toBeInTheDocument();
  expect(care.getByText("Soft food")).toBeInTheDocument();
  const notes = section("Notes");
  expect(notes.getByText("Volunteers see this")).toBeInTheDocument();
  expect(notes.getByText("Hard of hearing, ring twice and wait")).toBeInTheDocument();
  expect(notes.getByText("Only staff see this")).toBeInTheDocument();
  expect(notes.getByText("Daughter works shifts")).toBeInTheDocument();
  const family = section("Family contacts");
  expect(within(family.getByRole("list")).getAllByRole("listitem")[0]).toHaveTextContent("Lim Mei Ling");
  expect(within(family.getByRole("list")).getAllByRole("listitem")[0]).toHaveTextContent("First contact");
});

test("records a check-in on the senior's behalf, with an optional mood, and the record is not loaded again", async () => {
  const { api, setToday } = recordApi({
    "POST /api/seniors/739/checkins": () => {
      setToday(todayRow({ state: "CHECKED_IN", checked_in_at: sgt("09:16") }));
      return { id: 1, senior_id: 739, day: "2026-12-01", at: sgt("09:16"), source: "staff", mood: "okay" };
    },
  });
  await open();
  const today = section("Today");
  await userEvent.click(await today.findByLabelText("Okay"));
  await userEvent.click(today.getByRole("button", { name: "Record check-in" }));
  expect(await today.findByText("Checked in 09:16")).toBeInTheDocument();
  expect(requestsTo(api, "POST /api/seniors/739/checkins")).toEqual([{ mood: "okay" }]);
  expect(today.queryByRole("button", { name: "Record check-in" })).not.toBeInTheDocument();

  window.dispatchEvent(new Event(DEMO_CLOCK_EVENT)); // the clock moved: today's state refreshes, the record does not
  await waitFor(() => expect(requestsTo(api, "GET /api/today").length).toBeGreaterThanOrEqual(3));
  expect(requestsTo(api, "GET /api/seniors/739")).toHaveLength(1);
});

test("a check-in without a mood sends none", async () => {
  const { api } = recordApi({
    "POST /api/seniors/739/checkins": { id: 1, senior_id: 739, day: "2026-12-01", at: sgt("09:16"), source: "staff", mood: null },
  });
  await open();
  await userEvent.click(await section("Today").findByRole("button", { name: "Record check-in" }));
  await waitFor(() => expect(requestsTo(api, "POST /api/seniors/739/checkins")).toEqual([{}]));
});

test("edit, save and cancel one section; saving updates it in place and only one section edits at a time", async () => {
  const { api } = recordApi({
    "PATCH /api/seniors/739": (body: { address: string }) => ({ ...LIM, ...body }),
  });
  await open();
  const contact = section("Contact and address");
  await userEvent.click(contact.getByRole("button", { name: "Edit" }));
  const address = contact.getByLabelText("Address");
  expect(address).toHaveValue("Blk 118 Bukit Merah View, #08-34");

  // Cancel puts the view back unchanged and sends nothing.
  await userEvent.clear(address);
  await userEvent.type(address, "Somewhere else");
  await userEvent.click(contact.getByRole("button", { name: "Cancel" }));
  expect(contact.getByText("Blk 118 Bukit Merah View, #08-34")).toBeInTheDocument();
  expect(requestsTo(api, "PATCH /api/seniors/739")).toHaveLength(0);

  // Opening another section closes this one.
  await userEvent.click(contact.getByRole("button", { name: "Edit" }));
  await userEvent.click(section("Check-in time and diet notes").getByRole("button", { name: "Edit" }));
  expect(contact.queryByLabelText("Address")).not.toBeInTheDocument();
  expect(section("Check-in time and diet notes").getByLabelText("Starts")).toBeInTheDocument();
  await userEvent.click(section("Check-in time and diet notes").getByRole("button", { name: "Cancel" }));

  await userEvent.click(contact.getByRole("button", { name: "Edit" }));
  await userEvent.clear(contact.getByLabelText("Address"));
  await userEvent.type(contact.getByLabelText("Address"), "Blk 85 Redhill Lane, #05-12");
  await userEvent.click(contact.getByRole("button", { name: "Save" }));
  expect(await contact.findByText("Blk 85 Redhill Lane, #05-12")).toBeInTheDocument();
  expect(requestsTo(api, "PATCH /api/seniors/739")).toEqual([
    { address: "Blk 85 Redhill Lane, #05-12", x: 26420, y: 29780 },
  ]);
  expect(requestsTo(api, "GET /api/seniors/739")).toHaveLength(1);
});

test("a server error in an edit shows beside its field", async () => {
  recordApi({
    "PATCH /api/seniors/739": reply(422, { error: "invalid_window", message: "The check-in window must end after it starts" }),
  });
  await open();
  const care = section("Check-in time and diet notes");
  await userEvent.click(care.getByRole("button", { name: "Edit" }));
  await userEvent.click(care.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(care.getByLabelText("Ends")).toHaveAccessibleDescription("Make the end later than the start"));
});

test("adds an existing family member as the second contact", async () => {
  const { api } = recordApi({
    "POST /api/seniors/739/contacts": { family_id: 729, family_name: "Tan Wei Ming", priority: 2 },
  });
  await open();
  const family = section("Family contacts");
  await userEvent.click(family.getByRole("button", { name: "Add a family contact" }));
  const choose = await family.findByLabelText("Family member");
  expect(within(choose).queryByRole("option", { name: "Lim Mei Ling" })).not.toBeInTheDocument(); // already a contact
  await userEvent.selectOptions(choose, "Tan Wei Ming");
  expect(family.getByText("They will be the second contact")).toBeInTheDocument();
  await userEvent.click(family.getByRole("button", { name: "Add contact" }));
  await waitFor(() => expect(within(family.getByRole("list")).getAllByRole("listitem")).toHaveLength(2));
  expect(within(family.getByRole("list")).getAllByRole("listitem")[1]).toHaveTextContent("Tan Wei Ming");
  expect(requestsTo(api, "POST /api/seniors/739/contacts")).toEqual([{ family_id: 729, priority: 2 }]);
});

test("a contact conflict says so in plain words", async () => {
  recordApi({
    "POST /api/seniors/739/contacts": reply(409, { error: "contact_conflict", message: "This priority is taken" }),
  });
  await open();
  const family = section("Family contacts");
  await userEvent.click(family.getByRole("button", { name: "Add a family contact" }));
  await userEvent.selectOptions(await family.findByLabelText("Family member"), "Tan Wei Ming");
  await userEvent.click(family.getByRole("button", { name: "Add contact" }));
  expect(await family.findByText("This person is already a contact, or that place is taken")).toBeInTheDocument();
});

test("adds a new family member: creates the account, then links it", async () => {
  const { api } = recordApi({
    "POST /api/users": { id: 900, name: "Lim Wei Jie", role: "family", centre_id: 1 },
    "POST /api/seniors/739/contacts": { family_id: 900, family_name: "Lim Wei Jie", priority: 2 },
  });
  await open();
  const family = section("Family contacts");
  await userEvent.click(family.getByRole("button", { name: "Add a family contact" }));
  await userEvent.click(family.getByRole("radio", { name: "New family member" }));
  await userEvent.type(family.getByLabelText("Name"), "Lim Wei Jie");
  await userEvent.type(family.getByLabelText("Email"), "weijie.lim@example.com"); // taste-skill-ignore: spec §11 uses example.com addresses
  await userEvent.type(family.getByLabelText("Password to give them"), "family-pass-1");
  await userEvent.click(family.getByRole("button", { name: "Add contact" }));
  await waitFor(() => expect(within(family.getByRole("list")).getAllByRole("listitem")).toHaveLength(2));
  expect(requestsTo(api, "POST /api/users")).toEqual([
    { role: "family", name: "Lim Wei Jie", email: "weijie.lim@example.com", password: "family-pass-1" }, // taste-skill-ignore: spec §11 uses example.com addresses
  ]);
  expect(requestsTo(api, "POST /api/seniors/739/contacts")).toEqual([{ family_id: 900, priority: 2 }]);
});

test("a taken email shows beside the email", async () => {
  recordApi({ "POST /api/users": reply(409, { error: "email_taken", message: "An account with this email already exists" }) });
  await open();
  const family = section("Family contacts");
  await userEvent.click(family.getByRole("button", { name: "Add a family contact" }));
  await userEvent.click(family.getByRole("radio", { name: "New family member" }));
  await userEvent.type(family.getByLabelText("Name"), "Lim Wei Jie");
  await userEvent.type(family.getByLabelText("Email"), "meiling@example.com"); // taste-skill-ignore: spec §11 uses example.com addresses
  await userEvent.type(family.getByLabelText("Password to give them"), "family-pass-1");
  await userEvent.click(family.getByRole("button", { name: "Add contact" }));
  await waitFor(() =>
    expect(family.getByLabelText("Email")).toHaveAccessibleDescription("An account with this email already exists"),
  );
});

test("reset PIN confirms in words before it saves, then says to tell them", async () => {
  const { api } = recordApi({ "POST /api/seniors/739/reset-pin": reply(204) });
  await open();
  const pin = section("PIN");
  await userEvent.click(pin.getByRole("button", { name: "Reset PIN" }));
  await userEvent.type(pin.getByLabelText("New PIN"), "135790");
  await userEvent.click(pin.getByRole("button", { name: "Continue" }));
  expect(pin.getByText("This replaces the PIN they use now")).toBeInTheDocument();
  expect(requestsTo(api, "POST /api/seniors/739/reset-pin")).toHaveLength(0);
  await userEvent.click(pin.getByRole("button", { name: "Replace PIN" }));
  expect(await pin.findByText("PIN changed. Tell them the new one")).toBeInTheDocument();
  expect(requestsTo(api, "POST /api/seniors/739/reset-pin")).toEqual([{ pin: "135790" }]);

  // The PIN is not kept once it is saved: opening the form again starts empty.
  await userEvent.click(pin.getByRole("button", { name: "Reset PIN" }));
  expect(pin.getByLabelText("New PIN")).toHaveValue("");
});

test("a PIN that is not 6 digits is stopped before the confirmation", async () => {
  const { api } = recordApi();
  await open();
  const pin = section("PIN");
  await userEvent.click(pin.getByRole("button", { name: "Reset PIN" }));
  await userEvent.type(pin.getByLabelText("New PIN"), "1357");
  await userEvent.click(pin.getByRole("button", { name: "Continue" }));
  expect(pin.getByLabelText("New PIN")).toHaveAccessibleDescription(/Enter exactly 6 digits/);
  expect(pin.queryByText("This replaces the PIN they use now")).not.toBeInTheDocument();
  expect(requestsTo(api, "POST /api/seniors/739/reset-pin")).toHaveLength(0);
});

test("a record that is not there says so", async () => {
  recordApi({ "GET /api/seniors/739": reply(404, { error: "not_found", message: "Not found" }) });
  renderAt("/staff/seniors/739");
  expect(await main().findByRole("alert")).toHaveTextContent("We cannot load this record");
});

/** An away period's dates as shown, whole, though each date sits in its own span. */
const days = (text: string) => (_: string, el: Element | null) => el?.className === "away-days" && el.textContent === text;

// --- away dates ---------------------------------------------------------------------------------------------------

const AWAY_NOW: AbsenceOut = { id: 61, start_day: "2026-11-30", end_day: "2026-12-03", reason: "In hospital", in_progress: true };
const AWAY_LATER: AbsenceOut = { id: 62, start_day: "2026-12-10", end_day: "2026-12-12", reason: "Travelling", in_progress: false };

test("away dates: a card in the record, empty, with Add in its header", async () => {
  recordApi();
  await open();
  const away = section("Away dates");
  expect(await away.findByText("No away dates")).toBeInTheDocument();
  expect(away.getByRole("button", { name: "Add" })).toBeInTheDocument();
});

test("away dates: adding saves through the absences routes only, never asking for the record again", async () => {
  let rows: AbsenceOut[] = [AWAY_NOW];
  const { api } = recordApi({
    "GET /api/seniors/739/absences": () => rows,
    "POST /api/seniors/739/absences": (body: { start_day: string; end_day: string; reason: string | null }) => {
      const out = { id: 63, ...body, in_progress: false };
      rows = [AWAY_NOW, out];
      return reply(201, out);
    },
  });
  await open();
  const away = section("Away dates");
  await userEvent.click(await away.findByRole("button", { name: "Add" }));
  expect(away.getByLabelText("First day away")).toHaveValue("2026-12-01");
  expect(away.getByLabelText("Last day away")).toHaveValue("2026-12-01");
  fireEvent.change(away.getByLabelText("First day away"), { target: { value: "2026-12-10" } });
  expect(away.getByLabelText("Last day away")).toHaveValue("2026-12-10"); // it follows the first day
  fireEvent.change(away.getByLabelText("Last day away"), { target: { value: "2026-12-12" } });
  await userEvent.click(away.getByRole("button", { name: "Save away dates" }));

  expect(await away.findByText(days("10 Dec to 12 Dec"))).toBeInTheDocument();
  expect(away.getByText(days("30 Nov to 3 Dec"))).toBeInTheDocument();
  expect(requestsTo(api, "POST /api/seniors/739/absences")).toEqual([
    { start_day: "2026-12-10", end_day: "2026-12-12", reason: null },
  ]);
  expect(requestsTo(api, "GET /api/seniors/739")).toHaveLength(1);
});

test("away dates: one section in edit mode at a time", async () => {
  recordApi();
  await open();
  const away = section("Away dates");
  await userEvent.click(await away.findByRole("button", { name: "Add" }));
  expect(away.getByLabelText("First day away")).toBeInTheDocument();
  await userEvent.click(section("Contact and address").getByRole("button", { name: "Edit" }));
  expect(away.queryByLabelText("First day away")).not.toBeInTheDocument();
  await userEvent.click(away.getByRole("button", { name: "Add" }));
  expect(section("Contact and address").queryByLabelText("Address")).not.toBeInTheDocument();
  expect(main().getByRole("button", { name: "Record check-in" })).toHaveClass("btn-secondary"); // Save is the primary
});

test("away dates: removing one that has not started asks first, then it is gone", async () => {
  let rows = [AWAY_NOW, AWAY_LATER];
  const { api } = recordApi({
    "GET /api/seniors/739/absences": () => rows,
    "DELETE /api/seniors/739/absences/62": () => {
      rows = [AWAY_NOW];
      return reply(204);
    },
  });
  await open();
  const away = section("Away dates");
  await userEvent.click(await away.findByRole("button", { name: "Remove: 10 Dec to 12 Dec" }));
  expect(away.getByText("Check-ins will be asked for on these days")).toBeInTheDocument();
  await userEvent.click(away.getByRole("button", { name: "Yes, remove" }));
  await waitFor(() => expect(away.queryByText(days("10 Dec to 12 Dec"))).not.toBeInTheDocument());
  expect(requestsTo(api, "DELETE /api/seniors/739/absences/62")).toHaveLength(1);
  expect(requestsTo(api, "GET /api/seniors/739")).toHaveLength(1);
});

test("away dates: a period that overlaps a saved one is refused in words beside the dates", async () => {
  recordApi({
    "GET /api/seniors/739/absences": [AWAY_NOW],
    "POST /api/seniors/739/absences": reply(409, { error: "overlaps", message: "refused" }),
  });
  await open();
  const away = section("Away dates");
  await userEvent.click(await away.findByRole("button", { name: "Add" }));
  fireEvent.change(away.getByLabelText("Last day away"), { target: { value: "2026-12-02" } });
  await userEvent.click(away.getByRole("button", { name: "Save away dates" }));
  const last = away.getByLabelText("Last day away");
  await waitFor(() => expect(last).toHaveAccessibleDescription("These dates overlap an away period that is already saved"));
});

test("away dates: an away day from today waits until today's case is closed", async () => {
  recordApi({ "POST /api/seniors/739/absences": reply(409, { error: "case_open", message: "refused" }) });
  await open();
  const away = section("Away dates");
  await userEvent.click(await away.findByRole("button", { name: "Add" }));
  await userEvent.click(away.getByRole("button", { name: "Save away dates" }));
  const first = away.getByLabelText("First day away");
  await waitFor(() => expect(first).toHaveAccessibleDescription("Close today's case first"));
});

// --- the check-in history (spec §6 page 7: 签到记录; mood is for staff) ----------------------------------------------

/** Newest first, as the server sends it. `sgt("08:12", 0)` is 08:12 on 30 Nov; `-1` is 29 Nov, and so on. */
const HISTORY: CheckinDayOut[] = [
  { day: "2026-12-01", state: "WAITING", at: null, source: null, mood: null },
  { day: "2026-11-30", state: "CHECKED_IN", at: sgt("08:12", 0), source: "self", mood: "not_good" },
  { day: "2026-11-29", state: "CHECKED_IN", at: sgt("09:40", -1), source: "staff", mood: "okay" },
  { day: "2026-11-28", state: "CHECKED_IN", at: sgt("12:15", -2), source: "volunteer", mood: null },
  { day: "2026-11-27", state: "AWAY", at: null, source: null, mood: null },
  { day: "2026-11-26", state: "CLOSED", at: null, source: null, mood: null },
  { day: "2026-11-25", state: "CENTRE_ALERTED", at: null, source: null, mood: null },
  { day: "2026-11-24", state: "CHECKED_IN", at: sgt("07:05", -6), source: "self", mood: "good" },
];

/** A row's cells, in reading order, as plain text: its innermost spans, one per cell. */
function cells(row: HTMLElement): string[] {
  return [...row.querySelectorAll("span")]
    .filter((el) => el.querySelector("span") === null)
    .map((el) => (el.textContent ?? "").trim());
}

test("check-ins: one line per day, newest first, with the state, the time, who recorded it and the mood in words", async () => {
  const { api } = recordApi({ "GET /api/seniors/739/checkins": HISTORY });
  await open();
  const card = section("Check-ins");
  const rows = within(await card.findByRole("list", { name: "Check-ins, newest first" })).getAllByRole("listitem");
  expect(rows.map(cells)).toEqual([
    ["Tue 1 Dec", "Not yet"],
    ["Mon 30 Nov", "Checked in", "08:12", "Did not feel well"],
    ["Sun 29 Nov", "Checked in", "09:40, recorded by staff", "Felt okay"],
    ["Sat 28 Nov", "Checked in", "12:15, seen by a volunteer"],
    ["Fri 27 Nov", "Away"],
    ["Thu 26 Nov", "Case closed"],
    ["Wed 25 Nov", "No check-in"],
    ["Tue 24 Nov", "Checked in", "07:05", "Felt good"],
  ]);
  // The states are the board's chips: a tint, an icon and the word together, never colour alone
  const missed = within(rows[6]).getByText("No check-in");
  expect(missed).toHaveClass("badge", "state-centre");
  expect(missed.querySelector("svg")).not.toBeNull();
  expect(within(rows[1]).getByText("Checked in")).toHaveClass("badge", "state-ok");
  expect(within(rows[4]).getByText("Away")).toHaveClass("badge", "state-away");
  // The mood is words; "Did not feel well" is also marked, by weight, not by colour alone
  expect(within(rows[1]).getByText("Did not feel well")).toHaveClass("mood-low");
  expect(within(rows[7]).getByText("Felt good")).not.toHaveClass("mood-low");
  // It is read only, and the record itself is asked for once
  expect(card.queryByRole("button")).not.toBeInTheDocument();
  expect(requestsTo(api, "GET /api/seniors/739")).toHaveLength(1);
  expect(requestsTo(api, "GET /api/seniors/739/checkins")).toHaveLength(1);
});

test("check-ins: loading, then an empty history says so", async () => {
  let release: (rows: CheckinDayOut[]) => void = () => {};
  recordApi({ "GET /api/seniors/739/checkins": () => new Promise<CheckinDayOut[]>((resolve) => (release = resolve)) });
  await open();
  const card = section("Check-ins");
  expect(await card.findByRole("status")).toHaveTextContent("Loading the check-ins…");
  release([]);
  expect(await card.findByText("No check-ins yet")).toBeInTheDocument();
  expect(card.queryByRole("status")).not.toBeInTheDocument();
  expect(card.queryByRole("list")).not.toBeInTheDocument();
});

test("check-ins: a failed load says so, and Try again loads it without asking for the record again", async () => {
  let fail = true;
  const { api } = recordApi({
    "GET /api/seniors/739/checkins": () => (fail ? reply(500, { error: "server_error", message: "Something went wrong" }) : HISTORY),
  });
  await open();
  const card = section("Check-ins");
  expect(await card.findByRole("alert")).toHaveTextContent("We cannot load the check-ins");
  fail = false;
  await userEvent.click(card.getByRole("button", { name: "Try again" }));
  expect(await card.findByRole("list")).toBeInTheDocument();
  expect(card.queryByRole("alert")).not.toBeInTheDocument();
  expect(requestsTo(api, "GET /api/seniors/739")).toHaveLength(1);
});

test("check-ins: recording a check-in and moving the demo clock refresh the history, never the record", async () => {
  let rows = HISTORY;
  const { api, setToday } = recordApi({
    "GET /api/seniors/739/checkins": () => rows,
    "POST /api/seniors/739/checkins": () => {
      setToday(todayRow({ state: "CHECKED_IN", checked_in_at: sgt("09:16") }));
      rows = [{ day: "2026-12-01", state: "CHECKED_IN", at: sgt("09:16"), source: "staff", mood: "okay" }, ...HISTORY.slice(1)];
      return { id: 1, senior_id: 739, day: "2026-12-01", at: sgt("09:16"), source: "staff", mood: "okay" };
    },
  });
  await open();
  const card = section("Check-ins");
  const first = () => cells(within(card.getByRole("list")).getAllByRole("listitem")[0]);
  await waitFor(() => expect(first()).toEqual(["Tue 1 Dec", "Not yet"]));
  const today = section("Today");
  await userEvent.click(await today.findByLabelText("Okay"));
  await userEvent.click(today.getByRole("button", { name: "Record check-in" }));
  await waitFor(() => expect(first()).toEqual(["Tue 1 Dec", "Checked in", "09:16, recorded by staff", "Felt okay"]));

  const loads = requestsTo(api, "GET /api/seniors/739/checkins").length;
  window.dispatchEvent(new Event(DEMO_CLOCK_EVENT));
  await waitFor(() => expect(requestsTo(api, "GET /api/seniors/739/checkins").length).toBeGreaterThan(loads));
  expect(requestsTo(api, "GET /api/seniors/739")).toHaveLength(1);
});
