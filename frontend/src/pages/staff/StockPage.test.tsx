import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { StaffItemRequestOut, StaffPledgeOut, StockLotOut, StockOut } from "../../api/types";
import { renderAt, signedInAs } from "../../test/app";
import { expectNoEnglish } from "../../test/chinese";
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

// In Chinese. Category names come from the dictionary by their code (the fixtures' English `name`s are not shown);
// a donor's or senior's name is data.
const ZH_NAMES = ["Grace Chua", "Heng Brothers", "Tan Ah Mei", "Rajan Pillai", "Goh Kim Seng", "Wong Siew Lan", "Priya Nair", "Chen Mei Hua", "Ng Soo Hoon"];
const TODAY_LOT = lot(156, { category: "rice", name: "Rice (5 kg bag)", expiry_date: "2026-12-06", near_expiry: true });
const TOMORROW_LOT = lot(157, { category: "fan", name: "Fan", expiry_date: "2026-12-07", near_expiry: true });
const DELIVERED = request(383, { status: "delivered", delivery: "deliver", category: "kettle", name: "Electric kettle", senior_name: "Chen Mei Hua" });
const CANCELLED = request(384, { status: "cancelled", category: "wet_wipes", name: "Wet wipes (pack)", senior_name: "Ng Soo Hoon" });

test("to receive in Chinese has no English left: the table, the receive form and its messages", async () => {
  let fail = false;
  stockApi({
    "GET /api/pledges?status=pledged": [WIPES, MILK],
    "POST /api/pledges/189/receive": () => (fail ? reply(500, { error: "boom", message: "服务器出错了" }) : { ...WIPES, status: "received" }),
  });
  const { container } = renderAt("/staff/stock", { lang: "zh" });
  expect(await main().findByRole("heading", { level: 1, name: "库存" })).toBeInTheDocument();
  expect(main().getByText("捐赠物资，从认捐到交到长者手中")).toBeInTheDocument();
  expect(await tab(/^待接收 2$/)).toHaveAttribute("aria-selected", "true");
  expect(await tab(/^库存中 3$/)).toBeInTheDocument();
  expect(await tab(/^申请 3$/)).toBeInTheDocument();
  const [wipes, milk] = await rowsOf("待接收");
  expect(wipes).toHaveTextContent("Grace Chua");
  expect(wipes).toHaveTextContent("湿纸巾（包）");
  expect(wipes).toHaveTextContent("无到期日");
  expect(wipes).toHaveTextContent("2026年11月30日");
  expect(milk).toHaveTextContent("奶粉（罐）");
  expect(milk).toHaveTextContent("2027年5月1日");
  const headers = within(main().getByRole("table", { name: "待接收" })).getAllByRole("columnheader").map((h) => h.textContent);
  expect(headers).toEqual(["捐赠者", "物资", "数量", "到期日", "送交日期", "操作"]);
  expectNoEnglish(container, ZH_NAMES);

  await userEvent.click(within(wipes).getByRole("button", { name: "接收" }));
  expect(main().getByRole("form", { name: "接收 Grace Chua 的湿纸巾（包）" })).toBeInTheDocument();
  expect(main().getByText("请清点眼前的实物。认捐数量为 10")).toBeInTheDocument();
  const count = main().getByLabelText("到货数量");
  await userEvent.clear(count);
  await userEvent.type(count, "abc");
  await userEvent.click(main().getByRole("button", { name: "确认" }));
  expect(count).toHaveAccessibleDescription("请输入 1 至 10 的数字");
  expectNoEnglish(container, ZH_NAMES);
  await userEvent.clear(count);
  await userEvent.type(count, "9");
  fail = true;
  await userEvent.click(main().getByRole("button", { name: "确认" }));
  expect(await main().findByRole("alert")).toHaveTextContent("服务器出错了");
  expectNoEnglish(container, ZH_NAMES);
  fail = false;
  await userEvent.click(main().getByRole("button", { name: "确认" }));
  await waitFor(() => expect(doneLine()).toHaveTextContent("已将 9 × 湿纸巾（包）收入库存"));
  expectNoEnglish(container, ZH_NAMES);
});

test("in stock in Chinese has no English left: totals, lots, expiry words, the write-off form and its messages", async () => {
  stockApi({
    "GET /api/stock": { ...STOCK, lots: [...STOCK.lots, TODAY_LOT, TOMORROW_LOT] },
    "POST /api/lots/155/write-off": reply(500, { error: "boom", message: "服务器出错了" }),
  });
  const { container } = renderAt("/staff/stock", { lang: "zh" });
  await userEvent.click(await tab(/^库存中/));
  const totals = await main().findByRole("list", { name: "各物资总量" });
  const items = within(totals).getAllByRole("listitem");
  expect(items[0]).toHaveTextContent("成人纸尿片（包）");
  expect(items[1]).toHaveTextContent("12 件已过期");
  const rows = await rowsOf("库存批次");
  expect(rows[0]).toHaveTextContent("请先处理这些");
  expect(rows[0]).toHaveTextContent("已过期的批次不能发放，请报废");
  expect(within(rows[1]).getByText("已过期")).toBeInTheDocument();
  expect(main().getByText("今天到期")).toBeInTheDocument();
  expect(main().getByText("1 天后到期")).toBeInTheDocument();
  expect(main().getByText("12 天后到期")).toBeInTheDocument();
  expect(rows.some((r) => r.textContent?.includes("其他批次"))).toBe(true);
  const headers = within(main().getByRole("table", { name: "库存批次" })).getAllByRole("columnheader").map((h) => h.textContent);
  expect(headers).toEqual(["物资", "库存", "到期", "接收日期", "操作"]);
  expectNoEnglish(container, ZH_NAMES);

  await userEvent.click(within(rows[1]).getByRole("button", { name: "报废" }));
  expect(main().getByRole("form", { name: "报废罐头食品（罐）" })).toBeInTheDocument();
  const qty = main().getByLabelText("数量");
  await userEvent.clear(qty);
  await userEvent.type(qty, "99");
  await userEvent.click(main().getByRole("button", { name: "确认报废" }));
  expect(qty).toHaveAccessibleDescription("请输入 1 至 12 的数字");
  expect(main().getByLabelText("原因")).toHaveAccessibleDescription("请说明报废原因");
  expectNoEnglish(container, ZH_NAMES);
  await userEvent.clear(qty);
  await userEvent.type(qty, "12");
  await userEvent.type(main().getByLabelText("原因"), "Past its expiry date");
  await userEvent.click(main().getByRole("button", { name: "确认报废" }));
  expect(await main().findByRole("alert")).toHaveTextContent("服务器出错了");
  expectNoEnglish(container, [...ZH_NAMES, "Past its expiry date"]);
});

test("a write-off in Chinese says what was written off", async () => {
  stockApi({ "POST /api/lots/155/write-off": { ...CANNED, qty_remaining: 0 } });
  const { container } = renderAt("/staff/stock", { lang: "zh" });
  await userEvent.click(await tab(/^库存中/));
  const [, canned] = await rowsOf("库存批次");
  await userEvent.click(within(canned).getByRole("button", { name: "报废" }));
  await userEvent.type(main().getByLabelText("原因"), "Past its expiry date");
  await userEvent.click(main().getByRole("button", { name: "确认报废" }));
  await waitFor(() => expect(doneLine()).toHaveTextContent("已报废 12 × 罐头食品（罐）"));
  expectNoEnglish(container, ZH_NAMES);
});

test("requests in Chinese has no English left: every status, the delivery choices and the mark-collected messages", async () => {
  let fail = true;
  stockApi({
    "GET /api/item-requests": [COLLECTED, QUEUED, READY, DELIVERING, DELIVERED, CANCELLED],
    "POST /api/item-requests/381/collected": () => (fail ? reply(500, { error: "boom", message: "服务器出错了" }) : { ...READY, status: "collected" }),
  });
  const { container } = renderAt("/staff/stock", { lang: "zh" });
  await userEvent.click(await tab(/^申请/));
  const rows = await rowsOf("物资申请");
  const byName = (name: string) => rows.find((r) => r.textContent?.includes(name))!;
  expect(byName("Tan Ah Mei")).toHaveTextContent("白米（5 公斤） × 1");
  expect(byName("Tan Ah Mei")).toHaveTextContent("派送");
  expect(byName("Tan Ah Mei")).toHaveTextContent("等待库存");
  expect(byName("Rajan Pillai")).toHaveTextContent("到中心自取");
  expect(byName("Rajan Pillai")).toHaveTextContent("可自取");
  expect(byName("Goh Kim Seng")).toHaveTextContent("已留出待派送");
  expect(byName("电热水壶")).toHaveTextContent("已送达");
  expect(byName("湿纸巾")).toHaveTextContent("已取消");
  expect(within(byName("Wong Siew Lan")).getByText("已自取")).toBeInTheDocument();
  const headers = within(main().getByRole("table", { name: "物资申请" })).getAllByRole("columnheader").map((h) => h.textContent);
  expect(headers).toEqual(["长者", "物资", "领取方式", "状态", "操作"]);
  expectNoEnglish(container, ZH_NAMES);

  await userEvent.click(main().getByRole("button", { name: "标记已自取：Rajan Pillai，食用油（2 升）" }));
  expect(await main().findByRole("alert")).toHaveTextContent("没能将 Rajan Pillai 的食用油（2 升）标记为已自取。服务器出错了");
  expectNoEnglish(container, ZH_NAMES);
  fail = false;
  await userEvent.click(main().getByRole("button", { name: "标记已自取：Rajan Pillai，食用油（2 升）" }));
  await waitFor(() => expect(doneLine()).toHaveTextContent("已将 Rajan Pillai 的食用油（2 升）标记为已自取"));
  expectNoEnglish(container, ZH_NAMES);
});

test("stock in Chinese: a held load and the three empty tabs have no English left", async () => {
  let release: (() => void) | null = null;
  stockApi({
    "GET /api/pledges?status=pledged": async () => {
      await new Promise<void>((resolve) => (release = resolve));
      return [];
    },
    "GET /api/stock": { lots: [], totals: [] },
    "GET /api/item-requests": [],
  });
  const { container } = renderAt("/staff/stock", { lang: "zh" });
  expect(await main().findByText("正在加载认捐记录…")).toBeInTheDocument();
  expectNoEnglish(container, ZH_NAMES);
  await act(async () => release?.());
  expect(await main().findByText("没有待接收的物资")).toBeInTheDocument();
  expect(main().getByText("捐赠者说明要送来什么后，认捐会显示在这里")).toBeInTheDocument();
  await userEvent.click(await tab(/^库存中/));
  expect(await main().findByText("库存为空")).toBeInTheDocument();
  expect(main().getByText("接收的捐赠会按批次显示在这里，并注明到期日")).toBeInTheDocument();
  expectNoEnglish(container, ZH_NAMES);
  await userEvent.click(await tab(/^申请/));
  expect(await main().findByText("暂无申请")).toBeInTheDocument();
  expect(main().getByText("长者在自己的页面申请物资，申请会显示在这里")).toBeInTheDocument();
  expectNoEnglish(container, ZH_NAMES);
});

test("stock in Chinese: a tab that cannot load has no English left", async () => {
  stockApi({ "GET /api/item-requests": reply(500, { error: "boom", message: "服务器出错了" }) });
  const { container } = renderAt("/staff/stock", { lang: "zh" });
  await userEvent.click(await tab(/^申请/));
  expect(await main().findByRole("alert")).toHaveTextContent("没能加载申请记录。服务器出错了");
  expect(main().getByRole("button", { name: "再试一次" })).toBeInTheDocument();
  expectNoEnglish(container, ZH_NAMES);
});

test("a refresh that fails keeps the old list and says it may be out of date, in Chinese", async () => {
  let calls = 0;
  stockApi({
    "GET /api/pledges?status=pledged": () => (++calls > 1 ? reply(500, { error: "boom", message: "服务器出错了" }) : [WIPES]),
    "POST /api/pledges/189/receive": reply(200, { ...WIPES, status: "received" }),
  });
  const { container } = renderAt("/staff/stock", { lang: "zh" });
  const [wipes] = await rowsOf("待接收");
  await userEvent.click(within(wipes).getByRole("button", { name: "接收" }));
  await userEvent.click(main().getByRole("button", { name: "确认" }));
  expect(await main().findByText("没能刷新认捐记录。显示的内容可能已过时")).toBeInTheDocument();
  expectNoEnglish(container, ZH_NAMES);
});

test("returning to Stock refreshes all three counts without resetting the quantity being received", async () => {
  let changed = false;
  stockApi({
    "GET /api/pledges?status=pledged": () => changed ? [MILK, WIPES] : [WIPES],
    "GET /api/stock": () => changed ? STOCK : { lots: [], totals: [] },
    "GET /api/item-requests": () => changed ? [READY] : [],
  });
  renderAt("/staff/stock");
  await userEvent.click(await main().findByRole("button", { name: "Receive" }));
  const count = main().getByLabelText("How many arrived");
  await userEvent.clear(count);
  await userEvent.type(count, "9");
  changed = true;
  await act(async () => { window.dispatchEvent(new Event("focus")); });

  expect(await tab(/^To receive 2$/)).toHaveAttribute("aria-selected", "true");
  expect(await tab(/^In stock 3$/)).toBeInTheDocument();
  expect(await tab(/^Requests 1$/)).toBeInTheDocument();
  expect(main().getByLabelText("How many arrived")).toHaveValue("9");
});
