import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { StaffItemRequestOut, StaffPledgeOut, StockLotOut, StockOut } from "../../api/types";
import { renderAt, signedInAs } from "../../test/app";
import { testUser } from "../../test/users";
import { reply, requestsTo } from "../../test/mockApi";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const STAFF = testUser({ id: 1, name: "Priya Nair", role: "staff", centre_id: 1 });
const CLOCK = { now: "2026-12-06T02:00:00Z", offset_minutes: 0, is_demo: false }; // 6 Dec, 10:00 in Singapore

const WIPES: StaffPledgeOut = {
  id: 189,
  donor_name: "Grace Chua",
  category: "wet_wipes",
  category_name: "Wet wipes (pack)",
  qty: 10,
  expiry_date: null,
  condition: "new",
  drop_off_date: "2026-11-30",
  status: "pledged",
  received_qty: null,
};
const MILK: StaffPledgeOut = {
  ...WIPES,
  id: 190,
  donor_name: "Heng Brothers",
  category: "milk_powder",
  category_name: "Milk powder (tin)",
  qty: 6,
  expiry_date: "2027-05-01",
  drop_off_date: "2026-12-08",
};

function lot(id: number, fields: Partial<StockLotOut>): StockLotOut {
  return {
    id,
    category: "adult_diapers",
    name: "Adult diapers (pack)",
    qty_remaining: 16,
    expiry_date: null,
    near_expiry: false,
    expired: false,
    received_at: "2026-11-09T03:00:00Z",
    pledge_id: 187,
    ...fields,
  };
}
const DIAPERS = lot(154, {});
const CANNED = lot(155, {
  category: "canned",
  name: "Canned food (can)",
  qty_remaining: 12,
  expiry_date: "2026-11-21",
  expired: true,
  received_at: "2026-10-08T03:00:00Z",
});
const OIL = lot(153, {
  category: "oil",
  name: "Cooking oil (2 L)",
  qty_remaining: 10,
  expiry_date: "2026-12-18",
  near_expiry: true,
  received_at: "2026-11-13T03:00:00Z",
});
const STOCK: StockOut = {
  lots: [DIAPERS, CANNED, OIL],
  totals: [
    { category: "adult_diapers", name: "Adult diapers (pack)", qty_remaining: 16, qty_available: 16 },
    { category: "canned", name: "Canned food (can)", qty_remaining: 12, qty_available: 0 },
    { category: "oil", name: "Cooking oil (2 L)", qty_remaining: 10, qty_available: 10 },
    { category: "rice", name: "Rice (5 kg bag)", qty_remaining: 0, qty_available: 0 },
  ],
};

function request(id: number, fields: Partial<StaffItemRequestOut>): StaffItemRequestOut {
  return {
    id,
    category: "rice",
    name: "Rice (5 kg bag)",
    qty: 1,
    delivery: "collect",
    status: "collected",
    created_at: "2026-11-20T02:15:00Z",
    senior_id: 740,
    senior_name: "Wong Siew Lan",
    task_id: null,
    task_status: null,
    ...fields,
  };
}
const QUEUED = request(380, { status: "queued", delivery: "deliver", senior_name: "Tan Ah Mei", created_at: "2026-12-05T01:00:00Z" });
const READY = request(381, {
  status: "allocated",
  category: "oil",
  name: "Cooking oil (2 L)",
  senior_name: "Rajan Pillai",
  created_at: "2026-12-04T01:00:00Z",
});
const DELIVERING = request(382, {
  status: "allocated",
  delivery: "deliver",
  category: "adult_diapers",
  name: "Adult diapers (pack)",
  qty: 2,
  senior_name: "Goh Kim Seng",
  task_id: 400,
  task_status: "open",
});
const COLLECTED = request(369, {});

function stockApi(routes: Record<string, unknown> = {}) {
  return signedInAs(STAFF, {
    "GET /api/demo-clock": CLOCK,
    "GET /api/pledges?status=pledged": [WIPES],
    "GET /api/stock": STOCK,
    "GET /api/item-requests": [COLLECTED, QUEUED, READY, DELIVERING],
    ...routes,
  });
}

function main() {
  return within(screen.getByRole("main"));
}

async function tab(name: RegExp) {
  return main().findByRole("tab", { name });
}

async function rowsOf(label: string) {
  const table = await main().findByRole("table", { name: label });
  return within(table)
    .getAllByRole("row")
    .filter((r) => within(r).queryAllByRole("columnheader").length === 0);
}

test("three tabs, each labelled with how many need dealing with", async () => {
  stockApi();
  renderAt("/staff/stock");
  expect(await main().findByRole("heading", { level: 1, name: "Stock" })).toBeInTheDocument();
  expect(await tab(/^To receive 1$/)).toHaveAttribute("aria-selected", "true");
  expect(await tab(/^In stock 3$/)).toBeInTheDocument();
  expect(await tab(/^Requests 3$/)).toBeInTheDocument();
});

test("to receive: donor, item, how many, expiry and drop-off; receiving opens the count, filled in, and confirms", async () => {
  let pledged = [WIPES, MILK];
  const api = stockApi({
    "GET /api/pledges?status=pledged": () => pledged,
    "POST /api/pledges/189/receive": () => {
      pledged = [MILK];
      return { ...WIPES, status: "received" };
    },
    "GET /api/stock": () => (pledged.length === 1 ? { ...STOCK, lots: [...STOCK.lots, lot(160, { category: "wet_wipes" })] } : STOCK),
  });
  renderAt("/staff/stock");
  const [wipes, milk] = await rowsOf("To receive");
  expect(wipes).toHaveTextContent("Grace Chua");
  expect(wipes).toHaveTextContent("Wet wipes (pack)");
  expect(wipes).toHaveTextContent("10");
  expect(wipes).toHaveTextContent("No expiry date");
  expect(wipes).toHaveTextContent("30 Nov 2026");
  expect(milk).toHaveTextContent("1 May 2027");

  await userEvent.click(within(wipes).getByRole("button", { name: "Receive" }));
  const count = main().getByLabelText("How many arrived");
  expect(count).toHaveValue("10");
  await userEvent.clear(count);
  await userEvent.type(count, "9");
  await userEvent.click(main().getByRole("button", { name: "Confirm" }));

  await waitFor(async () => expect(await rowsOf("To receive")).toHaveLength(1));
  expect(requestsTo(api, "POST /api/pledges/189/receive")).toEqual([{ qty: 9 }]);
  expect(await tab(/^To receive 1$/)).toBeInTheDocument();
  expect(await tab(/^In stock 4$/)).toBeInTheDocument();
});

test("receiving a count outside the pledge says which numbers are allowed", async () => {
  stockApi({ "POST /api/pledges/189/receive": reply(422, { error: "bad_quantity", message: "Count between 1 and 10" }) });
  renderAt("/staff/stock");
  const [wipes] = await rowsOf("To receive");
  await userEvent.click(within(wipes).getByRole("button", { name: "Receive" }));
  const count = main().getByLabelText("How many arrived");
  await userEvent.clear(count);
  await userEvent.type(count, "15");
  await userEvent.click(main().getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(count).toHaveAccessibleDescription("Enter a number from 1 to 10"));
  expect(count).toHaveAttribute("aria-invalid", "true");
});

test("in stock: a total per category, and expired and nearly expired lots set apart at the top in words", async () => {
  stockApi();
  renderAt("/staff/stock");
  await userEvent.click(await tab(/^In stock/));
  const totals = await main().findByRole("list", { name: "Totals by item" });
  const items = within(totals).getAllByRole("listitem");
  expect(items[0]).toHaveTextContent("Adult diapers (pack)");
  expect(items[0]).toHaveTextContent("16");
  expect(items[1]).toHaveTextContent("12 expired");
  expect(items[3]).toHaveTextContent("0");

  const [first, second, third] = await rowsOf("Stock lots");
  // the group rows name the two groups; the lots needing a look come first
  expect(first).toHaveTextContent("Check these first");
  expect(second).toHaveTextContent("Canned food (can)");
  expect(within(second).getByText("Expired")).toBeInTheDocument();
  expect(third).toHaveTextContent("Cooking oil (2 L)");
  expect(within(third).getByText("Expires in 12 days")).toBeInTheDocument();
  const rest = (await rowsOf("Stock lots")).slice(3);
  expect(rest[0]).toHaveTextContent("Other lots");
  expect(rest[1]).toHaveTextContent("Adult diapers (pack)");
  expect(rest[1]).toHaveTextContent("No expiry date");
  expect(rest[1]).toHaveTextContent("9 Nov 2026");
});

test("writing off needs a reason, and then sends the count and the reason", async () => {
  const api = stockApi({ "POST /api/lots/155/write-off": { ...CANNED, qty_remaining: 0 } });
  renderAt("/staff/stock");
  await userEvent.click(await tab(/^In stock/));
  const [, canned] = await rowsOf("Stock lots");
  await userEvent.click(within(canned).getByRole("button", { name: "Write off" }));
  expect(main().getByLabelText("How many")).toHaveValue("12");
  await userEvent.click(main().getByRole("button", { name: "Confirm write-off" }));
  expect(main().getByLabelText("Reason")).toHaveAccessibleDescription("Say why it is written off");
  expect(requestsTo(api, "POST /api/lots/155/write-off")).toHaveLength(0);

  await userEvent.type(main().getByLabelText("Reason"), "Past its expiry date");
  await userEvent.click(main().getByRole("button", { name: "Confirm write-off" }));
  await waitFor(() =>
    expect(requestsTo(api, "POST /api/lots/155/write-off")).toEqual([{ qty: 12, reason: "Past its expiry date" }]),
  );
  await waitFor(() => expect(main().queryByLabelText("Reason")).not.toBeInTheDocument());
});

test("requests: who, what, how it reaches them and the status in words; only a ready collection can be marked collected", async () => {
  let requests = [COLLECTED, QUEUED, READY, DELIVERING];
  const api = stockApi({
    "GET /api/item-requests": () => requests,
    "POST /api/item-requests/381/collected": () => {
      requests = requests.map((r) => (r.id === 381 ? { ...r, status: "collected" } : r));
      return { ...READY, status: "collected" };
    },
  });
  renderAt("/staff/stock");
  await userEvent.click(await tab(/^Requests/));
  const rows = await rowsOf("Item requests");
  const byName = (name: string) => rows.find((r) => r.textContent?.includes(name))!;
  expect(byName("Tan Ah Mei")).toHaveTextContent("Rice (5 kg bag) × 1");
  expect(byName("Tan Ah Mei")).toHaveTextContent("Delivery");
  expect(byName("Tan Ah Mei")).toHaveTextContent("Waiting for stock");
  expect(byName("Rajan Pillai")).toHaveTextContent("Collects at the centre");
  expect(byName("Rajan Pillai")).toHaveTextContent("Ready to collect");
  expect(byName("Goh Kim Seng")).toHaveTextContent("Set aside for delivery");
  expect(byName("Wong Siew Lan")).toHaveTextContent("Collected");
  expect(main().getAllByRole("button", { name: /Mark collected/ })).toHaveLength(1);
  expect(within(byName("Rajan Pillai")).getByRole("button", { name: /Mark collected/ })).toBeInTheDocument();

  await userEvent.click(within(byName("Rajan Pillai")).getByRole("button", { name: /Mark collected/ }));
  await waitFor(() => expect(main().queryAllByRole("button", { name: /Mark collected/ })).toHaveLength(0));
  expect(requestsTo(api, "POST /api/item-requests/381/collected")).toHaveLength(1);
  expect(await tab(/^Requests 2$/)).toBeInTheDocument();
});

test("a tab that cannot load says so in its own panel", async () => {
  stockApi({ "GET /api/item-requests": reply(500, { error: "boom", message: "Server error" }) });
  renderAt("/staff/stock");
  await userEvent.click(await tab(/^Requests/));
  expect(await main().findByRole("alert")).toHaveTextContent("We cannot load the requests");
});

test("nothing to receive is a designed empty state", async () => {
  stockApi({ "GET /api/pledges?status=pledged": [] });
  renderAt("/staff/stock");
  expect(await main().findByText("Nothing to receive")).toBeInTheDocument();
  expect(await tab(/^To receive 0$/)).toBeInTheDocument();
});

// Task 16 (W5, W1): each stock action says in words that it worked, in a line above the table that takes the focus
// and stays until the next action or a tab change.
function doneLine() {
  return main().getByText((_, el) => el?.classList.contains("stock-done") ?? false);
}

test("after a receive a status line says what came into stock and takes the focus, until the tab changes", async () => {
  let pledged = [WIPES, MILK];
  stockApi({
    "GET /api/pledges?status=pledged": () => pledged,
    "POST /api/pledges/189/receive": () => {
      pledged = [MILK];
      return { ...WIPES, status: "received" };
    },
  });
  renderAt("/staff/stock");
  const [wipes] = await rowsOf("To receive");
  await userEvent.click(within(wipes).getByRole("button", { name: "Receive" }));
  await userEvent.click(main().getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(doneLine()).toHaveTextContent("Received 10 × Wet wipes (pack) into stock"));
  const line = doneLine();
  expect(line).toHaveAttribute("role", "status");
  expect(line).toHaveAttribute("tabindex", "-1");
  expect(line.querySelector("svg")).not.toBeNull(); // the icon beside the words
  // above the table, in the panel
  const table = main().getByRole("table", { name: "To receive" });
  expect(line.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await waitFor(() => expect(line).toHaveFocus());

  await userEvent.click(await tab(/^In stock/));
  expect(main().queryByText(/Received 10/)).not.toBeInTheDocument();
});

test("after a write-off the line says how many of what were written off, focused", async () => {
  stockApi({ "POST /api/lots/155/write-off": { ...CANNED, qty_remaining: 0 } });
  renderAt("/staff/stock");
  await userEvent.click(await tab(/^In stock/));
  const [, canned] = await rowsOf("Stock lots");
  await userEvent.click(within(canned).getByRole("button", { name: "Write off" }));
  await userEvent.type(main().getByLabelText("Reason"), "Past its expiry date");
  await userEvent.click(main().getByRole("button", { name: "Confirm write-off" }));
  await waitFor(() => expect(doneLine()).toHaveTextContent("Wrote off 12 × Canned food (can)"));
  await waitFor(() => expect(doneLine()).toHaveFocus());
});

test("after 'Mark collected' the line says what was collected by whom, focused, and the next action replaces it", async () => {
  let requests = [COLLECTED, QUEUED, READY, DELIVERING];
  stockApi({
    "GET /api/item-requests": () => requests,
    "POST /api/item-requests/381/collected": () => {
      requests = requests.map((r) => (r.id === 381 ? { ...r, status: "collected" } : r));
      return { ...READY, status: "collected" };
    },
  });
  renderAt("/staff/stock");
  await userEvent.click(await tab(/^Requests/));
  await userEvent.click(await main().findByRole("button", { name: /Mark collected: Rajan Pillai/ }));
  await waitFor(() => expect(doneLine()).toHaveTextContent("Marked Cooking oil (2 L) as collected by Rajan Pillai"));
  await waitFor(() => expect(doneLine()).toHaveFocus());
});

test("opening the next action's form clears the last status line", async () => {
  let pledged = [WIPES, MILK];
  stockApi({
    "GET /api/pledges?status=pledged": () => pledged,
    "POST /api/pledges/189/receive": () => {
      pledged = [MILK];
      return { ...WIPES, status: "received" };
    },
  });
  renderAt("/staff/stock");
  const [wipes] = await rowsOf("To receive");
  await userEvent.click(within(wipes).getByRole("button", { name: "Receive" }));
  await userEvent.click(main().getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(doneLine()).toBeInTheDocument());
  const [milk] = await rowsOf("To receive");
  await userEvent.click(within(milk).getByRole("button", { name: "Receive" }));
  expect(main().queryByText(/Received 10/)).not.toBeInTheDocument();
});
