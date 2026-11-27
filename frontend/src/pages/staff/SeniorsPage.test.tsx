import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { SeniorListOut, UserOut } from "../../api/types";
import { renderAt, signedInAs } from "../../test/app";
import { reply, requestsTo } from "../../test/mockApi";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const STAFF: UserOut = { id: 1, name: "Priya Nair", role: "staff", centre_id: 1 };

function senior(id: number, name: string, fields: Partial<SeniorListOut> = {}): SeniorListOut {
  return {
    id,
    name,
    phone: "+6580000002",
    address: "Blk 118 Bukit Merah View, #08-34",
    x: 26420,
    y: 29780,
    checkin_start: "07:00:00",
    checkin_end: "10:00:00",
    diet_flags: [],
    weekly_meal_credit_cents: 3000,
    consent_at: "2026-10-28T01:00:00Z",
    staff_notes: null,
    care_note: null,
    contact_count: 1,
    ...fields,
  };
}

const CHEN = senior(742, "Chen Mei Hua", { diet_flags: ["soft", "less_oil_salt"], phone: "+6580000005" });
const LIM = senior(739, "Lim Boon Huat", { contact_count: 2, checkin_start: "08:30:00", checkin_end: "11:00:00" });
const YUSOF = senior(743, "Mohd Yusof bin Hassan", { contact_count: 0, diet_flags: ["no_pork"] });

function main() {
  return within(screen.getByRole("main"));
}

async function rows() {
  const table = await main().findByRole("table", { name: "Seniors" });
  return within(table).getAllByRole("row").slice(1);
}

test("the register: the count in a sentence, one row per senior, and no record is opened", async () => {
  const api = signedInAs(STAFF, { "GET /api/seniors": [CHEN, LIM, YUSOF] });
  renderAt("/staff/seniors");
  expect(await main().findByRole("heading", { level: 1, name: "Seniors" })).toBeInTheDocument();
  const [chen, lim, yusof] = await rows();
  expect(main().getByText("3 seniors in this centre")).toBeInTheDocument();

  expect(within(chen).getByRole("link", { name: "Chen Mei Hua" })).toHaveAttribute("href", "/staff/seniors/742");
  expect(chen).toHaveTextContent("+65 8000 0005");
  expect(chen).toHaveTextContent("Blk 118 Bukit Merah View, #08-34");
  expect(chen).toHaveTextContent("07:00 to 10:00");
  expect(within(chen).getByText("Soft food")).toBeInTheDocument();
  expect(within(chen).getByText("Less oil and salt")).toBeInTheDocument();
  expect(lim).toHaveTextContent("08:30 to 11:00");
  // An empty value reads "None" in every column, never a dash
  expect(within(lim).getByText("None")).toBeInTheDocument();
  expect(main().queryByText("—")).not.toBeInTheDocument();
  // The diet cell carries its own label, so the stacked phone layout says "Diet notes None" too
  const limDiet = lim.querySelector(".col-diet")!;
  expect(limDiet).toHaveTextContent(/^Diet notes\s*None$/);
  expect(limDiet).not.toHaveClass("is-empty");
  expect(lim).toHaveTextContent("2");
  expect(yusof).toHaveTextContent("None");
  expect(within(yusof).getByText("No pork")).toBeInTheDocument();
  expect(main().getByRole("link", { name: "Enrol a senior" })).toHaveAttribute("href", "/staff/seniors/new");

  // Opening the list is not opening a record: no detail request, so no `senior.viewed` entry.
  expect(api.mock.calls.some(([url]) => /\/api\/seniors\/\d+/.test(String(url)))).toBe(false);
});

test("the name filter narrows the table as staff type, and says how many match", async () => {
  signedInAs(STAFF, { "GET /api/seniors": [CHEN, LIM, YUSOF] });
  renderAt("/staff/seniors");
  await rows();
  await userEvent.type(main().getByLabelText("Find by name"), "li");
  const shown = await rows();
  expect(shown).toHaveLength(1);
  expect(shown[0]).toHaveTextContent("Lim Boon Huat");
  expect(main().getByRole("status")).toHaveTextContent("1 of 3 shown");

  await userEvent.clear(main().getByLabelText("Find by name"));
  await userEvent.type(main().getByLabelText("Find by name"), "zz");
  expect(await main().findByText("No senior's name has “zz” in it")).toBeInTheDocument();
  await userEvent.click(main().getByRole("button", { name: "Clear the filter" }));
  expect(await rows()).toHaveLength(3);
});

test("an empty register and a failed load are designed states", async () => {
  signedInAs(STAFF, { "GET /api/seniors": [] });
  renderAt("/staff/seniors");
  expect(await main().findByText("No seniors enrolled yet")).toBeInTheDocument();
});

test("a failed load says so and offers to try again", async () => {
  let fail = true;
  signedInAs(STAFF, {
    "GET /api/seniors": () => (fail ? reply(500, { error: "boom", message: "Server error" }) : [LIM]),
  });
  renderAt("/staff/seniors");
  expect(await main().findByRole("alert")).toHaveTextContent("We cannot load the seniors");
  fail = false;
  await userEvent.click(main().getByRole("button", { name: "Try again" }));
  expect(await rows()).toHaveLength(1);
});

// ---- enrolment ---------------------------------------------------------------------------------------------

const CREATED = senior(800, "Tan Ah Kow", { phone: "+6591234567", contact_count: 0 });

async function fillForm() {
  const form = await main().findByRole("form", { name: "Enrol a senior" });
  const f = within(form);
  await userEvent.type(f.getByLabelText("Name"), "Tan Ah Kow");
  await userEvent.type(f.getByLabelText("Phone"), "9123 4567");
  await userEvent.type(f.getByLabelText("PIN to give them"), "246810");
  await userEvent.type(f.getByLabelText("Address"), "Blk 85 Redhill Lane, #05-12");
  await userEvent.type(f.getByLabelText("x"), "26300");
  await userEvent.type(f.getByLabelText("y"), "30080");
  await userEvent.click(f.getByLabelText("Soft food"));
  await userEvent.type(f.getByLabelText("Visit note for volunteers"), "Ring twice and wait");
  return f;
}

test("the enrolment form cannot be saved without the consent box, and says so beside it", async () => {
  const api = signedInAs(STAFF, { "POST /api/seniors": CREATED });
  renderAt("/staff/seniors/new");
  expect(await main().findByRole("heading", { level: 1, name: "Enrol a senior" })).toBeInTheDocument();
  expect(main().getByText("SVY21 coordinates of the block, from OneMap")).toBeInTheDocument();
  const f = await fillForm();
  const save = f.getByRole("button", { name: "Enrol senior" });
  expect(save).toBeEnabled();
  await userEvent.click(save);
  const consent = f.getByLabelText("I have this person's consent to keep these details");
  expect(await f.findByText("Tick the consent box before saving")).toBeInTheDocument();
  expect(consent).toHaveAttribute("aria-invalid", "true");
  expect(requestsTo(api, "POST /api/seniors")).toHaveLength(0);
});

test("with consent it enrols, saves the notes, and opens the new record", async () => {
  const api = signedInAs(STAFF, {
    "POST /api/seniors": CREATED,
    "PATCH /api/seniors/800": { ...CREATED, care_note: "Ring twice and wait" },
    "GET /api/seniors/800": { ...CREATED, care_note: "Ring twice and wait", contacts: [] },
    "GET /api/today": { rows: [] },
    "GET /api/demo-clock": { now: "2026-12-01T02:00:00Z", offset_minutes: 0, is_demo: false },
  });
  renderAt("/staff/seniors/new");
  const f = await fillForm();
  await userEvent.click(f.getByLabelText("I have this person's consent to keep these details"));
  await userEvent.click(f.getByRole("button", { name: "Enrol senior" }));

  expect(await main().findByRole("heading", { level: 1, name: "Tan Ah Kow" })).toBeInTheDocument();
  expect(window.location.pathname).toBe("/staff/seniors/800");
  expect(requestsTo(api, "POST /api/seniors")).toEqual([
    {
      name: "Tan Ah Kow",
      phone: "+6591234567",
      pin: "246810",
      address: "Blk 85 Redhill Lane, #05-12",
      x: 26300,
      y: 30080,
      checkin_start: "07:00",
      checkin_end: "10:00",
      diet_flags: ["soft"],
      consent: true,
    },
  ]);
  expect(requestsTo(api, "PATCH /api/seniors/800")).toEqual([{ care_note: "Ring twice and wait" }]);
});

test("each server validation error shows beside its own field, in plain words", async () => {
  signedInAs(STAFF, {
    "POST /api/seniors": reply(422, {
      detail: [
        { loc: ["body", "phone"], msg: "Value error, Phone must be +65 followed by 8 digits" },
        { loc: ["body", "pin"], msg: "String should match pattern '^\\d{6}$'" },
        { loc: ["body", "x"], msg: "Input should be greater than or equal to 2000" },
        { loc: ["body", "y"], msg: "Input should be less than or equal to 51000" },
        { loc: ["body"], msg: "Value error, The check-in window must end after it starts" },
      ],
    }),
  });
  renderAt("/staff/seniors/new");
  const f = await fillForm();
  await userEvent.click(f.getByLabelText("I have this person's consent to keep these details"));
  await userEvent.click(f.getByRole("button", { name: "Enrol senior" }));

  const phone = f.getByLabelText("Phone");
  await waitFor(() => expect(phone).toHaveAttribute("aria-invalid", "true"));
  expect(phone).toHaveAccessibleDescription("Enter the 8 digits after +65");
  expect(f.getByLabelText("PIN to give them")).toHaveAccessibleDescription(/Enter exactly 6 digits/);
  expect(f.getByLabelText("x")).toHaveAccessibleDescription(/^Enter x as a number from 2000 to 50000/);
  expect(f.getByLabelText("y")).toHaveAccessibleDescription(/^Enter y as a number from 21000 to 51000/);
  expect(f.getByLabelText("Ends")).toHaveAccessibleDescription("Make the end later than the start");
  expect(f.getByLabelText("Name")).not.toHaveAttribute("aria-invalid", "true");
});

test("a phone already enrolled shows beside the phone", async () => {
  signedInAs(STAFF, {
    "POST /api/seniors": reply(409, { error: "phone_taken", message: "An account with this phone number already exists" }),
  });
  renderAt("/staff/seniors/new");
  const f = await fillForm();
  await userEvent.click(f.getByLabelText("I have this person's consent to keep these details"));
  await userEvent.click(f.getByRole("button", { name: "Enrol senior" }));
  await waitFor(() =>
    expect(f.getByLabelText("Phone")).toHaveAccessibleDescription("Someone is already enrolled with this phone number"),
  );
});
