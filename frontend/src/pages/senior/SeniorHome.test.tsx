import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AbsenceOut, CheckinOut, Mood, SeniorTodayOut } from "../../api/types";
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
        { category_name: "Rice (5 kg bag)", qty: 1, status: "allocated", delivery: "deliver" },
        { category_name: "Cooking oil (2 L)", qty: 1, status: "allocated", delivery: "collect" },
        { category_name: "Adult diapers (pack)", qty: 2, status: "allocated", delivery: "collect" },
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
  expect(away).toHaveClass("btn-secondary");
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
