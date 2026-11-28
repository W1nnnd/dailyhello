import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { ItemOut } from "../../api/types";
import { expectNoEnglish, whole } from "../../test/chinese";
import { reply, requestsTo } from "../../test/mockApi";
import { EMPTY_DAY, renderAt, sgt, signedInAsSenior } from "../../test/senior";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

// In the server's order (by code): out-of-stock and used-up ones mixed in.
const ITEMS: ItemOut[] = [
  { category: "canned", name: "Canned food (can)", in_stock: false, allowance_left: 6 },
  { category: "diapers", name: "Adult diapers (pack)", in_stock: true, allowance_left: 2 },
  { category: "kettle", name: "Electric kettle", in_stock: true, allowance_left: 0 },
  { category: "oil", name: "Cooking oil (2 L)", in_stock: true, allowance_left: 1 },
];

function request(category: string, qty: number, delivery: string, status: string) {
  const name = ITEMS.find((i) => i.category === category)!.name;
  return reply(201, { id: 3, category, name, qty, delivery, status, created_at: sgt("08:45") });
}

function itemRoutes(extra: Record<string, unknown> = {}) {
  return { "GET /api/me/items": ITEMS, "GET /api/me/today": { ...EMPTY_DAY, checked_in_at: sgt("08:31") }, ...extra };
}

function main() {
  return within(screen.getByRole("main"));
}

async function rows() {
  return within(await main().findByRole("list", { name: "Items" })).getAllByRole("button");
}

test("one row per item, in-stock first and used-up shares after the askable ones, each saying what is left", async () => {
  signedInAsSenior("08:40", itemRoutes());
  renderAt("/senior/items");

  expect(await screen.findByRole("heading", { name: "Ask for items" })).toBeInTheDocument();
  const list = await rows();
  expect(list.map((r) => r.querySelector(".pick-title")?.textContent)).toEqual([
    "Adult diapers (pack)",
    "Cooking oil (2 L)",
    "Electric kettle",
    "Canned food (can)",
  ]);
  expect(list[0]).toHaveTextContent("You can ask for 2 more this month");
  expect(list[1]).toHaveTextContent("You can ask for 1 more this month");
  expect(list[2]).toHaveTextContent("You have had this month's share");
  expect(list[3]).toHaveTextContent("None in stock now. You can join the queue");
});

test("an item whose share is used up cannot be asked for", async () => {
  const fetchMock = signedInAsSenior("08:40", itemRoutes());
  renderAt("/senior/items");
  const kettle = (await rows())[2];
  expect(kettle).toBeDisabled();
  await userEvent.click(kettle);
  expect(main().queryByRole("button", { name: "Ask for this" })).not.toBeInTheDocument();
  expect(requestsTo(fetchMock, "POST /api/me/item-requests")).toEqual([]);
});

test("the confirm step has a quantity stepper only when more than one is allowed", async () => {
  signedInAsSenior("08:40", itemRoutes());
  renderAt("/senior/items");
  await userEvent.click((await rows())[1]); // cooking oil, 1 left
  expect(await main().findByRole("button", { name: "Ask for this" })).toBeInTheDocument();
  expect(main().queryByRole("button", { name: "One more" })).not.toBeInTheDocument();

  await userEvent.click(main().getByRole("button", { name: "Back" }));
  await userEvent.click((await rows())[0]); // diapers, 2 left
  const more = await main().findByRole("button", { name: "One more" });
  expect(main().getByRole("button", { name: "One less" })).toBeDisabled();
  await userEvent.click(more);
  expect(main().getByText("2", { selector: "output" })).toBeInTheDocument();
  expect(more).toBeDisabled();
});

test("the stepper's buttons say Less and More in words beside their icons", async () => {
  signedInAsSenior("08:40", itemRoutes());
  renderAt("/senior/items");
  await userEvent.click((await rows())[0]); // diapers, 2 left
  expect(await main().findByRole("button", { name: "One more" })).toHaveTextContent("More");
  expect(main().getByRole("button", { name: "One less" })).toHaveTextContent("Less");
});

test("asking sends the item, quantity and delivery choice", async () => {
  const fetchMock = signedInAsSenior(
    "08:40",
    itemRoutes({ "POST /api/me/item-requests": request("diapers", 2, "collect", "allocated") }),
  );
  renderAt("/senior/items");
  await userEvent.click((await rows())[0]);
  await userEvent.click(await main().findByRole("button", { name: "One more" }));
  await userEvent.click(main().getByRole("radio", { name: "I will collect it" }));
  await userEvent.click(main().getByRole("button", { name: "Ask for this" }));

  expect(await main().findByText("It is ready to collect at the centre")).toBeInTheDocument();
  expect(requestsTo(fetchMock, "POST /api/me/item-requests")).toEqual([
    { category: "diapers", qty: 2, delivery: "collect" },
  ]);
  expect(main().getByRole("link", { name: "Back to my day" })).toHaveAttribute("href", "/senior");
});

test("delivery is the default, and an allocated delivery says a volunteer will bring it", async () => {
  const fetchMock = signedInAsSenior(
    "08:40",
    itemRoutes({ "POST /api/me/item-requests": request("oil", 1, "deliver", "allocated") }),
  );
  renderAt("/senior/items");
  await userEvent.click((await rows())[1]);
  expect(await main().findByRole("radio", { name: "Bring it to me" })).toBeChecked();
  await userEvent.click(main().getByRole("button", { name: "Ask for this" }));

  expect(await main().findByText("A volunteer will bring it")).toBeInTheDocument();
  expect(requestsTo(fetchMock, "POST /api/me/item-requests")).toEqual([
    { category: "oil", qty: 1, delivery: "deliver" },
  ]);
});

test("an item out of stock can still be asked for, and the senior is told they are in the queue", async () => {
  signedInAsSenior("08:40", itemRoutes({ "POST /api/me/item-requests": request("canned", 1, "deliver", "queued") }));
  renderAt("/senior/items");
  await userEvent.click((await rows())[3]);
  await userEvent.click(await main().findByRole("button", { name: "Ask for this" }));

  expect(await main().findByText("We have none right now. You are in the queue")).toBeInTheDocument();
  expect(main().queryByText("A volunteer will bring it")).not.toBeInTheDocument();
});

test("a request over the monthly share says so plainly", async () => {
  signedInAsSenior(
    "08:40",
    itemRoutes({ "POST /api/me/item-requests": reply(422, { error: "over_monthly_limit", message: "x" }) }),
  );
  renderAt("/senior/items");
  await userEvent.click((await rows())[1]);
  await userEvent.click(await main().findByRole("button", { name: "Ask for this" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("You have had this month's share of this");
});

test("items that cannot be loaded show a message and the way back", async () => {
  signedInAsSenior("08:40", { "GET /api/me/items": reply(500, { error: "server_error", message: "boom" }) });
  renderAt("/senior/items");
  expect(await screen.findByRole("alert")).toHaveTextContent("We cannot load the items right now");
  expect(main().getByRole("button", { name: "Back" })).toBeInTheDocument();
});

test("choosing an item focuses the confirm heading, and asking focuses the outcome", async () => {
  signedInAsSenior("08:40", itemRoutes({ "POST /api/me/item-requests": request("oil", 1, "deliver", "allocated") }));
  renderAt("/senior/items");
  await userEvent.click((await rows())[1]);
  await waitFor(() => expect(main().getByRole("heading", { name: "Check your request" })).toHaveFocus());
  await userEvent.click(main().getByRole("button", { name: "Ask for this" }));
  await main().findByText("A volunteer will bring it");
  await waitFor(() => expect(main().getByRole("status")).toHaveFocus());
});

test("a double tap on 'Ask for this' asks once", async () => {
  const fetchMock = signedInAsSenior(
    "08:40",
    itemRoutes({ "POST /api/me/item-requests": request("oil", 1, "deliver", "allocated") }),
  );
  renderAt("/senior/items");
  await userEvent.click((await rows())[1]);
  const ask = await main().findByRole("button", { name: "Ask for this" });
  fireEvent.click(ask);
  fireEvent.click(ask);
  await main().findByText("A volunteer will bring it");
  expect(requestsTo(fetchMock, "POST /api/me/item-requests")).toHaveLength(1);
});

// Task 16 (S2): the first step takes the focus when it opens from the home.
test("opening the items step from the home puts the focus on 'What would you like?'", async () => {
  signedInAsSenior("08:40", itemRoutes({ "GET /api/me/today": { ...EMPTY_DAY, checked_in_at: sgt("08:31") } }));
  renderAt("/senior");
  await userEvent.click(await main().findByRole("link", { name: "Ask for items" }));
  await waitFor(() => expect(main().getByRole("heading", { name: "What would you like?" })).toHaveFocus());
});

// --- in Chinese ---------------------------------------------------------------------------------------------------

const ZH = { lang: "zh" } as const;
const NAMES = ["Tan Ah Mei"];

// The real category codes, as the server sends them; "diapers" is not one of them.
const REAL_ITEMS: ItemOut[] = [
  { category: "canned", name: "Canned food (can)", in_stock: false, allowance_left: 6 },
  { category: "adult_diapers", name: "Adult diapers (pack)", in_stock: true, allowance_left: 2 },
  { category: "kettle", name: "Electric kettle", in_stock: true, allowance_left: 0 },
  { category: "oil", name: "Cooking oil (2 L)", in_stock: true, allowance_left: 1 },
  { category: "rice", name: "Rice (5 kg bag)", in_stock: true, allowance_left: 3 },
  { category: "milk_powder", name: "Milk powder (tin)", in_stock: true, allowance_left: 1 },
  { category: "wet_wipes", name: "Wet wipes (pack)", in_stock: true, allowance_left: 1 },
  { category: "fan", name: "Fan", in_stock: true, allowance_left: 1 },
];

async function zhRows() {
  return within(await main().findByRole("list", { name: "物资" })).getAllByRole("button");
}

function realRoutes(extra: Record<string, unknown> = {}) {
  return itemRoutes({ "GET /api/me/items": REAL_ITEMS, ...extra });
}

test("the item list in Chinese has no English left, with every category named from the dictionary", async () => {
  signedInAsSenior("08:40", realRoutes());
  const { container } = renderAt("/senior/items", ZH);
  expect(await screen.findByRole("heading", { name: "申请物资" })).toBeInTheDocument();
  const list = within(await main().findByRole("list", { name: "物资" })).getAllByRole("button");
  expect(list.map((r) => r.querySelector(".pick-title")?.textContent)).toEqual([
    "成人纸尿片（包）",
    "食用油（2 升）",
    "白米（5 公斤）",
    "奶粉（罐）",
    "湿纸巾（包）",
    "电风扇",
    "电热水壶",
    "罐头食品（罐）",
  ]);
  expect(list[0]).toHaveTextContent("这个月您还可以申请 2 件");
  expect(list[6]).toHaveTextContent("这个月您的份额已领完");
  expect(list[7]).toHaveTextContent("现在没有库存。您可以排队等候");
  expect(main().getByText("这些是大家捐给中心的物资，您可以申请")).toBeInTheDocument();
  expectNoEnglish(container, NAMES);
});

test("a category the dictionary does not know shows the server's name", async () => {
  signedInAsSenior("08:40", itemRoutes({ "GET /api/me/items": [
    { category: "walking_frame", name: "Walking frame", in_stock: true, allowance_left: 1 },
    { category: "oil", name: "Cooking oil (2 L)", in_stock: true, allowance_left: 1 },
  ] }));
  renderAt("/senior/items", ZH);
  const list = within(await main().findByRole("list", { name: "物资" })).getAllByRole("button");
  expect(list.map((r) => r.querySelector(".pick-title")?.textContent)).toEqual(["Walking frame", "食用油（2 升）"]);
  await userEvent.click(list[0]);
  expect(await main().findByText("Walking frame")).toBeInTheDocument();
});

test("a known category shows the server's English name in English", async () => {
  signedInAsSenior("08:40", realRoutes());
  renderAt("/senior/items");
  const list = within(await main().findByRole("list", { name: "Items" })).getAllByRole("button");
  expect(list.map((r) => r.querySelector(".pick-title")?.textContent)).toEqual([
    "Adult diapers (pack)",
    "Cooking oil (2 L)",
    "Rice (5 kg bag)",
    "Milk powder (tin)",
    "Wet wipes (pack)",
    "Fan",
    "Electric kettle",
    "Canned food (can)",
  ]);
});

test("the request step and the outcome in Chinese have no English left", async () => {
  signedInAsSenior(
    "08:40",
    realRoutes({
      "POST /api/me/item-requests": reply(201, { id: 3, category: "adult_diapers", name: "成人纸尿片（包）", qty: 2, delivery: "collect", status: "allocated", created_at: sgt("08:45") }),
    }),
  );
  const { container } = renderAt("/senior/items", ZH);
  await userEvent.click((await zhRows())[0]);
  expect(await main().findByRole("heading", { name: "请核对您的申请" })).toBeInTheDocument();
  expect(main().getByText("要几件？")).toBeInTheDocument();
  expect(main().getByRole("button", { name: "少一件" })).toBeInTheDocument();
  expect(main().getByRole("button", { name: "多一件" })).toBeInTheDocument();
  expect(main().getByText("您想怎么领取？")).toBeInTheDocument();
  expect(main().getByLabelText("送到我家")).toBeChecked();
  expectNoEnglish(container, NAMES);

  await userEvent.click(main().getByRole("button", { name: "多一件" }));
  await userEvent.click(main().getByLabelText("我去中心自取"));
  await userEvent.click(main().getByRole("button", { name: "申请这项" }));
  expect(await main().findByText(whole("您申请了 2 件成人纸尿片（包）"))).toBeInTheDocument();
  expect(main().getByText("已备好，可到中心自取")).toBeInTheDocument();
  expect(main().getByRole("link", { name: "返回今日安排" })).toBeInTheDocument();
  expectNoEnglish(container, NAMES);
});

test("a queued request and one for a single item in Chinese have no English left", async () => {
  signedInAsSenior(
    "08:40",
    realRoutes({
      "POST /api/me/item-requests": reply(201, { id: 3, category: "oil", name: "食用油（2 升）", qty: 1, delivery: "deliver", status: "queued", created_at: sgt("08:45") }),
    }),
  );
  const { container } = renderAt("/senior/items", ZH);
  await userEvent.click((await zhRows())[1]);
  await userEvent.click(await main().findByRole("button", { name: "申请这项" }));
  expect(await main().findByText(whole("您申请了食用油（2 升）"))).toBeInTheDocument();
  expect(main().getByText("现在没有库存。您已在排队等候")).toBeInTheDocument();
  expectNoEnglish(container, NAMES);
});

test("a request over the monthly limit, and items that cannot be loaded, are said in Chinese", async () => {
  signedInAsSenior("08:40", realRoutes({ "POST /api/me/item-requests": reply(422, { error: "over_monthly_limit", message: "x" }) }));
  const first = renderAt("/senior/items", ZH);
  await userEvent.click((await zhRows())[1]);
  await userEvent.click(await main().findByRole("button", { name: "申请这项" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("这个月您已领完这项物资的份额");
  expectNoEnglish(first.container, NAMES);
  first.unmount();

  signedInAsSenior("08:40", realRoutes({ "POST /api/me/item-requests": reply(500, { error: "server_error", message: "x" }) }));
  const second = renderAt("/senior/items", ZH);
  await userEvent.click((await zhRows())[1]);
  await userEvent.click(await main().findByRole("button", { name: "申请这项" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("没能提交您的申请。请再试一次");
  second.unmount();

  signedInAsSenior("08:40", { "GET /api/me/items": reply(500, { error: "server_error", message: "boom" }) });
  const third = renderAt("/senior/items", ZH);
  expect(await screen.findByRole("alert")).toHaveTextContent("现在无法加载物资。请过一分钟再试");
  expect(main().getByRole("button", { name: "再试一次" })).toBeInTheDocument();
  expectNoEnglish(third.container, NAMES);
});

test("no items listed, in Chinese, has no English left", async () => {
  signedInAsSenior("08:40", itemRoutes({ "GET /api/me/items": [] }));
  const { container } = renderAt("/senior/items", ZH);
  expect(await main().findByText("还没有列出物资")).toBeInTheDocument();
  expectNoEnglish(container, NAMES);
});

// --- Task 9: a picture per category -------------------------------------------------------------------------------

test("a category row shows its picture and an unknown category shows the box", async () => {
  signedInAsSenior(
    "08:40",
    itemRoutes({
      "GET /api/me/items": [...REAL_ITEMS, { category: "walking_frame", name: "Walking frame", in_stock: true, allowance_left: 1 }],
    }),
  );
  renderAt("/senior/items");
  const list = within(await main().findByRole("list", { name: "Items" })).getAllByRole("button");
  const shown = list.map((row) => {
    const picture = row.querySelector("svg.picture");
    return [row.querySelector(".pick-title")?.textContent, picture?.getAttribute("data-picture"), picture?.getAttribute("aria-hidden")];
  });
  expect(shown).toEqual([
    ["Adult diapers (pack)", "adult_diapers", "true"],
    ["Cooking oil (2 L)", "oil", "true"],
    ["Rice (5 kg bag)", "rice", "true"],
    ["Milk powder (tin)", "milk_powder", "true"],
    ["Wet wipes (pack)", "wet_wipes", "true"],
    ["Fan", "fan", "true"],
    ["Walking frame", "box", "true"],
    ["Electric kettle", "kettle", "true"],
    ["Canned food (can)", "canned", "true"],
  ]);
  // The picture says nothing to a screen reader: each row is named by its words.
  expect(main().getByRole("button", { name: /^Rice \(5 kg bag\)\s*You can ask for 3 more this month$/ })).toBeInTheDocument();
});

test("the confirm step shows the chosen category's picture beside its name", async () => {
  signedInAsSenior("08:40", itemRoutes({ "GET /api/me/items": REAL_ITEMS }));
  renderAt("/senior/items");
  await userEvent.click(await main().findByRole("button", { name: /^Rice/ }));
  const confirm = (await main().findByRole("heading", { name: "Check your request" })).closest("section")!;
  expect(confirm.querySelector("svg.picture")).toHaveAttribute("data-picture", "rice");
});
