import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { DonorPledgeOut, ItemCategoryOut, UserOut } from "../api/types";
import { renderAt, signedInAs } from "../test/app";
import { reply, requestsTo } from "../test/mockApi";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T02:00:00Z")); // 10:00 on 1 Dec in Singapore
});

const DONOR: UserOut = { id: 14, name: "Grace Ong", role: "donor", centre_id: 1 };

// The server's order: by name.
const CATEGORIES: ItemCategoryOut[] = [
  { code: "adult_diapers", name: "Adult diapers (pack)", monthly_limit: 2, is_food: false, is_appliance: false },
  { code: "oil", name: "Cooking oil (2 L)", monthly_limit: 1, is_food: true, is_appliance: false },
  { code: "kettle", name: "Electric kettle", monthly_limit: 1, is_food: false, is_appliance: true },
  { code: "rice", name: "Rice (5 kg bag)", monthly_limit: 1, is_food: true, is_appliance: false },
];

// The server's order: oldest first.
const PLEDGES: DonorPledgeOut[] = [
  { id: 50, category: "rice", qty: 3, status: "received", received: 3, distributed: 2, remaining: 1, written_off: 0 },
  { id: 51, category: "oil", qty: 12, status: "received", received: 10, distributed: 2, remaining: 7, written_off: 1 },
  { id: 54, category: "adult_diapers", qty: 10, status: "pledged", received: 0, distributed: 0, remaining: 0, written_off: 0 },
  { id: 55, category: "kettle", qty: 1, status: "void", received: 0, distributed: 0, remaining: 0, written_off: 0 },
];

function main() {
  return within(screen.getByRole("main"));
}

function donorRoutes(extra: Record<string, unknown> = {}) {
  return signedInAs(DONOR, { "GET /api/item-categories": CATEGORIES, "GET /api/me/pledges": PLEDGES, ...extra });
}

async function form() {
  return within(await main().findByRole("form", { name: "Give items" }));
}

async function choose(name: string) {
  const f = await form();
  await userEvent.selectOptions(await f.findByLabelText("Item"), name);
  return f;
}

function setDate(f: ReturnType<typeof within>, label: string, value: string) {
  fireEvent.change(f.getByLabelText(label), { target: { value } });
}

test("the item list comes from the item categories, in the server's order", async () => {
  donorRoutes();
  renderAt("/donor");
  const f = await form();
  const select = await f.findByLabelText("Item");
  await waitFor(() => expect(within(select).getAllByRole("option")).toHaveLength(5));
  expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual([
    "Choose an item",
    "Adult diapers (pack)",
    "Cooking oil (2 L)",
    "Electric kettle",
    "Rice (5 kg bag)",
  ]);
  expect(f.getByLabelText("Drop-off date")).toHaveAttribute("min", "2026-12-01");
});

test("the food rule always shows; the expiry date appears only for food and the condition only for appliances", async () => {
  donorRoutes();
  renderAt("/donor");
  const rule = "Food needs at least 30 days left before it expires on the day you drop it off";

  let f = await choose("Adult diapers (pack)");
  expect(f.getByText(rule)).toBeInTheDocument();
  expect(f.queryByLabelText("Expiry date")).not.toBeInTheDocument();
  expect(f.queryByRole("group", { name: "Condition" })).not.toBeInTheDocument();

  f = await choose("Rice (5 kg bag)");
  expect(f.getByLabelText("Expiry date")).toBeRequired();
  expect(f.getByText(rule)).toBeInTheDocument();
  expect(f.queryByRole("group", { name: "Condition" })).not.toBeInTheDocument();

  f = await choose("Electric kettle");
  expect(f.queryByLabelText("Expiry date")).not.toBeInTheDocument();
  const condition = within(f.getByRole("group", { name: "Condition" }));
  expect(condition.getAllByRole("radio").map((r) => r.closest("label")?.textContent)).toEqual(["New", "Used"]);
  expect(f.getByText("We can only accept new appliances")).toBeInTheDocument();
});

test("a plain item posts condition new and no expiry; then thanks, clears the form and updates the list", async () => {
  let pledges = PLEDGES;
  const fetchMock = donorRoutes({
    "GET /api/me/pledges": () => pledges,
    "POST /api/pledges": () => {
      pledges = [
        ...PLEDGES,
        { id: 56, category: "adult_diapers", qty: 4, status: "pledged", received: 0, distributed: 0, remaining: 0, written_off: 0 },
      ];
      return reply(201, { id: 56, category: "adult_diapers", qty: 4, status: "pledged", expiry_date: null, condition: "new", drop_off_date: "2026-12-05" });
    },
  });
  renderAt("/donor");
  const f = await choose("Adult diapers (pack)");
  await userEvent.clear(f.getByLabelText("Quantity"));
  await userEvent.type(f.getByLabelText("Quantity"), "4");
  setDate(f, "Drop-off date", "2026-12-05");
  await userEvent.click(f.getByRole("button", { name: "Pledge these items" }));

  expect(await f.findByText("Thank you. Please bring it to the centre on 5 Dec 2026")).toBeInTheDocument();
  expect(requestsTo(fetchMock, "POST /api/pledges")).toEqual([
    { category: "adult_diapers", qty: 4, condition: "new", drop_off_date: "2026-12-05" },
  ]);
  expect(f.getByLabelText("Item")).toHaveValue("");
  expect(f.getByLabelText("Quantity")).toHaveValue(1);
  expect(f.getByLabelText("Drop-off date")).toHaveValue("2026-12-01"); // back to today
  const rows = await waitFor(() => {
    const r = within(main().getByRole("table", { name: "My donations" })).getAllByRole("row").slice(1);
    expect(r).toHaveLength(5);
    return r;
  });
  expect(rows[0]).toHaveTextContent("Adult diapers (pack)");
});

test("food posts its expiry date; an appliance posts the chosen condition", async () => {
  const fetchMock = donorRoutes({
    "POST /api/pledges": reply(201, { id: 57, category: "rice", qty: 1, status: "pledged", expiry_date: "2027-03-01", condition: "new", drop_off_date: "2026-12-02" }),
  });
  renderAt("/donor");
  let f = await choose("Rice (5 kg bag)");
  setDate(f, "Drop-off date", "2026-12-02");
  setDate(f, "Expiry date", "2027-03-01");
  await userEvent.click(f.getByRole("button", { name: "Pledge these items" }));
  await f.findByText(/Thank you/);

  f = await choose("Electric kettle");
  setDate(f, "Drop-off date", "2026-12-02");
  await userEvent.click(f.getByRole("radio", { name: "Used" }));
  await userEvent.click(f.getByRole("button", { name: "Pledge these items" }));
  await waitFor(() => expect(requestsTo(fetchMock, "POST /api/pledges")).toHaveLength(2));
  expect(requestsTo(fetchMock, "POST /api/pledges")).toEqual([
    { category: "rice", qty: 1, expiry_date: "2027-03-01", condition: "new", drop_off_date: "2026-12-02" },
    { category: "kettle", qty: 1, condition: "used", drop_off_date: "2026-12-02" },
  ]);
});

test.each([
  ["short_shelf_life", "This food expires too soon. It needs at least 30 days left on the drop-off day"],
  ["expiry_required", "Please enter the expiry date"],
  ["appliance_must_be_new", "We can only accept new appliances"],
  ["drop_off_in_past", "Choose today or a later date"],
])("the server's %s shows “%s”", async (code, text) => {
  donorRoutes({ "POST /api/pledges": reply(422, { error: code, message: "server words" }) });
  renderAt("/donor");
  const f = await choose("Rice (5 kg bag)");
  setDate(f, "Drop-off date", "2026-12-02");
  await userEvent.click(f.getByRole("button", { name: "Pledge these items" }));
  expect(await f.findByRole("alert")).toHaveTextContent(text);
  expect(f.queryByText(/Thank you/)).not.toBeInTheDocument();
});

test("an error clears once the donor changes the form", async () => {
  donorRoutes({ "POST /api/pledges": reply(422, { error: "short_shelf_life", message: "server words" }) });
  renderAt("/donor");
  const f = await choose("Rice (5 kg bag)");
  setDate(f, "Drop-off date", "2026-12-02");
  await userEvent.click(f.getByRole("button", { name: "Pledge these items" }));
  expect(await f.findByRole("alert")).toBeInTheDocument();
  await choose("Electric kettle");
  expect(f.queryByRole("alert")).not.toBeInTheDocument();
});

test("nothing is posted until an item and a drop-off date are chosen", async () => {
  const fetchMock = donorRoutes();
  renderAt("/donor");
  const f = await form();
  await userEvent.click(f.getByRole("button", { name: "Pledge these items" }));
  expect(await f.findByRole("alert")).toHaveTextContent("Please choose an item");
  await choose("Adult diapers (pack)");
  setDate(f, "Drop-off date", ""); // the donor cleared the prefilled date
  await userEvent.click(f.getByRole("button", { name: "Pledge these items" }));
  expect(await f.findByRole("alert")).toHaveTextContent("Please choose a drop-off date");
  expect(requestsTo(fetchMock, "POST /api/pledges")).toEqual([]);
});

test("my donations: newest first, the item's name, status in words and the four counts", async () => {
  donorRoutes();
  renderAt("/donor");
  const table = await main().findByRole("table", { name: "My donations" });
  expect(main().getByText("We never show who received your items")).toBeInTheDocument();
  const [head, ...rows] = within(table).getAllByRole("row");
  expect(within(head).getAllByRole("columnheader").map((c) => c.textContent)).toEqual([
    "Item",
    "Pledged",
    "Status",
    "Received",
    "Handed out",
    "In stock",
    "Written off",
  ]);
  const cells = rows.map((r) => within(r).getAllByRole("cell").map((c) => c.querySelector(".cell-value")?.textContent));
  expect(cells).toEqual([
    ["Electric kettle", "1", "Void", "0", "0", "0", "0"],
    ["Adult diapers (pack)", "10", "To drop off", "0", "0", "0", "0"],
    ["Cooking oil (2 L)", "12", "Received", "10", "2", "7", "1"],
    ["Rice (5 kg bag)", "3", "Received", "3", "2", "1", "0"],
  ]);
  // A void pledge says why, in words with an icon; no other pledge has that line.
  expect(rows[0]).toHaveTextContent("Not dropped off within 14 days of the date you gave");
  expect(within(rows[0]).getByText("Not dropped off within 14 days of the date you gave").querySelector("svg")).not.toBeNull();
  expect(within(rows[0]).getByText("Void").querySelector("svg")).not.toBeNull();
  for (const row of rows.slice(1)) expect(row).not.toHaveTextContent("Not dropped off");
  // Numbers are right-aligned with tabular figures.
  for (const cell of within(rows[0]).getAllByRole("cell").slice(3)) expect(cell).toHaveClass("n");
});

test("the list renders only what the API sends for a donor, even if more arrived", async () => {
  const leaky = [{ ...PLEDGES[0], recipient_name: "Mdm Tan", senior_id: 114, address: "Blk 85 Redhill Lane" }];
  donorRoutes({ "GET /api/me/pledges": leaky });
  renderAt("/donor");
  const table = await main().findByRole("table", { name: "My donations" });
  expect(table).not.toHaveTextContent("Mdm Tan");
  expect(table).not.toHaveTextContent("114");
  expect(table).not.toHaveTextContent("Redhill");
});

test("no donations yet", async () => {
  donorRoutes({ "GET /api/me/pledges": [] });
  renderAt("/donor");
  expect(await main().findByText("No donations yet")).toBeInTheDocument();
  expect(main().getByText("What you pledge shows here, and what became of it")).toBeInTheDocument();
});

test("a failed load of the list says so and can be tried again", async () => {
  let fail = true;
  donorRoutes({ "GET /api/me/pledges": () => (fail ? reply(500, { error: "boom", message: "boom" }) : PLEDGES) });
  renderAt("/donor");
  expect(await main().findByRole("alert")).toHaveTextContent("We cannot load your donations right now");
  fail = false;
  await userEvent.click(main().getByRole("button", { name: "Try again" }));
  expect(await main().findByRole("table", { name: "My donations" })).toBeInTheDocument();
});

test("the drop-off date starts at today on the centre's clock; the expiry date starts empty", async () => {
  // The demo centre's clock is a day ahead of the browser: 1 Dec 23:30 in Singapore reads 2 Dec.
  donorRoutes({ "GET /api/demo-clock": { now: "2026-12-02T01:00:00Z", offset_minutes: 1380, is_demo: true } });
  renderAt("/donor");
  const f = await choose("Rice (5 kg bag)");
  await waitFor(() => expect(f.getByLabelText("Drop-off date")).toHaveValue("2026-12-02"));
  expect(f.getByLabelText("Expiry date")).toHaveValue("");
});

test("without the centre's clock the drop-off date starts at the browser's Singapore date", async () => {
  donorRoutes({ "GET /api/demo-clock": reply(500, { error: "boom", message: "boom" }) });
  renderAt("/donor");
  const f = await form();
  await waitFor(() => expect(f.getByLabelText("Drop-off date")).toHaveValue("2026-12-01"));
});

test("a date the donor chose is kept when the centre's clock arrives", async () => {
  let release: (v: unknown) => void = () => {};
  const late = new Promise((r) => (release = r));
  donorRoutes({ "GET /api/demo-clock": async () => (await late, { now: "2026-12-02T01:00:00Z", offset_minutes: 1380, is_demo: true }) });
  renderAt("/donor");
  const f = await form();
  setDate(f, "Drop-off date", "2026-12-09");
  release(null);
  await new Promise((r) => setTimeout(r, 20));
  expect(f.getByLabelText("Drop-off date")).toHaveValue("2026-12-09");
});

// Task 16 (W1): the pressed button is disabled while saving, so the focus would drop to <body>; it goes to the thanks.
test("after a pledge the focus moves to the thank-you line", async () => {
  donorRoutes({
    "POST /api/pledges": reply(201, { id: 56, category: "adult_diapers", qty: 1, status: "pledged", expiry_date: null, condition: "new", drop_off_date: "2026-12-05" }),
  });
  renderAt("/donor");
  const f = await choose("Adult diapers (pack)");
  await userEvent.click(f.getByRole("button", { name: "Pledge these items" }));
  const thanks = await f.findByRole("status");
  expect(thanks).toHaveTextContent("Thank you. Please bring it to the centre on 5 Dec 2026");
  expect(thanks).toHaveAttribute("tabindex", "-1");
  await waitFor(() => expect(thanks).toHaveFocus());
});
