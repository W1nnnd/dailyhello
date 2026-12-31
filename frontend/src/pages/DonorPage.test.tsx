import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { DonorPledgeOut, ItemCategoryOut } from "../api/types";
import { renderAt, signedInAs } from "../test/app";
import { testUser } from "../test/users";
import { expectNoEnglish, whole } from "../test/chinese";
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

const DONOR = testUser({ id: 14, name: "Grace Ong", role: "donor", centre_id: 1 });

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

  expect(await f.findByRole("status")).toHaveTextContent("Thank you. Please bring it to the centre on 5 Dec 2026");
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
    "Allocated",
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
  // The clock arrives inside act, so the page's update to it is part of the test (no act warning on a slow machine).
  await act(async () => {
    release(null);
    await new Promise((r) => setTimeout(r, 20));
  });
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

// --- in Chinese ---------------------------------------------------------------------------------------------------

const ZH = { lang: "zh" } as const;
const NAMES = ["Grace Ong"];

async function zhForm() {
  return within(await main().findByRole("form", { name: "捐赠物资" }));
}

test("the donor page in Chinese has no English left: the form with each item, the rules and the choices", async () => {
  donorRoutes();
  const { container } = renderAt("/donor", ZH);
  expect(await main().findByRole("heading", { name: "向中心捐赠" })).toBeInTheDocument();
  const f = await zhForm();
  const item = await f.findByLabelText("物资");
  expect(within(item).getAllByRole("option").map((o) => o.textContent)).toEqual([
    "请选择物资",
    "成人纸尿片（包）",
    "食用油（2 升）",
    "电热水壶",
    "白米（5 公斤）",
  ]);
  expect(f.getByLabelText("数量")).toBeInTheDocument();
  expect(f.getByLabelText("送交日期")).toBeInTheDocument();
  expect(f.getByText(whole("食品在您送交当天，距离到期日至少要有 30 天"))).toBeInTheDocument();
  expect(f.getByRole("button", { name: "认捐这些物资" })).toBeInTheDocument();
  expectNoEnglish(container, NAMES);

  await userEvent.selectOptions(item, "白米（5 公斤）");
  expect(f.getByLabelText("到期日")).toBeInTheDocument();
  await userEvent.selectOptions(item, "电热水壶");
  const condition = f.getByRole("group", { name: "状况" });
  expect(within(condition).getByRole("radio", { name: "全新" })).toBeChecked();
  expect(within(condition).getByRole("radio", { name: "二手" })).toBeInTheDocument();
  expect(f.getByText("我们只接受全新的电器")).toBeInTheDocument();
  expectNoEnglish(container, NAMES);
});

test("the donor page in Chinese has no English left: each message the form can give", async () => {
  const fetchMock = donorRoutes({ "POST /api/pledges": reply(500, { error: "boom", message: "x" }) });
  const { container } = renderAt("/donor", ZH);
  const f = await zhForm();
  await userEvent.click(await f.findByRole("button", { name: "认捐这些物资" }));
  expect(f.getByRole("alert")).toHaveTextContent("请选择物资");
  expectNoEnglish(container, NAMES);

  await userEvent.selectOptions(f.getByLabelText("物资"), "白米（5 公斤）");
  await userEvent.clear(f.getByLabelText("数量"));
  await userEvent.type(f.getByLabelText("数量"), "0");
  await userEvent.click(f.getByRole("button", { name: "认捐这些物资" }));
  expect(f.getByRole("alert")).toHaveTextContent("请填写数量，至少为 1");

  await userEvent.clear(f.getByLabelText("数量"));
  await userEvent.type(f.getByLabelText("数量"), "2");
  fireEvent.change(f.getByLabelText("送交日期"), { target: { value: "" } });
  await userEvent.click(f.getByRole("button", { name: "认捐这些物资" }));
  expect(f.getByRole("alert")).toHaveTextContent("请选择送交日期");

  fireEvent.change(f.getByLabelText("送交日期"), { target: { value: "2026-12-02" } });
  await userEvent.click(f.getByRole("button", { name: "认捐这些物资" }));
  expect(await f.findByRole("alert")).toHaveTextContent("没能保存您的认捐。请再试一次");
  expectNoEnglish(container, NAMES);
  expect(requestsTo(fetchMock, "POST /api/pledges")).toHaveLength(1);
});

test.each([
  ["short_shelf_life", "这种食品离到期日太近。送交当天，它必须至少还有 30 天才到期"],
  ["expiry_required", "请填写到期日"],
  ["appliance_must_be_new", "我们只接受全新的电器"],
  ["drop_off_in_past", "请选择今天或之后的日期"],
])("the donor page in Chinese says the server's %s in Chinese", async (code, text) => {
  donorRoutes({ "POST /api/pledges": reply(422, { error: code, message: "server words" }) });
  const { container } = renderAt("/donor", ZH);
  const f = await zhForm();
  await userEvent.selectOptions(await f.findByLabelText("物资"), "白米（5 公斤）");
  fireEvent.change(f.getByLabelText("送交日期"), { target: { value: "2026-12-02" } });
  await userEvent.click(f.getByRole("button", { name: "认捐这些物资" }));
  expect(await f.findByRole("alert")).toHaveTextContent(text);
  expectNoEnglish(container, NAMES);
});

test("the donor page in Chinese has no English left: a pledge goes through, and the list shows each status", async () => {
  donorRoutes({ "POST /api/pledges": reply(201, { id: 60, category: "rice", qty: 1, drop_off_date: "2026-12-02" }) });
  const { container } = renderAt("/donor", ZH);
  const table = await main().findByRole("table", { name: "我的捐赠" });
  const [head, ...rows] = within(table).getAllByRole("row");
  expect(within(head).getAllByRole("columnheader").map((c) => c.textContent)).toEqual([
    "物资",
    "已认捐",
    "状态",
    "已收到",
    "已分配",
    "库存中",
    "已报废",
  ]);
  const cells = rows.map((r) => within(r).getAllByRole("cell").map((c) => c.querySelector(".cell-value")?.textContent));
  expect(cells.map((c) => [c?.[0], c?.[2]])).toEqual([
    ["电热水壶", "已作废"],
    ["成人纸尿片（包）", "待送交"],
    ["食用油（2 升）", "已收到"],
    ["白米（5 公斤）", "已收到"],
  ]);
  expect(rows[0]).toHaveTextContent("送交日期后 14 天内未送到");
  expect(main().getByText("我们不会显示谁领取了您的物资")).toBeInTheDocument();
  expectNoEnglish(container, NAMES);

  const f = await zhForm();
  await userEvent.selectOptions(f.getByLabelText("物资"), "白米（5 公斤）");
  fireEvent.change(f.getByLabelText("送交日期"), { target: { value: "2026-12-02" } });
  await userEvent.click(f.getByRole("button", { name: "认捐这些物资" }));
  expect(await f.findByRole("status")).toHaveTextContent("谢谢您。请在 2026年12月2日把物资送到中心");
  expectNoEnglish(container, NAMES);
});

test("the donor page in Chinese has no English left: no pledge yet, and loads that fail", async () => {
  donorRoutes({ "GET /api/me/pledges": [] });
  const first = renderAt("/donor", ZH);
  expect(await main().findByText("还没有捐赠记录")).toBeInTheDocument();
  expect(main().getByText("您认捐的物资及其去向会显示在这里")).toBeInTheDocument();
  expectNoEnglish(first.container, NAMES);
  first.unmount();

  donorRoutes({
    "GET /api/item-categories": reply(500, { error: "boom", message: "x" }),
    "GET /api/me/pledges": reply(500, { error: "boom", message: "x" }),
  });
  const second = renderAt("/donor", ZH);
  expect(await main().findByText("现在无法加载物资清单")).toBeInTheDocument();
  expect(await main().findByText("现在无法加载您的捐赠记录。请稍后再试")).toBeInTheDocument();
  expectNoEnglish(second.container, NAMES);
});

// --- Task 10: the band, the pictures of the items -----------------------------------------------------------------

test("each page's title is in its band: the donor's, in the goods tint with the bag", async () => {
  donorRoutes();
  renderAt("/donor");
  const h1 = await main().findByRole("heading", { level: 1, name: "Give to the centre" });
  expect(main().getAllByRole("heading", { level: 1 })).toHaveLength(1);
  const band = h1.closest(".page-band");
  expect(band).toHaveClass("page-band-goods");
  expect(band).toHaveTextContent("Pledge goods, bring them in, and see what became of them");
  expect(band!.querySelector('svg[data-picture="provision-bag"]')).toHaveAttribute("aria-hidden", "true");
  await main().findByRole("table", { name: "My donations" });
});

test("a pledge row shows its category picture", async () => {
  donorRoutes();
  renderAt("/donor");
  const table = await main().findByRole("table", { name: "My donations" });
  const rows = within(table).getAllByRole("row").slice(1);
  const pictures = rows.map((r) => within(r).getAllByRole("cell")[0].querySelector("svg.picture-spot"));
  expect(pictures.map((p) => p?.getAttribute("data-picture"))).toEqual(["kettle", "adult_diapers", "oil", "rice"]);
  for (const p of pictures) expect(p).toHaveAttribute("aria-hidden", "true");
});

test("the pledge form shows the chosen item's picture: a plain carton until one is chosen", async () => {
  donorRoutes();
  renderAt("/donor");
  const f = await form();
  const field = (await f.findByLabelText("Item")).closest(".field")!;
  expect(field.querySelector("svg.picture-spot")).toHaveAttribute("data-picture", "box");
  await choose("Cooking oil (2 L)");
  expect(field.querySelector("svg.picture-spot")).toHaveAttribute("data-picture", "oil");
  await choose("Electric kettle");
  expect(field.querySelector("svg.picture-spot")).toHaveAttribute("data-picture", "kettle");
});

test("no donations yet: the empty state carries a picture, not an icon in a box", async () => {
  donorRoutes({ "GET /api/me/pledges": [] });
  renderAt("/donor");
  const title = await main().findByText("No donations yet");
  expect(title.closest(".empty-state")!.querySelector("svg.picture-spot")).toHaveAttribute("aria-hidden", "true");
});

// --- Task 10, fix round 1: the thanks keeps its date whole ---------------------------------------------------------

test.each([
  ["en", "Thank you. Please bring it to the centre on 5 Dec 2026", "5 Dec 2026", "Pledge these items", "Item", "Adult diapers (pack)"],
  ["zh", "谢谢您。请在 2026年12月5日把物资送到中心", "2026年12月5日", "认捐这些物资", "物资", "成人纸尿片（包）"],
] as const)("the thanks keeps its date whole on one line (%s)", async (lang, words, day, pledge, item, diapers) => {
  donorRoutes({
    "POST /api/pledges": reply(201, { id: 56, category: "adult_diapers", qty: 1, status: "pledged", expiry_date: null, condition: "new", drop_off_date: "2026-12-05" }),
  });
  renderAt("/donor", { lang });
  const f = within(await main().findByRole("form", { name: lang === "en" ? "Give items" : "捐赠物资" }));
  await userEvent.selectOptions(await f.findByLabelText(item), diapers);
  await userEvent.click(f.getByRole("button", { name: pledge }));
  const thanks = await f.findByRole("status");
  expect(thanks).toHaveTextContent(words);
  expect(Array.from(thanks.querySelectorAll(".nobreak")).map((e) => e.textContent)).toContain(day);
});

test("returning to Donations shows the receipt, even if an older read finishes last, and keeps the next pledge", async () => {
  let read = 0;
  let release: () => void;
  const slow = new Promise<void>((resolve) => { release = resolve; });
  const pledge = PLEDGES[2];
  donorRoutes({
    "GET /api/me/pledges": async () => {
      const request = ++read;
      if (request === 2) await slow;
      return request < 3 ? [pledge] : [{ ...pledge, status: "received", received: 10, remaining: 10 }];
    },
  });
  renderAt("/donor");
  const f = await choose("Rice (5 kg bag)");
  setDate(f, "Expiry date", "2027-05-01");
  expect(main().getByText("To drop off")).toBeInTheDocument();

  fireEvent.focus(window);
  fireEvent.focus(window);
  await waitFor(() => expect(main().queryByText("To drop off")).not.toBeInTheDocument());
  await act(async () => release());
  const table = main().getByRole("table", { name: "My donations" });
  expect(within(table).getAllByRole("row")[1]).toHaveTextContent("Received");
  expect(f.getByLabelText("Expiry date")).toHaveValue("2027-05-01");
});
