import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { DietWarning, DishTag, StallOut } from "../../api/types";
import { expectNoEnglish, whole } from "../../test/chinese";
import { reply, requestsTo } from "../../test/mockApi";
import { EMPTY_DAY, mealOptions, renderAt, sgt, signedInAsSenior } from "../../test/senior";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const STALLS: StallOut[] = [
  {
    id: "redhill-85-s1",
    name: "Redhill Fishball Noodles",
    dishes: [
      {
        id: "redhill-85-s1-d1",
        name: "Fishball noodle soup",
        price_cents: 400,
        tags: ["less_oil_salt", "soft"],
        diet_warnings: [],
      },
      {
        id: "redhill-85-s1-d2",
        name: "Beef ball kway teow soup",
        price_cents: 500,
        tags: ["beef", "soft"],
        diet_warnings: ["has_beef", "not_less_oil_salt"],
      },
      {
        id: "redhill-85-s1-d3",
        name: "Minced pork mee pok",
        price_cents: 420,
        tags: ["pork"],
        diet_warnings: ["not_soft", "fried" as DietWarning],
      },
      {
        id: "redhill-85-s1-d4",
        name: "Halal fish soup",
        price_cents: 450,
        tags: ["soft", "halal" as DishTag],
        diet_warnings: [],
      },
    ],
  },
  { id: "redhill-85-s2", name: "Auntie Mei Kueh", dishes: [] },
];

const ORDER = {
  id: 7,
  day: "2026-12-01",
  meal: "lunch",
  centre_id: "redhill-85",
  centre_name: "Redhill Food Centre",
  stall_name: "Redhill Fishball Noodles",
  dish_id: "redhill-85-s1-d1",
  dish_name: "Fishball noodle soup",
  price_cents: 400,
  tags: ["less_oil_salt", "soft"],
  status: "placed",
  window_start: sgt("12:00"),
  window_end: sgt("13:00"),
};

function mealRoutes(extra: Record<string, unknown> = {}) {
  return {
    "GET /api/me/meal-options/redhill-85/stalls": STALLS,
    "GET /api/me/meal-options/redhill-79/stalls": [],
    "GET /api/me/today": { ...EMPTY_DAY, checked_in_at: sgt("08:31") },
    ...extra,
  };
}

function main() {
  return within(screen.getByRole("main"));
}

async function pick(name: string | RegExp) {
  await userEvent.click(await main().findByRole("button", { name }));
}

/** Centre → stall → dish, landing on the confirm step. */
async function chooseFishballSoup() {
  await pick(/Redhill Food Centre/);
  await pick(/Redhill Fishball Noodles/);
  await pick(/Fishball noodle soup/);
}

test("step 1 lists the three nearest centres with distance in metres, and the credit left", async () => {
  signedInAsSenior("08:40", mealRoutes());
  renderAt("/senior/meal?meal=lunch");

  expect(await screen.findByRole("heading", { name: "Order lunch" })).toBeInTheDocument();
  expect(await main().findByText("You have $21.50 left this week")).toBeInTheDocument();
  const rows = within(main().getByRole("list", { name: "Food centres" })).getAllByRole("button");
  expect(rows).toHaveLength(3);
  expect(rows[0]).toHaveTextContent("Redhill Food Centre");
  expect(rows[0]).toHaveTextContent("80 m away");
  expect(rows[1]).toHaveTextContent("150 m away");
  expect(main().getByRole("button", { name: "Back" })).toBeInTheDocument();
});

test("step 2 lists the stalls and step 3 the dishes with price and tags in words", async () => {
  signedInAsSenior("08:40", mealRoutes());
  renderAt("/senior/meal?meal=lunch");
  await pick(/Redhill Food Centre/);

  const stalls = within(await main().findByRole("list", { name: "Stalls" })).getAllByRole("button");
  expect(stalls).toHaveLength(2);
  expect(stalls[0]).toHaveTextContent("Redhill Fishball Noodles");
  expect(stalls[1]).toHaveTextContent("Auntie Mei Kueh");
  expect(main().getByText("You have $21.50 left this week")).toBeInTheDocument();

  await pick(/Redhill Fishball Noodles/);
  const dishes = within(await main().findByRole("list", { name: "Dishes" })).getAllByRole("button");
  expect(dishes).toHaveLength(4);
  expect(dishes[0]).toHaveTextContent("Fishball noodle soup");
  expect(dishes[0]).toHaveTextContent("$4.00");
  expect(dishes[0]).toHaveTextContent("Less oil and salt");
  expect(dishes[0]).toHaveTextContent("Soft");
  expect(dishes[1]).toHaveTextContent("Has beef");
  expect(dishes[2]).toHaveTextContent("Has pork");
  expect(main().getByText("You have $21.50 left this week")).toBeInTheDocument();
});

test("the confirm step shows dish, stall, price and arrival, and ordering returns home", async () => {
  const fetchMock = signedInAsSenior("08:40", mealRoutes({ "POST /api/me/meals": reply(201, ORDER) }));
  renderAt("/senior/meal?meal=lunch");
  await chooseFishballSoup();

  const confirm = within(await main().findByRole("region", { name: "Check your order" }));
  expect(confirm.getByText("Fishball noodle soup")).toBeInTheDocument();
  expect(confirm.getByText("From Redhill Fishball Noodles, Redhill Food Centre")).toBeInTheDocument();
  expect(confirm.getByText("$4.00")).toBeInTheDocument();
  expect(confirm.getByText("Arrives between 12:00 and 13:00")).toBeInTheDocument();
  expect(main().getByRole("button", { name: "Choose another" })).not.toHaveClass("btn-primary");

  await userEvent.click(main().getByRole("button", { name: "Order this lunch" }));
  expect(requestsTo(fetchMock, "POST /api/me/meals")).toEqual([{ dish_id: "redhill-85-s1-d1", meal: "lunch" }]);
  expect(await screen.findByRole("heading", { name: /Tan Ah Mei/ })).toBeInTheDocument();
  expect(window.location.pathname).toBe("/senior");
});

test("dinner says dinner on the title, the button and the arrival time", async () => {
  signedInAsSenior("12:40", mealRoutes());
  renderAt("/senior/meal?meal=dinner");
  expect(await screen.findByRole("heading", { name: "Order dinner" })).toBeInTheDocument();
  await chooseFishballSoup();
  expect(await main().findByText("Arrives between 18:00 and 19:00")).toBeInTheDocument();
  expect(main().getByRole("button", { name: "Order this dinner" })).toBeInTheDocument();
});

test("Back goes one step back on every step, and home from the first", async () => {
  signedInAsSenior("08:40", mealRoutes());
  renderAt("/senior/meal?meal=lunch");
  await chooseFishballSoup();
  await main().findByRole("region", { name: "Check your order" });

  await userEvent.click(main().getByRole("button", { name: "Back" }));
  expect(await main().findByRole("list", { name: "Dishes" })).toBeInTheDocument();
  await userEvent.click(main().getByRole("button", { name: "Back" }));
  expect(await main().findByRole("list", { name: "Stalls" })).toBeInTheDocument();
  await userEvent.click(main().getByRole("button", { name: "Back" }));
  expect(await main().findByRole("list", { name: "Food centres" })).toBeInTheDocument();
  await userEvent.click(main().getByRole("button", { name: "Back" }));
  expect(await screen.findByRole("heading", { name: /Tan Ah Mei/ })).toBeInTheDocument();
  expect(window.location.pathname).toBe("/senior");
});

test("'Choose another' starts again from the centres", async () => {
  signedInAsSenior("08:40", mealRoutes());
  renderAt("/senior/meal?meal=lunch");
  await chooseFishballSoup();
  await userEvent.click(await main().findByRole("button", { name: "Choose another" }));
  expect(await main().findByRole("list", { name: "Food centres" })).toBeInTheDocument();
});

test("a centre with no stalls says so and keeps the way back", async () => {
  signedInAsSenior("08:40", mealRoutes());
  renderAt("/senior/meal?meal=lunch");
  await pick(/Redhill Market/);
  expect(await main().findByText("No stalls listed here yet")).toBeInTheDocument();
  await userEvent.click(main().getByRole("button", { name: "Back" }));
  expect(await main().findByRole("list", { name: "Food centres" })).toBeInTheDocument();
});

test.each([
  ["lunch", reply(422, { error: "order_closed", message: "x" }), "Lunch orders close at 10:30"],
  ["dinner", reply(422, { error: "order_closed", message: "x" }), "Dinner orders close at 15:30"],
  ["lunch", reply(422, { error: "credit_exceeded", message: "x" }), "This costs more than you have left this week"],
  ["lunch", reply(409, { error: "already_ordered", message: "x" }), "You have already ordered lunch today"],
  ["dinner", reply(409, { error: "already_ordered", message: "x" }), "You have already ordered dinner today"],
  [
    "lunch",
    reply(502, { error: "hawker_directory_unavailable", message: "x" }),
    "We cannot reach the food stalls right now. Please try again in a few minutes",
  ],
])("ordering %s refused with %o says it plainly", async (meal, refusal, message) => {
  signedInAsSenior("08:40", mealRoutes({ "POST /api/me/meals": refusal }));
  renderAt(`/senior/meal?meal=${meal}`);
  await chooseFishballSoup();
  await userEvent.click(await main().findByRole("button", { name: `Order this ${meal}` }));
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(window.location.pathname).toBe("/senior/meal");
});

test("the food stalls cannot be reached when the page opens", async () => {
  signedInAsSenior("08:40", {
    ...mealRoutes(),
    "GET /api/me/meal-options?meal=lunch": reply(502, { error: "hawker_directory_unavailable", message: "x" }),
  });
  renderAt("/senior/meal?meal=lunch");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "We cannot reach the food stalls right now. Please try again in a few minutes",
  );
  expect(main().getByRole("button", { name: "Back" })).toBeInTheDocument();
});

test("an unknown dish tag is left out rather than shown as a code", async () => {
  signedInAsSenior("08:40", mealRoutes());
  renderAt("/senior/meal?meal=lunch");
  await pick(/Redhill Food Centre/);
  await pick(/Redhill Fishball Noodles/);
  const row = (await main().findByRole("button", { name: /Halal fish soup/ })) as HTMLElement;
  expect(row).toHaveTextContent("Soft");
  expect(row).not.toHaveTextContent("halal");
});

test("each new step takes the focus to its heading", async () => {
  signedInAsSenior("08:40", mealRoutes());
  renderAt("/senior/meal?meal=lunch");
  await pick(/Redhill Food Centre/);
  await waitFor(() => expect(main().getByRole("heading", { name: "Choose a stall" })).toHaveFocus());
  await pick(/Redhill Fishball Noodles/);
  await waitFor(() => expect(main().getByRole("heading", { name: "Choose your lunch" })).toHaveFocus());
  await pick(/Fishball noodle soup/);
  await waitFor(() => expect(main().getByRole("heading", { name: "Check your order" })).toHaveFocus());
  await userEvent.click(main().getByRole("button", { name: "Back" }));
  await waitFor(() => expect(main().getByRole("heading", { name: "Choose your lunch" })).toHaveFocus());
});

test("a double tap on 'Order this lunch' orders once", async () => {
  const fetchMock = signedInAsSenior("08:40", mealRoutes({ "POST /api/me/meals": reply(201, ORDER) }));
  renderAt("/senior/meal?meal=lunch");
  await chooseFishballSoup();
  const order = await main().findByRole("button", { name: "Order this lunch" });
  fireEvent.click(order);
  fireEvent.click(order);
  await waitFor(() => expect(window.location.pathname).toBe("/senior"));
  expect(requestsTo(fetchMock, "POST /api/me/meals")).toHaveLength(1);
});

// --- diet warnings ------------------------------------------------------------------------------------------------

async function toDishes() {
  await pick(/Redhill Food Centre/);
  await pick(/Redhill Fishball Noodles/);
  return within(main().getByRole("list", { name: "Dishes" }));
}

test("a dish that clashes with the senior's diet notes says so under its name, in words", async () => {
  signedInAsSenior("08:40", mealRoutes());
  renderAt("/senior/meal?meal=lunch");
  const dishes = await toDishes();
  const beef = dishes.getByRole("button", { name: /Beef ball kway teow soup/ });
  const lines = within(beef)
    .getAllByRole("listitem")
    .map((li) => li.textContent);
  expect(lines).toEqual(["Has beef. Your notes say no beef", "Not less oil and salt"]);
  expect(within(beef).getByRole("list")).toHaveClass("diet-warnings");
  // An unknown code is left out, never shown as a code.
  const pork = dishes.getByRole("button", { name: /Minced pork mee pok/ });
  expect(within(pork).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Not soft food"]);
  expect(pork).not.toHaveTextContent("fried");
  // A dish with nothing to warn about has no warning list.
  expect(within(dishes.getByRole("button", { name: /Fishball noodle soup/ })).queryByRole("list")).toBeNull();
});

test("each warning has its own words", async () => {
  const words: [DietWarning, string][] = [
    ["has_beef", "Has beef. Your notes say no beef"],
    ["has_pork", "Has pork. Your notes say no pork"],
    ["not_soft", "Not soft food"],
    ["not_less_oil_salt", "Not less oil and salt"],
  ];
  const dish = STALLS[0].dishes[0];
  signedInAsSenior(
    "08:40",
    mealRoutes({
      "GET /api/me/meal-options/redhill-85/stalls": [
        { ...STALLS[0], dishes: [{ ...dish, diet_warnings: words.map(([code]) => code) }] },
      ],
    }),
  );
  renderAt("/senior/meal?meal=lunch");
  const dishes = await toDishes();
  const row = dishes.getByRole("button", { name: /Fishball noodle soup/ });
  expect(within(row).getAllByRole("listitem").map((li) => li.textContent)).toEqual(words.map(([, w]) => w));
});

test("the confirm step repeats the warning above the order button, which stays the one primary and enabled", async () => {
  const fetchMock = signedInAsSenior("08:40", mealRoutes({ "POST /api/me/meals": reply(201, ORDER) }));
  renderAt("/senior/meal?meal=lunch");
  await toDishes();
  await pick(/Beef ball kway teow soup/);
  const note = await main().findByRole("group", { name: "About your diet notes" });
  expect(within(note).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
    "Has beef. Your notes say no beef",
    "Not less oil and salt",
  ]);
  expect(note).toHaveTextContent("You can still order it");
  const button = main().getByRole("button", { name: "Order this lunch" });
  expect(button).toBeEnabled();
  expect(note.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(main().getAllByRole("button").filter((b) => b.classList.contains("btn-primary"))).toEqual([button]);
  await userEvent.click(button);
  await waitFor(() =>
    expect(requestsTo(fetchMock, "POST /api/me/meals")).toEqual([{ dish_id: "redhill-85-s1-d2", meal: "lunch" }]),
  );
});

test("the confirm step of a dish without a warning has no diet note", async () => {
  signedInAsSenior("08:40", mealRoutes());
  renderAt("/senior/meal?meal=lunch");
  await chooseFishballSoup();
  await main().findByRole("button", { name: "Order this lunch" });
  expect(main().queryByRole("group", { name: "About your diet notes" })).not.toBeInTheDocument();
  expect(main().queryByText("You can still order it")).not.toBeInTheDocument();
});

test("tags show in one fixed order on the dish list and the confirm step", async () => {
  signedInAsSenior("08:40", mealRoutes());
  renderAt("/senior/meal?meal=lunch");
  const dishes = await toDishes();
  const words = (row: HTMLElement) => [...row.querySelectorAll(".tag")].map((t) => t.textContent);
  // The server sends ["less_oil_salt", "soft"] and ["beef", "soft"]; both read Soft first.
  expect(words(dishes.getByRole("button", { name: /Fishball noodle soup/ }))).toEqual(["Soft", "Less oil and salt"]);
  expect(words(dishes.getByRole("button", { name: /Beef ball kway teow soup/ }))).toEqual(["Soft", "Has beef"]);
  await pick(/Fishball noodle soup/);
  await main().findByRole("button", { name: "Order this lunch" });
  expect(words(main().getByRole("heading", { name: "Check your order" }).closest("section")!)).toEqual([
    "Soft",
    "Less oil and salt",
  ]);
});

// Task 16 (S2, W1): the first step takes the focus when it opens from the home; ordering returns home and the focus
// goes to the line under Today that says the order is placed.
test("opening the meal step from the home puts the focus on 'Choose a food centre'", async () => {
  signedInAsSenior("08:40", mealRoutes());
  renderAt("/senior");
  await userEvent.click(await main().findByRole("link", { name: "Order lunch" }));
  await waitFor(() => expect(main().getByRole("heading", { name: "Choose a food centre" })).toHaveFocus());
});

test("ordering returns home, where a status line under Today says what was ordered and takes the focus", async () => {
  signedInAsSenior("08:40", mealRoutes({ "POST /api/me/meals": reply(201, ORDER) }));
  renderAt("/senior/meal?meal=lunch");
  await chooseFishballSoup();
  await userEvent.click(await main().findByRole("button", { name: "Order this lunch" }));
  const today = within(await main().findByRole("region", { name: "Today" }));
  const line = await today.findByRole("status");
  expect(line).toHaveTextContent("Lunch ordered: Fishball noodle soup");
  expect(line).toHaveAttribute("tabindex", "-1");
  await waitFor(() => expect(line).toHaveFocus());
});

test("ordering dinner says so the same way", async () => {
  signedInAsSenior("08:40", mealRoutes({ "POST /api/me/meals": reply(201, { ...ORDER, meal: "dinner" }) }));
  renderAt("/senior/meal?meal=dinner");
  await chooseFishballSoup();
  await userEvent.click(await main().findByRole("button", { name: "Order this dinner" }));
  const line = await within(await main().findByRole("region", { name: "Today" })).findByRole("status");
  expect(line).toHaveTextContent("Dinner ordered: Fishball noodle soup");
  await waitFor(() => expect(line).toHaveFocus());
});

// --- in Chinese ---------------------------------------------------------------------------------------------------

const ZH = { lang: "zh" } as const;
// The hawker centre's name, a person's name: shown as they are.
const NAMES = ["Redhill Food Centre", "Redhill Market", "Bukit Merah View Food Centre", "Tan Ah Mei"];

const STALLS_ZH: StallOut[] = [
  {
    id: "redhill-85-s1",
    name: "Redhill Fishball Noodles",
    name_zh: "红山鱼丸面",
    dishes: [
      {
        id: "redhill-85-s1-d1",
        name: "Fishball noodle soup",
        name_zh: "鱼丸汤面",
        price_cents: 400,
        tags: ["less_oil_salt", "soft"],
        diet_warnings: [],
      },
      {
        id: "redhill-85-s1-d2",
        name: "Beef ball kway teow soup",
        name_zh: "牛肉丸粿条汤",
        price_cents: 500,
        tags: ["beef", "soft"],
        diet_warnings: ["has_beef", "not_less_oil_salt"],
      },
      {
        id: "redhill-85-s1-d3",
        name: "Minced pork mee pok",
        name_zh: null,
        price_cents: 420,
        tags: ["pork"],
        diet_warnings: ["not_soft", "has_pork"],
      },
    ],
  },
  { id: "redhill-85-s2", name: "Auntie Mei Kueh", name_zh: "梅姨糕点", dishes: [] },
];

function zhRoutes(extra: Record<string, unknown> = {}) {
  return mealRoutes({ "GET /api/me/meal-options/redhill-85/stalls": STALLS_ZH, ...extra });
}

test("the centres step in Chinese has no English left", async () => {
  signedInAsSenior("08:40", zhRoutes());
  const { container } = renderAt("/senior/meal?meal=lunch", ZH);
  expect(await screen.findByRole("heading", { name: "订午餐" })).toBeInTheDocument();
  expect(await main().findByText("您本周的餐费额度还剩 $21.50")).toBeInTheDocument();
  expect(main().getByRole("heading", { name: "选择小贩中心" })).toBeInTheDocument();
  expect(main().getByText(whole("距离 80 米"))).toBeInTheDocument();
  expect(main().getByRole("button", { name: "返回" })).toBeInTheDocument();
  expectNoEnglish(container, NAMES);
});

test("the stalls and dishes steps in Chinese have no English left, with names, tags and warnings in Chinese", async () => {
  signedInAsSenior("08:40", zhRoutes());
  const { container } = renderAt("/senior/meal?meal=lunch", ZH);
  await pick(/Redhill Food Centre/);
  expect(await main().findByRole("heading", { name: "选择摊位" })).toBeInTheDocument();
  expect(main().getByText("在 Redhill Food Centre")).toBeInTheDocument();
  const stalls = within(main().getByRole("list", { name: "摊位" })).getAllByRole("button");
  expect(stalls[0]).toHaveTextContent("红山鱼丸面");
  expect(stalls[0]).toHaveTextContent("3 道餐点");
  expect(stalls[1]).toHaveTextContent("梅姨糕点");
  expectNoEnglish(container, NAMES);

  await pick(/红山鱼丸面/);
  expect(await main().findByRole("heading", { name: "选择您的午餐" })).toBeInTheDocument();
  const dishes = within(main().getByRole("list", { name: "餐点" })).getAllByRole("button");
  expect(dishes[0]).toHaveTextContent("鱼丸汤面");
  expect(dishes[0]).toHaveTextContent("少油少盐");
  expect(dishes[0]).toHaveTextContent("软食");
  expect(dishes[1]).toHaveTextContent("含牛肉");
  expect(dishes[1]).toHaveTextContent("含牛肉。您的备注写了不吃牛肉");
  expect(dishes[1]).toHaveTextContent("不是少油少盐");
  expect(dishes[2]).toHaveTextContent("含猪肉。您的备注写了不吃猪肉");
  expect(dishes[2]).toHaveTextContent("不是软食");
  expectNoEnglish(container, [...NAMES, "Minced pork mee pok"]); // a dish with no Chinese name keeps its English one
});

test("the empty steps in Chinese have no English left", async () => {
  signedInAsSenior("08:40", zhRoutes({ "GET /api/me/meal-options/redhill-79/stalls": [] }));
  const { container } = renderAt("/senior/meal?meal=lunch", ZH);
  await pick(/Redhill Market/);
  expect(await main().findByText("这里还没有列出摊位")).toBeInTheDocument();
  expectNoEnglish(container, NAMES);
});

test("the confirm step in Chinese has no English left, with a diet warning and the way to order anyway", async () => {
  signedInAsSenior("08:40", zhRoutes({ "POST /api/me/meals": reply(201, ORDER) }));
  const { container } = renderAt("/senior/meal?meal=lunch", ZH);
  await pick(/Redhill Food Centre/);
  await pick(/红山鱼丸面/);
  await pick(/牛肉丸粿条汤/);
  const confirm = within(await main().findByRole("region", { name: "请核对您的订单" }));
  expect(confirm.getByText("牛肉丸粿条汤")).toBeInTheDocument();
  expect(confirm.getByText("来自红山鱼丸面，Redhill Food Centre")).toBeInTheDocument();
  expect(confirm.getByText("预计 12:00 至 13:00 送达")).toBeInTheDocument();
  expect(main().getByRole("group", { name: "关于您的饮食备注" })).toBeInTheDocument();
  expect(main().getByText("您仍可以订这道餐点")).toBeInTheDocument();
  expect(main().getByRole("button", { name: "订这份午餐" })).toBeInTheDocument();
  expect(main().getByRole("button", { name: "重新选择" })).toBeInTheDocument();
  expectNoEnglish(container, NAMES);
});

test.each([
  ["order_closed", 409, "午餐 10:30 截止订餐"],
  ["credit_exceeded", 409, "这超出了您本周剩余的餐费额度"],
  ["already_ordered", 409, "您今天已经订过午餐了"],
  ["centre_not_nearby", 422, "请选择您附近的小贩中心"],
  ["server_error", 500, "没能提交您的订单。请再试一次"],
])("an order the server refuses (%s) is said in Chinese", async (code, status, words) => {
  signedInAsSenior("08:40", zhRoutes({ "POST /api/me/meals": reply(status, { error: code, message: "refused" }) }));
  const { container } = renderAt("/senior/meal?meal=lunch", ZH);
  await pick(/Redhill Food Centre/);
  await pick(/红山鱼丸面/);
  await pick(/鱼丸汤面/);
  await userEvent.click(await main().findByRole("button", { name: "订这份午餐" }));
  expect(await main().findByRole("alert")).toHaveTextContent(words);
  expectNoEnglish(container, NAMES);
});

test("a credit used up, and food stalls that cannot be reached, are said in Chinese", async () => {
  signedInAsSenior("08:40", zhRoutes({ "GET /api/me/meal-options?meal=lunch": { ...mealOptions("lunch", 0) } }));
  const first = renderAt("/senior/meal?meal=lunch", ZH);
  expect(await main().findByText("您本周的餐费额度还剩 $0.00")).toBeInTheDocument();
  expectNoEnglish(first.container, NAMES);
  first.unmount();

  signedInAsSenior("08:40", zhRoutes({ "GET /api/me/meal-options/redhill-85/stalls": reply(502, { error: "hawker_directory_unavailable", message: "x" }) }));
  const second = renderAt("/senior/meal?meal=lunch", ZH);
  await pick(/Redhill Food Centre/);
  expect(await main().findByRole("alert")).toHaveTextContent("现在无法联系摊位。请过几分钟再试");
  expectNoEnglish(second.container, NAMES);
  second.unmount();

  signedInAsSenior("08:40", zhRoutes({ "GET /api/me/meal-options?meal=lunch": reply(500, { error: "server_error", message: "x" }) }));
  const third = renderAt("/senior/meal?meal=lunch", ZH);
  expect(await main().findByRole("alert")).toHaveTextContent("现在无法加载摊位。请再试一次");
  expectNoEnglish(third.container, NAMES);
});

test("a dish shows its Chinese name in Chinese and its English name in English", async () => {
  signedInAsSenior("08:40", zhRoutes());
  const zh = renderAt("/senior/meal?meal=lunch", ZH);
  await pick(/Redhill Food Centre/);
  expect(await main().findByRole("button", { name: /红山鱼丸面/ })).toBeInTheDocument();
  expect(main().queryByText("Redhill Fishball Noodles")).not.toBeInTheDocument();
  await pick(/红山鱼丸面/);
  expect(await main().findByRole("button", { name: /鱼丸汤面/ })).toBeInTheDocument();
  expect(main().queryByText("Fishball noodle soup")).not.toBeInTheDocument();
  zh.unmount();

  signedInAsSenior("08:40", zhRoutes());
  renderAt("/senior/meal?meal=lunch");
  await pick(/Redhill Food Centre/);
  await pick(/Redhill Fishball Noodles/);
  expect(await main().findByRole("button", { name: /Fishball noodle soup/ })).toBeInTheDocument();
  expect(main().queryByText("鱼丸汤面")).not.toBeInTheDocument();
});

test("ordering in Chinese tells the home the dish by its Chinese name", async () => {
  signedInAsSenior(
    "08:40",
    zhRoutes({ "POST /api/me/meals": reply(201, { ...ORDER, dish_name_zh: "鱼丸汤面", stall_name_zh: "红山鱼丸面" }) }),
  );
  renderAt("/senior/meal?meal=lunch", ZH);
  await pick(/Redhill Food Centre/);
  await pick(/红山鱼丸面/);
  await pick(/鱼丸汤面/);
  await userEvent.click(await main().findByRole("button", { name: "订这份午餐" }));
  expect(await screen.findByText("已订午餐：鱼丸汤面")).toBeInTheDocument();
});

test("the note after ordering follows a switch of language on the home page", async () => {
  signedInAsSenior(
    "08:40",
    zhRoutes({
      "POST /api/me/meals": reply(201, { ...ORDER, dish_name_zh: "鱼丸汤面", stall_name_zh: "红山鱼丸面" }),
      "PATCH /api/auth/me": reply(200, { id: 114, name: "Tan Ah Mei", role: "senior", centre_id: 6, language: "en" }),
    }),
  );
  renderAt("/senior/meal?meal=lunch", ZH);
  await pick(/Redhill Food Centre/);
  await pick(/红山鱼丸面/);
  await pick(/鱼丸汤面/);
  await userEvent.click(await main().findByRole("button", { name: "订这份午餐" }));
  expect(await screen.findByText("已订午餐：鱼丸汤面")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Switch to English" }));
  expect(await screen.findByText("Lunch ordered: Fishball noodle soup")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "切换到中文" }));
  expect(await screen.findByText("已订午餐：鱼丸汤面")).toBeInTheDocument();
});
