import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AbsenceOut, CheckinOut, Mood, SeniorTodayOut } from "../../api/types";
import { expectNoEnglish, whole } from "../../test/chinese";
import { reply, requestsTo } from "../../test/mockApi";
import { EMPTY_DAY, renderAt, sgt, signedInAsSenior } from "../../test/senior";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

function checkin(mood: Mood, at = "08:31"): CheckinOut {
  return { id: 1, senior_id: 114, day: "2026-12-01", at: sgt(at), source: "self", mood };
}

/** A day that turns checked-in once the senior has pressed a check-in button. */
function dayThatChecksIn(rest: Partial<SeniorTodayOut> = {}) {
  let checkedInAt: string | null = null;
  let mood: Mood | null = null;
  return {
    "GET /api/me/today": () => ({ ...EMPTY_DAY, ...rest, checked_in_at: checkedInAt, mood }),
    "POST /api/me/checkin": (body: { mood: Mood }) => {
      checkedInAt = sgt("08:31");
      mood = body.mood;
      return reply(201, checkin(body.mood));
    },
  };
}

const CHECKED_IN: SeniorTodayOut = { ...EMPTY_DAY, checked_in_at: sgt("08:31") };

const LUNCH_ORDER = {
  id: 7,
  meal: "lunch",
  dish_name: "Fishball noodle soup",
  stall_name: "Redhill Fishball Noodles",
  window_start: sgt("12:00"),
  window_end: sgt("13:00"),
  status: "placed",
};

function main() {
  return within(screen.getByRole("main"));
}

test("before checking in: a greeting by name and two choices, with 'I'm OK' the one primary action", async () => {
  signedInAsSenior("08:30", { "GET /api/me/today": EMPTY_DAY });
  renderAt("/senior");

  expect(await screen.findByRole("heading", { name: "Good morning, Tan Ah Mei" })).toBeInTheDocument();
  const ok = await main().findByRole("button", { name: "I'm OK" });
  expect(ok).toHaveClass("btn-primary");
  expect(main().getByRole("button", { name: "I don't feel well" })).not.toHaveClass("btn-primary");
  expect(main().getAllByRole("button")).toHaveLength(2);
  expect(main().queryByRole("link", { name: /Order/ })).not.toBeInTheDocument();
});

test("the greeting follows the centre's clock, not the browser's", async () => {
  signedInAsSenior("19:10", { "GET /api/me/today": EMPTY_DAY });
  renderAt("/senior");
  expect(await screen.findByRole("heading", { name: "Good evening, Tan Ah Mei" })).toBeInTheDocument();
});

test("'I'm OK' checks in with mood good and confirms the time, then offers lunch and items", async () => {
  const fetchMock = signedInAsSenior("08:30", dayThatChecksIn());
  renderAt("/senior");
  await userEvent.click(await screen.findByRole("button", { name: "I'm OK" }));

  expect(await screen.findByText("You checked in at 08:31")).toBeInTheDocument();
  expect(requestsTo(fetchMock, "POST /api/me/checkin")).toEqual([{ mood: "good" }]);
  expect(screen.queryByText(/The centre will call you today/)).not.toBeInTheDocument();
  expect(main().getByRole("link", { name: "Order lunch" })).toHaveAttribute("href", "/senior/meal?meal=lunch");
  expect(main().getByRole("link", { name: "Ask for items" })).toHaveAttribute("href", "/senior/items");
  expect(main().queryByRole("button", { name: "I'm OK" })).not.toBeInTheDocument();
});

test("'I don't feel well' checks in with mood not_good and says the centre will call", async () => {
  const fetchMock = signedInAsSenior("08:30", dayThatChecksIn());
  renderAt("/senior");
  await userEvent.click(await screen.findByRole("button", { name: "I don't feel well" }));

  expect(await screen.findByText("You checked in at 08:31")).toBeInTheDocument();
  expect(requestsTo(fetchMock, "POST /api/me/checkin")).toEqual([{ mood: "not_good" }]);
  const status = screen.getByRole("status");
  expect(within(status).getByText("We have told the centre. Someone will call you today")).toBeInTheDocument();
  expect(within(status).getByText("If you need help now, call 995")).toBeInTheDocument();
});

test("a failed check-in says so and keeps both choices", async () => {
  signedInAsSenior("08:30", {
    "GET /api/me/today": EMPTY_DAY,
    "POST /api/me/checkin": reply(500, { error: "server_error", message: "boom" }),
  });
  renderAt("/senior");
  await userEvent.click(await screen.findByRole("button", { name: "I'm OK" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("We could not check you in. Please try again");
  expect(main().getByRole("button", { name: "I'm OK" })).toBeEnabled();
});

test("after lunch orders close, dinner is offered instead", async () => {
  signedInAsSenior("11:00", { "GET /api/me/today": CHECKED_IN });
  renderAt("/senior");
  expect(await main().findByRole("link", { name: "Order dinner" })).toHaveAttribute("href", "/senior/meal?meal=dinner");
  expect(main().queryByRole("link", { name: "Order lunch" })).not.toBeInTheDocument();
});

test("when both meals are closed there is a line and no order button", async () => {
  signedInAsSenior("16:00", { "GET /api/me/today": CHECKED_IN });
  renderAt("/senior");
  expect(await screen.findByText("Meal orders are closed for today")).toBeInTheDocument();
  expect(main().queryByRole("link", { name: /Order/ })).not.toBeInTheDocument();
  expect(main().getByRole("link", { name: "Ask for items" })).toBeInTheDocument();
});

test("lunch already ordered: dinner is offered next", async () => {
  signedInAsSenior("08:40", { "GET /api/me/today": { ...CHECKED_IN, meals: [LUNCH_ORDER] } });
  renderAt("/senior");
  expect(await main().findByRole("link", { name: "Order dinner" })).toBeInTheDocument();
  expect(main().queryByRole("link", { name: "Order lunch" })).not.toBeInTheDocument();
});

test("Today lists the meal, the visit and the goods with what, who and when", async () => {
  signedInAsSenior("08:40", {
    "GET /api/me/today": {
      ...CHECKED_IN,
      meals: [LUNCH_ORDER],
      visits: [{ kind: "visit", window_start: sgt("10:10"), window_end: sgt("12:10"), volunteer_first_name: "Ahmad" }],
      goods: [
        { category: "rice", category_name: "Rice (5 kg bag)", qty: 1, status: "allocated", delivery: "deliver" },
        { category: "oil", category_name: "Cooking oil (2 L)", qty: 1, status: "allocated", delivery: "collect" },
        { category: "adult_diapers", category_name: "Adult diapers (pack)", qty: 2, status: "allocated", delivery: "collect" },
      ],
    },
  });
  renderAt("/senior");
  const today = within(await screen.findByRole("region", { name: "Today" }));
  expect(today.getByText("Lunch: Fishball noodle soup, between 12:00 and 13:00")).toBeInTheDocument();
  expect(today.getByText("Ahmad will visit between 10:10 and 12:10")).toBeInTheDocument();
  expect(today.getByText("A volunteer will bring Rice (5 kg bag)")).toBeInTheDocument();
  expect(today.getByText("Cooking oil (2 L) is ready to collect at the centre")).toBeInTheDocument();
  expect(today.getByText("Adult diapers (pack) × 2 are ready to collect at the centre")).toBeInTheDocument();
});

test("Today says so in one line when nothing is planned", async () => {
  signedInAsSenior("08:40", { "GET /api/me/today": CHECKED_IN });
  renderAt("/senior");
  const today = within(await screen.findByRole("region", { name: "Today" }));
  expect(today.getByText("Nothing is planned for today")).toBeInTheDocument();
});

test("an ordered meal can be cancelled while cancelling is allowed", async () => {
  let meals = [LUNCH_ORDER];
  const fetchMock = signedInAsSenior("08:40", {
    "GET /api/me/today": () => ({ ...CHECKED_IN, meals }),
    "POST /api/meals/7/cancel": () => {
      meals = [];
      return { ...LUNCH_ORDER, status: "cancelled" };
    },
  });
  renderAt("/senior");
  await userEvent.click(await screen.findByRole("button", { name: "Cancel order" }));

  expect(await screen.findByText("Nothing is planned for today")).toBeInTheDocument();
  expect(requestsTo(fetchMock, "POST /api/meals/7/cancel")).toHaveLength(1);
  expect(main().getByRole("link", { name: "Order lunch" })).toBeInTheDocument();
});

test("no cancel button once lunch orders have closed", async () => {
  signedInAsSenior("11:00", { "GET /api/me/today": { ...CHECKED_IN, meals: [LUNCH_ORDER] } });
  renderAt("/senior");
  await screen.findByText("Lunch: Fishball noodle soup, between 12:00 and 13:00");
  expect(screen.queryByRole("button", { name: "Cancel order" })).not.toBeInTheDocument();
});

test("a cancel the server refuses as too late says so", async () => {
  signedInAsSenior("10:29", {
    "GET /api/me/today": { ...CHECKED_IN, meals: [LUNCH_ORDER] },
    "POST /api/meals/7/cancel": reply(409, { error: "order_closed", message: "This order can no longer be cancelled" }),
  });
  renderAt("/senior");
  await userEvent.click(await screen.findByRole("button", { name: "Cancel order" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("It is too late to cancel this order");
});

test("a day that cannot be loaded shows a message and a way to try again", async () => {
  signedInAsSenior("08:30", { "GET /api/me/today": reply(500, { error: "server_error", message: "boom" }) });
  renderAt("/senior");
  expect(await screen.findByRole("alert")).toHaveTextContent("We cannot load your day right now");
  expect(main().getByRole("button", { name: "Try again" })).toBeInTheDocument();
});

test("the unwell note shows for the rest of the day, from today's mood on the server", async () => {
  signedInAsSenior("15:10", { "GET /api/me/today": { ...CHECKED_IN, mood: "not_good" } });
  renderAt("/senior");
  expect(await screen.findByText("We have told the centre. Someone will call you today")).toBeInTheDocument();
  expect(screen.getByText("If you need help now, call 995")).toBeInTheDocument();
});

test("no unwell note when today's mood is good", async () => {
  signedInAsSenior("09:10", { "GET /api/me/today": { ...CHECKED_IN, mood: "good" } });
  renderAt("/senior");
  await screen.findByText("You checked in at 08:31");
  expect(screen.queryByText(/We have told the centre/)).not.toBeInTheDocument();
  expect(screen.queryByText(/call 995/)).not.toBeInTheDocument();
});

test("a double tap on 'I'm OK' checks in once", async () => {
  const fetchMock = signedInAsSenior("08:30", dayThatChecksIn());
  renderAt("/senior");
  const ok = await screen.findByRole("button", { name: "I'm OK" });
  fireEvent.click(ok);
  fireEvent.click(ok);
  await screen.findByText("You checked in at 08:31");
  expect(requestsTo(fetchMock, "POST /api/me/checkin")).toHaveLength(1);
});

test("without the centre's clock, the browser clock never closes a meal: the server decides", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse(sgt("16:00"))); // the browser thinks it is late afternoon
  signedInAsSenior("08:30", {
    "GET /api/demo-clock": reply(500, { error: "server_error", message: "boom" }),
    "GET /api/me/today": { ...CHECKED_IN, meals: [LUNCH_ORDER] },
  });
  renderAt("/senior");
  expect(await screen.findByRole("heading", { name: "Hello, Tan Ah Mei" })).toBeInTheDocument();
  expect(main().getByRole("link", { name: "Order dinner" })).toBeInTheDocument();
  expect(screen.queryByText("Meal orders are closed for today")).not.toBeInTheDocument();
  expect(main().getByRole("button", { name: "Cancel order" })).toBeInTheDocument();
});

// --- away dates ---------------------------------------------------------------------------------------------------

const AWAY_NOW: AbsenceOut = { id: 31, start_day: "2026-11-30", end_day: "2026-12-03", reason: "In hospital", in_progress: true };
const AWAY_LATER: AbsenceOut = { id: 32, start_day: "2026-12-05", end_day: "2026-12-08", reason: null, in_progress: false };

test("the home offers 'I will be away' below the check-in choices and below the day's actions", async () => {
  signedInAsSenior("08:30", { "GET /api/me/today": EMPTY_DAY });
  const { unmount } = renderAt("/senior");
  const away = await main().findByRole("link", { name: "I will be away" });
  expect(away).toHaveAttribute("href", "/senior/away");
  expect(away).toHaveClass("service-tile"); // Task 9: a tile in the away tint (was a secondary button), never the primary
  expect(away).not.toHaveClass("btn-primary");
  unmount();

  signedInAsSenior("08:40", { "GET /api/me/today": CHECKED_IN });
  renderAt("/senior");
  expect(await main().findByRole("link", { name: "I will be away" })).toHaveAttribute("href", "/senior/away");
});

test("while away today the home does not ask for a check-in, and says why", async () => {
  signedInAsSenior("08:30", { "GET /api/me/today": EMPTY_DAY, "GET /api/seniors/114/absences": [AWAY_NOW] });
  renderAt("/senior");
  const card = await screen.findByRole("region", { name: "You are marked away until 3 Dec" });
  expect(card).toHaveTextContent("Check-ins start again the day after");
  expect(main().queryByRole("button", { name: "I'm OK" })).not.toBeInTheDocument();
  expect(main().queryByRole("button", { name: "I don't feel well" })).not.toBeInTheDocument();
  expect(main().getByRole("link", { name: "Order lunch" })).toBeInTheDocument();
  expect(within(card).getByRole("button", { name: "I am back" })).toBeInTheDocument();
  // a later trip can still be added while away
  expect(main().getByRole("link", { name: "I will be away" })).toHaveAttribute("href", "/senior/away");
});

test("'I am back' asks first in words, then ends the period today", async () => {
  let rows = [AWAY_NOW];
  const fetchMock = signedInAsSenior("15:00", {
    "GET /api/me/today": EMPTY_DAY,
    "GET /api/seniors/114/absences": () => rows,
    "DELETE /api/seniors/114/absences/31": () => {
      rows = [{ ...AWAY_NOW, end_day: "2026-12-01" }];
      return reply(204);
    },
  });
  renderAt("/senior");
  await userEvent.click(await main().findByRole("button", { name: "I am back" }));
  expect(requestsTo(fetchMock, "DELETE /api/seniors/114/absences/31")).toHaveLength(0);
  expect(main().getByText("Check-ins start again tomorrow")).toBeInTheDocument();
  expect(main().queryByText("Check-ins start again the day after")).not.toBeInTheDocument(); // one line, not two
  const yes = main().getByRole("button", { name: "Yes, I am back" });
  expect(yes).toHaveClass("btn-primary");
  expect(main().getByRole("link", { name: "Order dinner" })).not.toHaveClass("btn-primary"); // one primary
  await userEvent.click(yes);

  const card = await screen.findByRole("region", { name: "You are marked away today" });
  expect(card).toHaveTextContent("Check-ins start again tomorrow");
  expect(requestsTo(fetchMock, "DELETE /api/seniors/114/absences/31")).toHaveLength(1);
  expect(main().queryByRole("button", { name: "I am back" })).not.toBeInTheDocument();
  await waitFor(() => expect(card).toHaveFocus());
});

test("'Not yet' keeps the period and puts the focus back on 'I am back'", async () => {
  signedInAsSenior("15:00", { "GET /api/me/today": EMPTY_DAY, "GET /api/seniors/114/absences": [AWAY_NOW] });
  renderAt("/senior");
  await userEvent.click(await main().findByRole("button", { name: "I am back" }));
  await userEvent.click(main().getByRole("button", { name: "Not yet" }));
  await waitFor(() => expect(main().getByRole("button", { name: "I am back" })).toHaveFocus());
});

test("a period that has not started shows its dates and can be removed after asking", async () => {
  let rows = [AWAY_LATER];
  const fetchMock = signedInAsSenior("08:40", {
    "GET /api/me/today": CHECKED_IN,
    "GET /api/seniors/114/absences": () => rows,
    "DELETE /api/seniors/114/absences/32": () => {
      rows = [];
      return reply(204);
    },
  });
  renderAt("/senior");
  const card = await screen.findByRole("region", { name: "Away 5 Dec to 8 Dec" });
  await userEvent.click(within(card).getByRole("button", { name: "Remove" }));
  expect(card).toHaveTextContent("We will ask you to check in on these days again");
  await userEvent.click(within(card).getByRole("button", { name: "Yes, remove" }));

  const done = await main().findByText("Your away dates are removed");
  expect(done).toHaveAttribute("role", "status");
  expect(requestsTo(fetchMock, "DELETE /api/seniors/114/absences/32")).toHaveLength(1);
  expect(screen.queryByRole("region", { name: "Away 5 Dec to 8 Dec" })).not.toBeInTheDocument();
  await waitFor(() => expect(done).toHaveFocus());
});

test("a removal that fails says so and keeps the dates", async () => {
  signedInAsSenior("08:40", {
    "GET /api/me/today": CHECKED_IN,
    "GET /api/seniors/114/absences": [AWAY_LATER],
    "DELETE /api/seniors/114/absences/32": reply(500, { error: "server_error", message: "boom" }),
  });
  renderAt("/senior");
  const card = await screen.findByRole("region", { name: "Away 5 Dec to 8 Dec" });
  await userEvent.click(within(card).getByRole("button", { name: "Remove" }));
  await userEvent.click(within(card).getByRole("button", { name: "Yes, remove" }));
  expect(await within(card).findByRole("alert")).toHaveTextContent("We could not change your away dates. Please try again");
});

test("away dates that cannot be loaded show the load message", async () => {
  signedInAsSenior("08:30", {
    "GET /api/me/today": EMPTY_DAY,
    "GET /api/seniors/114/absences": reply(500, { error: "server_error", message: "boom" }),
  });
  renderAt("/senior");
  expect(await screen.findByRole("alert")).toHaveTextContent("We cannot load your day right now");
});

test("before check-in the two answers are one group, and 'I will be away' is set apart under its own lead-in", async () => {
  signedInAsSenior("08:30", { "GET /api/me/today": EMPTY_DAY });
  renderAt("/senior");
  const answers = await main().findByRole("group", { name: "How are you today?" });
  expect(within(answers).getAllByRole("button").map((b) => b.textContent)).toEqual(["I'm OK", "I don't feel well"]);
  const away = main().getByRole("link", { name: "I will be away" });
  expect(answers).not.toContainElement(away);
  expect(away.closest(".away-offer")).toHaveTextContent("Going away for a day or more?");
});

test("after check-in 'I will be away' is set apart from the day's actions", async () => {
  signedInAsSenior("08:40", { "GET /api/me/today": CHECKED_IN });
  renderAt("/senior");
  const away = await main().findByRole("link", { name: "I will be away" });
  const order = main().getByRole("link", { name: "Order lunch" });
  expect(order.parentElement).not.toContainElement(away);
  expect(away.closest(".away-offer")).toHaveTextContent("Going away for a day or more?");
});

// Task 16 (W1): an action that removes the pressed control moves the focus to the line that says what happened.
test("'I'm OK' moves the focus to the check-in confirmation", async () => {
  signedInAsSenior("08:30", dayThatChecksIn());
  renderAt("/senior");
  await userEvent.click(await screen.findByRole("button", { name: "I'm OK" }));
  const done = (await screen.findByText(/You checked in at/)).closest(".checked-in") as HTMLElement;
  expect(done).toHaveAttribute("role", "status");
  expect(done).toHaveAttribute("tabindex", "-1");
  await waitFor(() => expect(done).toHaveFocus());
});

test("'I don't feel well' moves the focus to the check-in confirmation", async () => {
  signedInAsSenior("08:30", dayThatChecksIn());
  renderAt("/senior");
  await userEvent.click(await screen.findByRole("button", { name: "I don't feel well" }));
  const done = (await screen.findByText(/You checked in at/)).closest(".checked-in") as HTMLElement;
  await waitFor(() => expect(done).toHaveFocus());
  expect(done).toHaveTextContent("We have told the centre");
});

test("cancelling an order says so in a status line under Today, which takes the focus", async () => {
  let meals = [LUNCH_ORDER];
  signedInAsSenior("08:40", {
    "GET /api/me/today": () => ({ ...CHECKED_IN, meals }),
    "POST /api/meals/7/cancel": () => {
      meals = [];
      return { ...LUNCH_ORDER, status: "cancelled" };
    },
  });
  renderAt("/senior");
  await userEvent.click(await screen.findByRole("button", { name: "Cancel order" }));
  const today = within(await main().findByRole("region", { name: "Today" }));
  const line = await today.findByRole("status");
  expect(line).toHaveTextContent("Your lunch order is cancelled");
  expect(line).toHaveAttribute("tabindex", "-1");
  await waitFor(() => expect(line).toHaveFocus());
});

// --- in Chinese ---------------------------------------------------------------------------------------------------

const ZH = { lang: "zh" } as const;
// The period's dates are spans; jsdom may put a space between them in the accessible name.
const LATER_ZH = /^外出 12月5日\s*至\s*12月8日$/;
const NAMES = ["Tan Ah Mei", "Ahmad"];
// Server-written wording (a goods line's category) arrives in the reader's language: the fixtures say it in Chinese.
const LUNCH_ORDER_ZH = { ...LUNCH_ORDER, dish_name_zh: "鱼丸汤面", stall_name_zh: "红山鱼丸面" };

test("the home in Chinese has no English left: before check-in, with the two answers and the away offer", async () => {
  signedInAsSenior("06:30", { "GET /api/me/today": EMPTY_DAY });
  const { container } = renderAt("/senior", ZH);
  expect(await screen.findByRole("heading", { name: "早上好，Tan Ah Mei" })).toBeInTheDocument();
  expect(main().getByRole("button", { name: "我很好" })).toBeInTheDocument();
  expect(main().getByRole("button", { name: "我不舒服" })).toBeInTheDocument();
  expect(main().getByRole("link", { name: "我要外出" })).toBeInTheDocument();
  expectNoEnglish(container, NAMES);
});

test("the home in Chinese has no English left: a check-in that fails, and the day that cannot be loaded", async () => {
  signedInAsSenior("08:30", {
    "GET /api/me/today": EMPTY_DAY,
    "POST /api/me/checkin": reply(500, { error: "server_error", message: "boom" }),
  });
  const first = renderAt("/senior", ZH);
  await userEvent.click(await main().findByRole("button", { name: "我很好" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("没能为您报平安");
  expectNoEnglish(first.container, NAMES);
  first.unmount();

  signedInAsSenior("08:30", { "GET /api/me/today": reply(500, { error: "server_error", message: "boom" }) });
  const second = renderAt("/senior", ZH);
  expect(await screen.findByRole("alert")).toHaveTextContent("现在无法加载您今天的安排");
  expectNoEnglish(second.container, NAMES);
});

test("the home in Chinese has no English left: checked in, with a meal, a visit and goods", async () => {
  signedInAsSenior("08:40", {
    "GET /api/me/today": {
      ...CHECKED_IN,
      meals: [LUNCH_ORDER_ZH, { ...LUNCH_ORDER_ZH, id: 8, meal: "dinner", status: "delivered" }],
      visits: [
        { kind: "visit", window_start: sgt("10:10"), window_end: sgt("12:10"), volunteer_first_name: "Ahmad" },
        { kind: "visit", window_start: null, window_end: null, volunteer_first_name: "Ahmad" },
      ],
      goods: [
        { category: "oil", category_name: "Cooking oil (2 L)", qty: 1, status: "allocated", delivery: "collect" },
        { category: "adult_diapers", category_name: "Adult diapers (pack)", qty: 2, status: "allocated", delivery: "collect" },
        { category: "rice", category_name: "Rice (5 kg bag)", qty: 1, status: "allocated", delivery: "deliver" },
        { category: "mystery", category_name: "鲜花", qty: 1, status: "allocated", delivery: "collect" },
      ],
    },
  });
  const { container } = renderAt("/senior", ZH);
  const today = within(await screen.findByRole("region", { name: "今天" }));
  expect(today.getByText("午餐：鱼丸汤面，12:00 至 13:00 送达")).toBeInTheDocument();
  expect(today.getByText("Ahmad 将于 10:10 至 12:10 探访")).toBeInTheDocument();
  expect(today.getByText("Ahmad 今天会来探访")).toBeInTheDocument();
  expect(today.getByText(whole("食用油（2 升）已备好，可到中心自取"))).toBeInTheDocument();
  expect(today.getByText(whole("成人纸尿片（包） × 2 已备好，可到中心自取"))).toBeInTheDocument();
  expect(today.getByText(whole("义工会送来白米（5 公斤）"))).toBeInTheDocument();
  expect(today.getByText(whole("鲜花已备好，可到中心自取"))).toBeInTheDocument(); // a code the dictionary lacks: the server's name
  expect(screen.getByText(/您已在\s*08:31\s*报平安/)).toBeInTheDocument();
  expectNoEnglish(container, NAMES);
});

test("the home in Chinese has no English left: the unwell note, a closed day, and a cancel that is too late", async () => {
  signedInAsSenior("16:00", {
    "GET /api/me/today": { ...CHECKED_IN, mood: "not_good", meals: [LUNCH_ORDER_ZH] },
  });
  const first = renderAt("/senior", ZH);
  expect(await screen.findByText("今天的订餐已截止")).toBeInTheDocument();
  expect(screen.getByText("如果现在需要帮助，请拨打 995")).toBeInTheDocument();
  expectNoEnglish(first.container, NAMES);
  first.unmount();

  signedInAsSenior("10:29", {
    "GET /api/me/today": { ...CHECKED_IN, meals: [LUNCH_ORDER_ZH] },
    "POST /api/meals/7/cancel": reply(409, { error: "order_closed", message: "This order can no longer be cancelled" }),
  });
  const second = renderAt("/senior", ZH);
  await userEvent.click(await screen.findByRole("button", { name: "取消订单" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("已过了取消订单的时间");
  expectNoEnglish(second.container, NAMES);
});

test("the home in Chinese has no English left: after a meal was ordered here, and after one is cancelled", async () => {
  let meals = [LUNCH_ORDER_ZH];
  signedInAsSenior("08:40", {
    "GET /api/me/today": () => ({ ...CHECKED_IN, meals }),
    "POST /api/meals/7/cancel": () => {
      meals = [];
      return { ...LUNCH_ORDER, status: "cancelled" };
    },
  });
  const { container } = renderAt("/senior", ZH);
  await userEvent.click(await screen.findByRole("button", { name: "取消订单" }));
  expect(await screen.findByText("您的午餐订单已取消")).toBeInTheDocument();
  expect(screen.getByText("今天没有安排")).toBeInTheDocument();
  expectNoEnglish(container, NAMES);
});

test("the home in Chinese has no English left: away now, away later, and each question asked first", async () => {
  signedInAsSenior("08:30", {
    "GET /api/me/today": EMPTY_DAY,
    "GET /api/seniors/114/absences": [AWAY_NOW, AWAY_LATER],
  });
  const { container } = renderAt("/senior", ZH);
  const now = await screen.findByRole("region", { name: /您已标记为外出/ });
  expect(now).toHaveTextContent("12月3日");
  expect(await screen.findByRole("region", { name: LATER_ZH })).toBeInTheDocument();
  expectNoEnglish(container, NAMES);

  await userEvent.click(within(now).getByRole("button", { name: "我回来了" }));
  expect(main().getByRole("button", { name: "是，我回来了" })).toBeInTheDocument();
  expectNoEnglish(container, NAMES);
  await userEvent.click(main().getByRole("button", { name: "还没有" }));

  const later = screen.getByRole("region", { name: LATER_ZH });
  await userEvent.click(within(later).getByRole("button", { name: "移除" }));
  expect(later).toHaveTextContent("这些日子会再次请您报平安");
  expectNoEnglish(container, NAMES);
});

test("the home in Chinese has no English left: a removal that fails, and one that is done", async () => {
  let rows = [AWAY_LATER];
  signedInAsSenior("08:40", {
    "GET /api/me/today": CHECKED_IN,
    "GET /api/seniors/114/absences": () => rows,
    "DELETE /api/seniors/114/absences/32": () => reply(500, { error: "server_error", message: "boom" }),
  });
  const first = renderAt("/senior", ZH);
  const card = await screen.findByRole("region", { name: LATER_ZH });
  await userEvent.click(within(card).getByRole("button", { name: "移除" }));
  await userEvent.click(within(card).getByRole("button", { name: "是，移除" }));
  expect(await within(card).findByRole("alert")).toHaveTextContent("没能更改您的外出日期");
  expectNoEnglish(first.container, NAMES);
  first.unmount();

  rows = [AWAY_LATER];
  signedInAsSenior("08:40", {
    "GET /api/me/today": CHECKED_IN,
    "GET /api/seniors/114/absences": () => rows,
    "DELETE /api/seniors/114/absences/32": () => {
      rows = [];
      return reply(204);
    },
  });
  const second = renderAt("/senior", ZH);
  const later = await screen.findByRole("region", { name: LATER_ZH });
  await userEvent.click(within(later).getByRole("button", { name: "移除" }));
  await userEvent.click(within(later).getByRole("button", { name: "是，移除" }));
  expect(await main().findByText("您的外出日期已移除")).toBeInTheDocument();
  expectNoEnglish(second.container, NAMES);
});

test("a dish on Today shows its Chinese name in Chinese and its English name in English", async () => {
  signedInAsSenior("08:40", { "GET /api/me/today": { ...CHECKED_IN, meals: [LUNCH_ORDER_ZH] } });
  const zh = renderAt("/senior", ZH);
  expect(await screen.findByText("午餐：鱼丸汤面，12:00 至 13:00 送达")).toBeInTheDocument();
  zh.unmount();

  signedInAsSenior("08:40", { "GET /api/me/today": { ...CHECKED_IN, meals: [LUNCH_ORDER_ZH] } });
  renderAt("/senior");
  expect(await screen.findByText("Lunch: Fishball noodle soup, between 12:00 and 13:00")).toBeInTheDocument();
});

test("a meal with no Chinese name (an order made earlier) shows its English name in Chinese", async () => {
  signedInAsSenior("08:40", { "GET /api/me/today": { ...CHECKED_IN, meals: [{ ...LUNCH_ORDER, dish_name_zh: null }] } });
  renderAt("/senior", ZH);
  expect(await screen.findByText("午餐：Fishball noodle soup，12:00 至 13:00 送达")).toBeInTheDocument();
});

// --- Task 9: the band, the choices as tiles, the check-in answer ------------------------------------------------

/** The band at the top of the home: the header that holds the page's one h1. */
async function homeBand(): Promise<HTMLElement> {
  const title = await screen.findByRole("heading", { level: 1 });
  return title.closest("header.page-band") as HTMLElement;
}

test.each([
  ["07:30", "Good morning, Tan Ah Mei", "morning"],
  ["13:00", "Good afternoon, Tan Ah Mei", "day"],
  ["19:00", "Good evening, Tan Ah Mei", "evening"],
])("the home band names the time of day: %s on the centre's clock", async (time, greeting, scene) => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse(sgt("03:00"))); // the device's clock says something else
  signedInAsSenior(time, { "GET /api/me/today": EMPTY_DAY });
  renderAt("/senior");
  const title = await screen.findByRole("heading", { level: 1, name: greeting });
  const band = title.closest("header.page-band")!;
  expect(band).toHaveClass(`page-band-${scene}`); // the band's sky
  expect(band.querySelector("svg.picture-scene")).toHaveAttribute("data-time", scene); // the scene in it
  expect(main().getAllByRole("heading", { level: 1 })).toEqual([title]);
});

test("the home band follows the time of day once checked in too", async () => {
  signedInAsSenior("19:00", { "GET /api/me/today": { ...CHECKED_IN, checked_in_at: sgt("18:40") } });
  renderAt("/senior");
  const band = await homeBand();
  expect(band).toHaveTextContent("Good evening, Tan Ah Mei");
  expect(band.querySelector("svg.picture-scene")).toHaveAttribute("data-time", "evening");
});

/** What a choice is: its words, where it goes, the service's tint and the service's picture. */
function choice(link: HTMLElement) {
  const picture = link.querySelector("svg.picture");
  return {
    name: link.textContent,
    href: link.getAttribute("href"),
    service: [...link.classList].find((c) => c.startsWith("service-tile-")),
    picture: picture?.getAttribute("data-picture"),
    hidden: picture?.getAttribute("aria-hidden"),
  };
}

test("the choices are links with the service's name", async () => {
  // Before the check-in the answers are buttons; the one choice beside them is going away.
  signedInAsSenior("08:30", { "GET /api/me/today": EMPTY_DAY });
  const first = renderAt("/senior");
  await main().findByRole("button", { name: "I'm OK" });
  expect(main().getAllByRole("link").map(choice)).toEqual([
    { name: "I will be away", href: "/senior/away", service: "service-tile-away", picture: "suitcase", hidden: "true" },
  ]);
  first.unmount();

  // Checked in: a meal, items and going away, each named by its words alone (the picture is hidden).
  signedInAsSenior("08:40", { "GET /api/me/today": CHECKED_IN });
  renderAt("/senior");
  await main().findByRole("link", { name: "Order lunch" });
  expect(main().getAllByRole("link").map(choice)).toEqual([
    { name: "Order lunch", href: "/senior/meal?meal=lunch", service: "service-tile-meal", picture: "bowl", hidden: "true" },
    { name: "Ask for items", href: "/senior/items", service: "service-tile-goods", picture: "provision-bag", hidden: "true" },
    { name: "I will be away", href: "/senior/away", service: "service-tile-away", picture: "suitcase", hidden: "true" },
  ]);
  for (const name of ["Order lunch", "Ask for items", "I will be away"]) {
    expect(main().getByRole("link", { name })).not.toHaveClass("btn-primary");
  }
});

test("the main action keeps its size and gains a drawn mark beside its words", async () => {
  signedInAsSenior("08:30", { "GET /api/me/today": EMPTY_DAY });
  renderAt("/senior");
  const ok = await main().findByRole("button", { name: "I'm OK" });
  expect(ok).toHaveClass("btn-primary", "btn-hero");
  const mark = ok.querySelector("svg");
  expect(mark).toHaveAttribute("aria-hidden", "true");
  expect(mark!.compareDocumentPosition(screen.getByText("I'm OK")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

function reducedMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce && query.includes("prefers-reduced-motion: reduce"),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

test("after 'I'm OK' the band answers once: the sun that waited rises and a tick is drawn", async () => {
  reducedMotion(false);
  signedInAsSenior("08:30", dayThatChecksIn());
  renderAt("/senior");
  const before = await homeBand();
  expect(before).toHaveClass("is-waiting"); // the sun waits low until the senior says hello
  expect(before).not.toHaveClass("is-answering");
  await userEvent.click(await main().findByRole("button", { name: "I'm OK" }));

  const done = await screen.findByText("You checked in at 08:31");
  const band = await homeBand();
  expect(band).toContainElement(done); // the band says it
  expect(band).toHaveClass("is-answering");
  expect(band).not.toHaveClass("is-waiting");
  expect(band.querySelector(".check-mark")).toHaveAttribute("aria-hidden", "true");
});

test("the check-in answer does not move under reduced motion", async () => {
  reducedMotion(true);
  signedInAsSenior("08:30", dayThatChecksIn());
  renderAt("/senior");
  await userEvent.click(await main().findByRole("button", { name: "I'm OK" }));
  await screen.findByText("You checked in at 08:31");
  const band = await homeBand();
  expect(band).not.toHaveClass("is-answering");
  expect(band).not.toHaveClass("is-waiting"); // it shows the checked-in state at once
});

test("a reload of a day already checked in shows the checked-in band and nothing moves", async () => {
  reducedMotion(false);
  signedInAsSenior("08:40", { "GET /api/me/today": CHECKED_IN });
  renderAt("/senior");
  const done = await screen.findByText("You checked in at 08:31");
  const band = await homeBand();
  expect(band).toContainElement(done);
  expect(band).not.toHaveClass("is-answering");
  expect(band).not.toHaveClass("is-waiting");
});

test("while away today the sun does not wait for a check-in", async () => {
  signedInAsSenior("08:30", { "GET /api/me/today": EMPTY_DAY, "GET /api/seniors/114/absences": [AWAY_NOW] });
  renderAt("/senior");
  await screen.findByRole("region", { name: "You are marked away until 3 Dec" });
  expect(await homeBand()).not.toHaveClass("is-waiting");
});

// --- Task 9, fix round 1 ------------------------------------------------------------------------------------------

test("'I don't feel well' has the weight of a tile and stays secondary to 'I'm OK'", async () => {
  signedInAsSenior("08:30", { "GET /api/me/today": EMPTY_DAY });
  renderAt("/senior");
  const unwell = await main().findByRole("button", { name: "I don't feel well" });
  expect(unwell).toHaveClass("btn-secondary", "btn-answer"); // a tile's height, a 2px ink edge, 24px words at 600
  expect(unwell).not.toHaveClass("btn-primary");
  expect(main().getByRole("button", { name: "I'm OK" })).toHaveClass("btn-primary");
});

test.each([
  ["en", "Hello, Tan Ah Mei", "08:30", { "GET /api/me/today": reply(500, { error: "server_error", message: "boom" }) }],
  ["zh", "早上好，Tan Ah Mei", "08:30", { "GET /api/me/today": EMPTY_DAY }],
  ["en", "Good evening, Tan Ah Mei", "19:10", { "GET /api/me/today": CHECKED_IN }],
] as const)("the greeting keeps the senior's name whole on its line, and its heading keeps its name (%s: %s)", async (lang, greeting, time, routes) => {
  signedInAsSenior(time, routes);
  renderAt("/senior", lang === "zh" ? ZH : undefined);
  const heading = await screen.findByRole("heading", { level: 1, name: greeting });
  expect(heading).toHaveTextContent(greeting);
  expect(heading.querySelector(".nobreak")).toHaveTextContent(/^Tan Ah Mei$/);
});

test("returning after a staff check-in uses the new centre time and shows the meal still open", async () => {
  let checkedIn = false;
  signedInAsSenior("08:30", {
    "GET /api/demo-clock": () => ({ now: sgt(checkedIn ? "11:00" : "08:30"), offset_minutes: 0, is_demo: true }),
    "GET /api/me/today": () => (checkedIn ? CHECKED_IN : EMPTY_DAY),
  });
  renderAt("/senior");
  expect(await main().findByRole("button", { name: "I'm OK" })).toBeInTheDocument();
  checkedIn = true;
  fireEvent.focus(window);
  expect(await main().findByText("You checked in at 08:31")).toBeInTheDocument();
  expect(main().getByRole("link", { name: "Order dinner" })).toBeInTheDocument();
  expect(main().queryByRole("link", { name: "Order lunch" })).not.toBeInTheDocument();
});
