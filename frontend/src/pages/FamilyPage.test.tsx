import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AbsenceOut, DayState, FamilySeniorOut, MessageOut } from "../api/types";
import { renderAt, signedInAs } from "../test/app";
import { testUser } from "../test/users";
import { expectNoEnglish } from "../test/chinese";
import { reply, requestsTo } from "../test/mockApi";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const FAMILY = testUser({ id: 12, name: "Lim Mei Ling", role: "family", centre_id: 1 });

/** 14 days, 18 Nov to 1 Dec 2026, checked in at 07:42 SGT (23:42 UTC the day before); `today` sets 1 Dec. */
function days(today: DayState, checkedInToday: string | null = null) {
  return Array.from({ length: 14 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 10, 18 + i));
    const day = d.toISOString().slice(0, 10);
    const last = i === 13;
    const atIso = new Date(d.getTime() - 8 * 3600_000 + (7 * 60 + 42) * 60_000).toISOString();
    if (last) return { day, state: today, checked_in_at: checkedInToday };
    if (i === 3) return { day, state: "CLOSED" as DayState, checked_in_at: null };
    if (i === 5) return { day, state: "AWAY" as DayState, checked_in_at: null };
    return { day, state: "CHECKED_IN" as DayState, checked_in_at: atIso };
  });
}

function senior(
  today: DayState,
  open: number | null = null,
  checkedInToday: string | null = null,
  reply: FamilySeniorOut["family_reply"] = null,
): FamilySeniorOut {
  return {
    senior_id: 211,
    name: "Lim Boon Huat",
    days: days(today, checkedInToday),
    open_escalation_id: open,
    family_reply: reply,
  };
}

const ALL_WELL = senior("CHECKED_IN", null, "2026-11-30T23:42:00Z");
const ALERTED = senior("FAMILY_ALERTED", 77);

function nextDaySenior(state: DayState, open: number | null = null) {
  const next = senior(state, open);
  next.days = [...ALERTED.days.slice(1), { day: "2026-12-02", state, checked_in_at: null }];
  return next;
}

/** A native date field set the way a picker sets it: the whole value at once. */
function setDate(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

/** The family signed in; the centre's clock and the senior's away dates answer unless a test says otherwise. */
function familyApi(routes: Record<string, unknown>) {
  return signedInAs(FAMILY, {
    "GET /api/demo-clock": { now: "2026-12-01T01:15:00Z", offset_minutes: 0, is_demo: true },
    "GET /api/seniors/211/absences": [],
    ...routes,
  });
}

function main() {
  return within(screen.getByRole("main"));
}

test("the card says in words that they checked in today, then the last 14 days oldest first, with a legend", async () => {
  familyApi({ "GET /api/family/seniors": [ALL_WELL], "GET /api/me/messages": [] });
  renderAt("/family");

  expect(await main().findByRole("heading", { name: "Family updates" })).toBeInTheDocument();
  const card = within(await main().findByRole("region", { name: "Lim Boon Huat" }));
  expect(card.getByText("Checked in at 07:42")).toBeInTheDocument();

  const cells = within(card.getByRole("list", { name: "Last 14 days" })).getAllByRole("listitem");
  expect(cells).toHaveLength(14);
  expect(cells[0]).toHaveTextContent("Wed 18");
  expect(cells[0]).toHaveTextContent("Checked in");
  expect(cells[3]).toHaveTextContent("Settled");
  expect(cells[5]).toHaveTextContent("Away");
  expect(cells[13]).toHaveTextContent("Tue 1");
  // Each state is a word and an icon as well as a tint, never colour alone.
  for (const cell of cells) expect(cell.querySelector("svg")).not.toBeNull();

  const legend = card.getByRole("list", { name: "What the days mean" });
  for (const word of ["Checked in", "Settled", "Away"]) expect(legend).toHaveTextContent(word);
  expect(main().queryByRole("button", { name: "I reached them, they're OK" })).not.toBeInTheDocument();
});

test.each([
  ["WAITING", "Not checked in yet"],
  ["NOT_YET", "Not checked in yet"],
  ["AWAY", "Away today"],
  ["CENTRE_ALERTED", "The centre is following up"],
  ["CLOSED", "Settled today"],
] as [DayState, string][])("today's %s reads %s", async (state, words) => {
  familyApi({ "GET /api/family/seniors": [senior(state)], "GET /api/me/messages": [] });
  renderAt("/family");
  const card = within(await main().findByRole("region", { name: "Lim Boon Huat" }));
  expect(card.getByText(words)).toBeInTheDocument();
});

test("the alert banner shows only while the family is being asked, with exactly two answers", async () => {
  familyApi({ "GET /api/family/seniors": [ALERTED], "GET /api/me/messages": [] });
  renderAt("/family");

  const banner = within(await main().findByRole("region", { name: "Lim Boon Huat has not checked in today" }));
  expect(banner.getByText("Lim Boon Huat has not checked in today. Can you reach them?")).toBeInTheDocument();
  const buttons = banner.getAllByRole("button");
  expect(buttons.map((b) => b.textContent)).toEqual(["I reached them, they're OK", "I can't reach them"]);
  expect(buttons[0]).toHaveClass("btn-primary");
  expect(buttons[1]).toHaveClass("btn-secondary");
});

test("the question still shows after the hour passes and the centre has the case, if the family has not answered", async () => {
  familyApi({ "GET /api/family/seniors": [senior("CENTRE_ALERTED", 77)], "GET /api/me/messages": [] });
  renderAt("/family");
  const banner = within(await main().findByRole("region", { name: "Lim Boon Huat has not checked in today" }));
  expect(banner.getAllByRole("button").map((b) => b.textContent)).toEqual([
    "I reached them, they're OK",
    "I can't reach them",
  ]);
  expect(main().getByText("The centre is following up")).toBeInTheDocument();
});

test("the banner is decided by today, not by an alert earlier in the fortnight", async () => {
  // An older case still open (not yet closed by staff) while today is fine: no question about today.
  const earlier = senior("CHECKED_IN", 70, "2026-11-30T23:42:00Z");
  earlier.days[10] = { ...earlier.days[10], state: "FAMILY_ALERTED" };
  familyApi({ "GET /api/family/seniors": [earlier], "GET /api/me/messages": [] });
  renderAt("/family");
  await main().findByText("Checked in at 07:42");
  expect(main().queryByRole("button", { name: "I can't reach them" })).not.toBeInTheDocument();
});

test("after “I can't reach them” the banner says so and offers one way to say they are OK after all", async () => {
  let now = senior("CENTRE_ALERTED", 77, null, "not_reached");
  const fetchMock = familyApi({
    "GET /api/family/seniors": () => [now],
    "POST /api/escalations/77/family-reply": () => {
      now = senior("CLOSED");
      return { id: 77, senior_id: 211, day: "2026-12-01", family_reply: "reached_ok", closed_at: "2026-12-01T03:05:00Z" };
    },
    "GET /api/me/messages": [],
  });
  renderAt("/family");
  const banner = within(await main().findByRole("region", { name: "Lim Boon Huat has not checked in today" }));
  expect(banner.getByText("You told us you could not reach them. The centre is following up")).toBeInTheDocument();
  const buttons = banner.getAllByRole("button");
  expect(buttons.map((b) => b.textContent)).toEqual(["I have reached them now, they're OK"]);
  expect(buttons[0]).toHaveClass("btn-primary");

  await userEvent.click(buttons[0]);
  expect(await main().findByText("Thank you. We have told the centre")).toBeInTheDocument();
  expect(requestsTo(fetchMock, "POST /api/escalations/77/family-reply")).toEqual([{ reply: "reached_ok" }]);
  expect(await main().findByText("Settled today")).toBeInTheDocument();
  expect(main().queryByRole("region", { name: "Lim Boon Huat has not checked in today" })).not.toBeInTheDocument();
});

test("a senior with no days yet shows that, with no strip", async () => {
  familyApi({
    "GET /api/family/seniors": [{ senior_id: 211, name: "Lim Boon Huat", days: [], open_escalation_id: null, family_reply: null }],
    "GET /api/me/messages": [],
  });
  renderAt("/family");
  const card = within(await main().findByRole("region", { name: "Lim Boon Huat" }));
  expect(card.getByText("No check-ins yet")).toBeInTheDocument();
  expect(card.queryByRole("list", { name: "Last 14 days" })).not.toBeInTheDocument();
});

test("“I reached them” posts reached_ok and thanks the family", async () => {
  let now = ALERTED;
  const fetchMock = familyApi({
    "GET /api/family/seniors": () => [now],
    "POST /api/escalations/77/family-reply": () => {
      now = senior("CLOSED");
      return { id: 77, senior_id: 211, day: "2026-12-01", family_reply: "reached_ok", closed_at: "2026-12-01T02:05:00Z" };
    },
    "GET /api/me/messages": [],
  });
  renderAt("/family");
  await userEvent.click(await main().findByRole("button", { name: "I reached them, they're OK" }));

  expect(await main().findByText("Thank you. We have told the centre")).toBeInTheDocument();
  expect(requestsTo(fetchMock, "POST /api/escalations/77/family-reply")).toEqual([{ reply: "reached_ok" }]);
  expect(main().queryByRole("button", { name: "I reached them, they're OK" })).not.toBeInTheDocument();
  expect(await main().findByText("Settled today")).toBeInTheDocument();
});

test("“I can't reach them” posts not_reached and says the centre will follow up", async () => {
  let now = ALERTED;
  const fetchMock = familyApi({
    "GET /api/family/seniors": () => [now],
    "POST /api/escalations/77/family-reply": () => {
      now = senior("CENTRE_ALERTED", 77, null, "not_reached");
      return { id: 77, senior_id: 211, day: "2026-12-01", family_reply: "not_reached", closed_at: null };
    },
    "GET /api/me/messages": [],
  });
  renderAt("/family");
  await userEvent.click(await main().findByRole("button", { name: "I can't reach them" }));

  expect(await main().findByText("You told us you could not reach them. The centre is following up")).toBeInTheDocument();
  expect(requestsTo(fetchMock, "POST /api/escalations/77/family-reply")).toEqual([{ reply: "not_reached" }]);
  expect(main().queryByRole("button", { name: "I can't reach them" })).not.toBeInTheDocument();
});

test("a case already closed says so and reloads the card", async () => {
  let now = ALERTED;
  const fetchMock = familyApi({
    "GET /api/family/seniors": () => [now],
    "POST /api/escalations/77/family-reply": () => {
      now = senior("CHECKED_IN", null, "2026-12-01T02:03:00Z");
      return reply(409, { error: "escalation_closed", message: "This case is already closed" });
    },
    "GET /api/me/messages": [],
  });
  renderAt("/family");
  await userEvent.click(await main().findByRole("button", { name: "I reached them, they're OK" }));

  expect(await main().findByRole("alert")).toHaveTextContent("This has already been settled");
  expect(await main().findByText("Checked in at 10:03")).toBeInTheDocument();
  expect(requestsTo(fetchMock, "GET /api/family/seniors")).toHaveLength(2);
  expect(main().queryByRole("button", { name: "I reached them, they're OK" })).not.toBeInTheDocument();
});

test("a new day's question can be answered after an expired reply, with a dated warning in Chinese", async () => {
  let now = ALERTED;
  const api = familyApi({
    "GET /api/family/seniors": () => [now],
    "GET /api/me/messages": [],
    "POST /api/escalations/77/family-reply": () => {
      now = nextDaySenior("FAMILY_ALERTED", 78);
      return reply(409, { error: "family_prompt_expired", message: "Expired" });
    },
    "POST /api/escalations/78/family-reply": () => {
      now = nextDaySenior("CLOSED");
      return { id: 78, family_reply: "reached_ok" };
    },
  });
  renderAt("/family", { lang: "zh" });
  await userEvent.click(await main().findByRole("button", { name: "我联系不上" }));
  expect(await main().findByRole("alert")).toHaveTextContent("12月1日的询问已过期。您的回复未保存，请联系中心");
  await userEvent.click(await main().findByRole("button", { name: "我联系上了，长者平安" }));
  await main().findByText("今天已处理");
  expect(main().queryByRole("alert")).toBeNull();
  expect(requestsTo(api, "POST /api/escalations/77/family-reply")).toEqual([{ reply: "not_reached" }]);
  expect(requestsTo(api, "POST /api/escalations/78/family-reply")).toEqual([{ reply: "reached_ok" }]);
});

const NOTICES: MessageOut[] = [
  { id: 9, channel: "in_app", body: "Seventh", created_at: "2026-12-01T02:00:00Z", read_at: null },
  { id: 8, channel: "sms", body: "Seventh", created_at: "2026-12-01T02:00:00Z", read_at: null },
  ...[6, 5, 4, 3, 2, 1].map((n) => ({
    id: n,
    channel: "in_app" as const,
    body: `Notice ${n}`,
    created_at: new Date(Date.UTC(2026, 10, 20 + n, 1, 0)).toISOString(),
    read_at: null,
  })),
];

test("notices: newest first, at most five, each with its Singapore time, a text sent twice shown once", async () => {
  familyApi({ "GET /api/family/seniors": [ALL_WELL], "GET /api/me/messages": NOTICES });
  renderAt("/family");
  const list = within(await main().findByRole("list", { name: "Notices" }));
  const rows = list.getAllByRole("listitem");
  expect(rows).toHaveLength(5);
  expect(rows.map((r) => r.querySelector(".notice-body")?.textContent)).toEqual([
    "Seventh",
    "Notice 6",
    "Notice 5",
    "Notice 4",
    "Notice 3",
  ]);
  expect(rows[0]).toHaveTextContent("1 Dec 2026, 10:00");
});

test("no notices yet", async () => {
  familyApi({ "GET /api/family/seniors": [ALL_WELL], "GET /api/me/messages": [] });
  renderAt("/family");
  expect(await main().findByText("No notices yet")).toBeInTheDocument();
});

test("no one linked yet", async () => {
  familyApi({ "GET /api/family/seniors": [], "GET /api/me/messages": [] });
  renderAt("/family");
  expect(await main().findByText("No one is linked to your account yet")).toBeInTheDocument();
  expect(main().getByText("The centre will add your relative once they agree")).toBeInTheDocument();
});

test("a failed load says so and can be tried again", async () => {
  let fail = true;
  familyApi({
    "GET /api/family/seniors": () => (fail ? reply(500, { error: "boom", message: "boom" }) : [ALL_WELL]),
    "GET /api/me/messages": [],
  });
  renderAt("/family");
  expect(await main().findByRole("alert")).toHaveTextContent("We cannot load today's news right now");
  fail = false;
  await userEvent.click(main().getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(main().getByText("Checked in at 07:42")).toBeInTheDocument());
});

/** An away period's dates as shown, whole, though each date sits in its own span. */
const awayDays = (text: string) => (_: string, el: Element | null) => el?.className === "away-days" && el.textContent === text;

// --- away dates ---------------------------------------------------------------------------------------------------

// The centre's clock reads 09:15 SGT on 1 Dec.
const IN_PROGRESS: AbsenceOut = { id: 51, start_day: "2026-11-30", end_day: "2026-12-03", reason: "In hospital", in_progress: true };
const LATER: AbsenceOut = { id: 52, start_day: "2026-12-20", end_day: "2027-01-02", reason: null, in_progress: false };

function awayApi(routes: Record<string, unknown> = {}) {
  return familyApi({ "GET /api/family/seniors": [ALL_WELL], "GET /api/me/messages": [], ...routes });
}

async function awayCard() {
  renderAt("/family");
  return within(await main().findByRole("region", { name: "Away dates for Lim Boon Huat" }));
}

test("away dates: an empty card with a way to add them", async () => {
  awayApi();
  const card = await awayCard();
  expect(await card.findByText("No away dates")).toBeInTheDocument();
  expect(card.getByRole("heading", { name: "Away dates" })).toBeInTheDocument();
  expect(card.getByRole("button", { name: "Add away dates" })).toHaveClass("btn-secondary");
});

test("away dates: the list shows the days, the reason, and Remove or End today", async () => {
  awayApi({ "GET /api/seniors/211/absences": [IN_PROGRESS, LATER] });
  const card = await awayCard();
  const rows = within(await card.findByRole("list")).getAllByRole("listitem");
  expect(rows[0]).toHaveTextContent("30 Nov to 3 Dec");
  expect(rows[0]).toHaveTextContent("In hospital");
  expect(rows[0]).toHaveTextContent("Away now");
  expect(within(rows[0]).getByRole("button", { name: "End today: 30 Nov to 3 Dec" })).toBeInTheDocument();
  expect(rows[1]).toHaveTextContent("20 Dec to 2 Jan 2027");
  expect(within(rows[1]).getByRole("button", { name: "Remove: 20 Dec to 2 Jan 2027" })).toBeInTheDocument();
});

test("away dates: adding opens the fields in the card and saves them with the chosen reason", async () => {
  let rows: AbsenceOut[] = [];
  const saved: AbsenceOut = { id: 53, start_day: "2026-12-01", end_day: "2026-12-04", reason: "Travelling", in_progress: true };
  const api = awayApi({
    "GET /api/seniors/211/absences": () => rows,
    "POST /api/seniors/211/absences": () => {
      rows = [saved];
      return reply(201, saved);
    },
  });
  const card = await awayCard();
  await userEvent.click(await card.findByRole("button", { name: "Add away dates" }));
  const first = card.getByLabelText("First day away");
  expect(first).toHaveValue("2026-12-01");
  expect(first).toHaveFocus();
  setDate(card.getByLabelText("Last day away"), "2026-12-04");
  await userEvent.selectOptions(card.getByLabelText("Reason (optional)"), "Travelling");
  expect(card.getByRole("button", { name: "Save away dates" })).toHaveClass("btn-primary");
  await userEvent.click(card.getByRole("button", { name: "Save away dates" }));

  expect(await card.findByText(awayDays("1 Dec to 4 Dec"))).toBeInTheDocument();
  expect(requestsTo(api, "POST /api/seniors/211/absences")).toEqual([
    { start_day: "2026-12-01", end_day: "2026-12-04", reason: "Travelling" },
  ]);
  expect(card.queryByLabelText("First day away")).not.toBeInTheDocument();
  await waitFor(() => expect(card.getByRole("button", { name: "Add away dates" })).toHaveFocus());
});

test("away dates: a refused range is said beside the last day, and Cancel closes the form", async () => {
  const api = awayApi({ "POST /api/seniors/211/absences": reply(422, { error: "too_long", message: "refused" }) });
  const card = await awayCard();
  await userEvent.click(await card.findByRole("button", { name: "Add away dates" }));
  setDate(card.getByLabelText("Last day away"), "2027-03-01");
  await userEvent.click(card.getByRole("button", { name: "Save away dates" }));
  const last = card.getByLabelText("Last day away");
  await waitFor(() => expect(last).toHaveAccessibleDescription("Choose 60 days or fewer"));
  expect(last).toHaveFocus();
  await userEvent.click(card.getByRole("button", { name: "Cancel" }));
  expect(card.queryByLabelText("Last day away")).not.toBeInTheDocument();
  expect(requestsTo(api, "POST /api/seniors/211/absences")).toHaveLength(1);
});

test("away dates: End today asks first in words, then ends the period", async () => {
  let rows = [IN_PROGRESS];
  const api = awayApi({
    "GET /api/seniors/211/absences": () => rows,
    "DELETE /api/seniors/211/absences/51": () => {
      rows = [{ ...IN_PROGRESS, end_day: "2026-12-01" }];
      return reply(204);
    },
  });
  const card = await awayCard();
  await userEvent.click(await card.findByRole("button", { name: "End today: 30 Nov to 3 Dec" }));
  expect(card.getByText("Check-ins start again tomorrow")).toBeInTheDocument();
  expect(requestsTo(api, "DELETE /api/seniors/211/absences/51")).toHaveLength(0);
  await userEvent.click(card.getByRole("button", { name: "Yes, end today" }));

  expect(await card.findByText(awayDays("30 Nov to 1 Dec"))).toBeInTheDocument();
  expect(card.getByText("Away, ends today")).toBeInTheDocument();
  expect(card.queryByRole("button", { name: /End today/ })).not.toBeInTheDocument();
  expect(requestsTo(api, "DELETE /api/seniors/211/absences/51")).toHaveLength(1);
});

test("away dates: Remove asks first, and Keep leaves the period", async () => {
  const api = awayApi({ "GET /api/seniors/211/absences": [LATER] });
  const card = await awayCard();
  await userEvent.click(await card.findByRole("button", { name: "Remove: 20 Dec to 2 Jan 2027" }));
  expect(card.getByText("Check-ins will be asked for on these days")).toBeInTheDocument();
  await userEvent.click(card.getByRole("button", { name: "Keep" }));
  expect(card.getByRole("button", { name: "Remove: 20 Dec to 2 Jan 2027" })).toBeInTheDocument();
  expect(requestsTo(api, "DELETE /api/seniors/211/absences/52")).toHaveLength(0);
});

test("away dates that cannot be loaded say so", async () => {
  awayApi({ "GET /api/seniors/211/absences": reply(500, { error: "server_error", message: "boom" }) });
  const card = await awayCard();
  expect(await card.findByRole("alert")).toHaveTextContent("We cannot load the away dates right now");
  expect(card.getByRole("button", { name: "Try again" })).toBeInTheDocument();
});

test("away dates: a period that overlaps a saved one is refused in words beside the dates", async () => {
  awayApi({ "POST /api/seniors/211/absences": reply(409, { error: "overlaps", message: "refused" }) });
  const card = await awayCard();
  await userEvent.click(await card.findByRole("button", { name: "Add away dates" }));
  setDate(card.getByLabelText("Last day away"), "2026-12-04");
  await userEvent.click(card.getByRole("button", { name: "Save away dates" }));
  const last = card.getByLabelText("Last day away");
  await waitFor(() => expect(last).toHaveAccessibleDescription("These dates overlap an away period that is already saved"));
  expect(last).toHaveAttribute("aria-invalid", "true");
});

test("away dates: Save is the primary unless the missed check-in question is showing", async () => {
  awayApi();
  const view = await awayCard();
  await userEvent.click(await view.findByRole("button", { name: "Add away dates" }));
  expect(view.getByRole("button", { name: "Save away dates" })).toHaveClass("btn-primary");
  cleanup();
  vi.unstubAllGlobals();

  awayApi({ "GET /api/family/seniors": [ALERTED] });
  const card = await awayCard();
  await userEvent.click(await card.findByRole("button", { name: "Add away dates" }));
  expect(card.getByRole("button", { name: "Save away dates" })).toHaveClass("btn-secondary");
  expect(card.getByRole("button", { name: "Save away dates" })).not.toHaveClass("btn-primary");
  const primaries = main().getAllByRole("button").filter((b) => b.classList.contains("btn-primary"));
  expect(primaries.map((b) => b.textContent)).toEqual(["I reached them, they're OK"]);
});

test("away dates: beside the missed check-in question, a row's confirmation is not primary either", async () => {
  awayApi({ "GET /api/family/seniors": [ALERTED], "GET /api/seniors/211/absences": [LATER] });
  const card = await awayCard();
  await userEvent.click(await card.findByRole("button", { name: "Remove: 20 Dec to 2 Jan 2027" }));
  expect(card.getByRole("button", { name: "Yes, remove" })).toHaveClass("btn-secondary");
  const primaries = main().getAllByRole("button").filter((b) => b.classList.contains("btn-primary"));
  expect(primaries.map((b) => b.textContent)).toEqual(["I reached them, they're OK"]);
});

test("away dates: the last day starts as the first and follows it when the first is moved past it", async () => {
  awayApi();
  const card = await awayCard();
  await userEvent.click(await card.findByRole("button", { name: "Add away dates" }));
  expect(card.getByLabelText("Last day away")).toHaveValue("2026-12-01");
  setDate(card.getByLabelText("First day away"), "2026-12-06");
  expect(card.getByLabelText("Last day away")).toHaveValue("2026-12-06");
});

test("away dates: an away day from today waits for the reply to today's missed check-in", async () => {
  awayApi({ "POST /api/seniors/211/absences": reply(409, { error: "case_open", message: "refused" }) });
  const card = await awayCard();
  await userEvent.click(await card.findByRole("button", { name: "Add away dates" }));
  await userEvent.click(card.getByRole("button", { name: "Save away dates" }));
  const first = card.getByLabelText("First day away");
  await waitFor(() => expect(first).toHaveAccessibleDescription("Reply to today's missed check-in first"));
  expect(first).toHaveFocus();
});

test("away dates: with two seniors each card names whose dates they are", async () => {
  const second = { ...ALL_WELL, senior_id: 212, name: "Lim Ah Kow" };
  awayApi({ "GET /api/family/seniors": [ALL_WELL, second], "GET /api/seniors/212/absences": [] });
  renderAt("/family");
  expect(await main().findByRole("heading", { name: "Away dates for Lim Boon Huat" })).toBeInTheDocument();
  expect(await main().findByRole("heading", { name: "Away dates for Lim Ah Kow" })).toBeInTheDocument();
});

test("away dates: with one senior the heading is just Away dates", async () => {
  awayApi();
  const card = await awayCard();
  expect(card.getByRole("heading", { name: "Away dates" })).toBeInTheDocument();
});

// --- in Chinese ---------------------------------------------------------------------------------------------------

const ZH = { lang: "zh" } as const;
const NAMES = ["Lim Boon Huat", "Lim Mei Ling", "Lim Ah Kow"];

test("the family page in Chinese has no English left: all well, with the days and the legend", async () => {
  familyApi({ "GET /api/family/seniors": [ALL_WELL], "GET /api/me/messages": [] });
  const { container } = renderAt("/family", ZH);
  expect(await main().findByRole("heading", { name: "家属动态" })).toBeInTheDocument();
  const card = within(await main().findByRole("region", { name: "Lim Boon Huat" }));
  expect(card.getByText("已于 07:42 报平安")).toBeInTheDocument();
  const cells = within(card.getByRole("list", { name: "最近 14 天" })).getAllByRole("listitem");
  expect(cells[0]).toHaveTextContent("周三18");
  expect(cells[0]).toHaveAttribute("title", "11月18日周三的状态：已报平安");
  expect(cells[3]).toHaveTextContent("已处理");
  expect(cells[5]).toHaveTextContent("外出");
  const legend = card.getByRole("list", { name: "各日的含义" });
  for (const word of ["已报平安", "已处理", "外出"]) expect(legend).toHaveTextContent(word);
  expect(await main().findByText("还没有通知")).toBeInTheDocument();
  expectNoEnglish(container, NAMES);
});

test("the family page in Chinese has no English left: the other states of today and a senior with no days", async () => {
  const states: [DayState, string][] = [
    ["NOT_YET", "还没有报平安"],
    ["AWAY", "今天外出"],
    ["CENTRE_ALERTED", "中心正在跟进"],
    ["CLOSED", "今天已处理"],
  ];
  for (const [state, words] of states) {
    familyApi({ "GET /api/family/seniors": [senior(state)], "GET /api/me/messages": [] });
    const { container, unmount } = renderAt("/family", ZH);
    expect(await main().findByText(words, { selector: ".today-state span" })).toBeInTheDocument();
    expectNoEnglish(container, NAMES);
    unmount();
  }
  familyApi({ "GET /api/family/seniors": [{ ...senior("NOT_YET"), days: [] }], "GET /api/me/messages": [] });
  const { container } = renderAt("/family", ZH);
  expect(await main().findByText("还没有报平安记录")).toBeInTheDocument();
  expectNoEnglish(container, NAMES);
});

test("the family page in Chinese has no English left: asked to confirm, each answer, and an answer that fails", async () => {
  let fail = true;
  familyApi({
    "GET /api/family/seniors": [ALERTED],
    "GET /api/me/messages": [],
    "POST /api/escalations/77/family-reply": () =>
      fail ? reply(500, { error: "boom", message: "boom" }) : { id: 77, family_reply: "reached_ok" },
  });
  const { container } = renderAt("/family", ZH);
  const banner = within(await main().findByRole("region", { name: "Lim Boon Huat 今天没有报平安" }));
  expect(banner.getByRole("heading")).toHaveTextContent("Lim Boon Huat 今天没有报平安。您能联系上吗？");
  expect(banner.getByRole("button", { name: "我联系上了，长者平安" })).toBeInTheDocument();
  expect(banner.getByRole("button", { name: "我联系不上" })).toBeInTheDocument();
  await userEvent.click(banner.getByRole("button", { name: "我联系上了，长者平安" }));
  expect(await banner.findByRole("alert")).toHaveTextContent("没能发送您的回复。请再试一次");
  expectNoEnglish(container, NAMES);
  fail = false;
  await userEvent.click(banner.getByRole("button", { name: "我联系上了，长者平安" }));
  expect(await main().findByText("谢谢您。我们已通知中心")).toBeInTheDocument();
});

test("the family page in Chinese has no English left: told the centre they could not reach, and an answer already settled", async () => {
  familyApi({
    "GET /api/family/seniors": [senior("FAMILY_ALERTED", 77, null, "not_reached")],
    "GET /api/me/messages": [],
    "POST /api/escalations/77/family-reply": reply(409, { error: "conflict", message: "done" }),
  });
  const { container } = renderAt("/family", ZH);
  expect(await main().findByRole("heading", { name: "您说联系不上长者。中心正在跟进" })).toBeInTheDocument();
  await userEvent.click(main().getByRole("button", { name: "我现在联系上了，长者平安" }));
  expect(await main().findByRole("alert")).toHaveTextContent("这件事已经处理完了");
  expectNoEnglish(container, NAMES);
});

test("the family page in Chinese has no English left: nobody linked, and a load that fails", async () => {
  familyApi({ "GET /api/family/seniors": [], "GET /api/me/messages": [] });
  const first = renderAt("/family", ZH);
  expect(await main().findByText("您的账户还没有关联任何长者")).toBeInTheDocument();
  expect(main().getByText("长者同意后，中心会为您添加这位长者")).toBeInTheDocument();
  expectNoEnglish(first.container, NAMES);
  first.unmount();

  familyApi({ "GET /api/family/seniors": reply(500, { error: "boom", message: "boom" }), "GET /api/me/messages": [] });
  const second = renderAt("/family", ZH);
  expect(await main().findByRole("alert")).toHaveTextContent("现在无法加载今天的消息。请稍后再试");
  expect(main().getByRole("button", { name: "再试一次" })).toBeInTheDocument();
  expectNoEnglish(second.container, NAMES);
});

test("the family page in Chinese has no English left: away dates, empty, listed, adding and refused", async () => {
  const second = { ...ALL_WELL, senior_id: 212, name: "Lim Ah Kow" };
  awayApi({
    "GET /api/family/seniors": [ALL_WELL, second],
    "GET /api/seniors/211/absences": [IN_PROGRESS, { ...LATER, reason: "Travelling" }],
    "GET /api/seniors/212/absences": [],
    "POST /api/seniors/211/absences": reply(409, { error: "case_open", message: "refused" }),
  });
  const { container } = renderAt("/family", ZH);
  const empty = within(await main().findByRole("region", { name: "Lim Ah Kow 的外出日期" }));
  expect(await empty.findByText("没有外出日期")).toBeInTheDocument();
  const card = within(await main().findByRole("region", { name: "Lim Boon Huat 的外出日期" }));
  const rows = within(await card.findByRole("list")).getAllByRole("listitem");
  expect(rows[0]).toHaveTextContent("11月30日至12月3日");
  expect(rows[0]).toHaveTextContent("住院");
  expect(rows[1]).toHaveTextContent("旅行");
  await userEvent.click(card.getByRole("button", { name: "添加外出日期" }));
  await userEvent.click(card.getByRole("button", { name: "保存外出日期" }));
  const first = card.getByLabelText("外出第一天");
  await waitFor(() => expect(first).toHaveAccessibleDescription("请先回复今天未报平安的询问"));
  expectNoEnglish(container, NAMES);
});

test("the family page in Chinese says 尚未报平安 on the pending day and its legend entry, not the missed-check-in word", async () => {
  familyApi({ "GET /api/family/seniors": [senior("NOT_YET")], "GET /api/me/messages": [] });
  renderAt("/family", ZH);
  const card = within(await main().findByRole("region", { name: "Lim Boon Huat" }));
  const cells = within(card.getByRole("list", { name: "最近 14 天" })).getAllByRole("listitem");
  expect(cells[13]).toHaveTextContent("尚未报平安");
  expect(cells[13]).not.toHaveTextContent(/(?<!尚)未报平安/);
  const legend = card.getByRole("list", { name: "各日的含义" });
  expect(legend).toHaveTextContent("尚未报平安");
});

// --- Task 10: the band, a card led by today's state, the question first ------------------------------------------

/** `a` comes before `b` in the page. */
function before(a: Element, b: Element): boolean {
  return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

test("each page's title is in its band: the family page's, under the sky of the centre's hour with its scene", async () => {
  familyApi({ "GET /api/family/seniors": [ALL_WELL], "GET /api/me/messages": [] });
  renderAt("/family");
  const h1 = await main().findByRole("heading", { level: 1, name: "Family updates" });
  expect(main().getAllByRole("heading", { level: 1 })).toHaveLength(1);
  const band = h1.closest(".page-band");
  expect(band).not.toBeNull();
  expect(band).toHaveTextContent("Their check-ins, day by day");
  // The centre's clock reads 09:15 in Singapore: the morning sky, and the scene of the same hour.
  await waitFor(() => expect(band).toHaveClass("page-band-morning"));
  expect(band!.querySelector("svg.picture-scene")).toHaveAttribute("data-time", "morning");
});

test("a senior's card is led by today's state, in words with its mark and its tint; the name, then the 14 days", async () => {
  familyApi({ "GET /api/family/seniors": [senior("CENTRE_ALERTED")], "GET /api/me/messages": [] });
  renderAt("/family");
  const region = await main().findByRole("region", { name: "Lim Boon Huat" });
  const lead = region.firstElementChild!;
  expect(lead).toHaveClass("state-centre");
  expect(lead).toHaveTextContent("The centre is following up");
  expect(lead.querySelector("svg")).not.toBeNull();
  const name = within(region).getByRole("heading", { level: 2, name: "Lim Boon Huat" });
  expect(before(lead.querySelector("svg")!, name)).toBe(true);
  expect(before(name, within(region).getByRole("list", { name: "Last 14 days" }))).toBe(true);
});

test("asked to confirm: the question and its two answers come first after the band, with the telephone", async () => {
  familyApi({ "GET /api/family/seniors": [ALERTED], "GET /api/me/messages": [] });
  const { container } = renderAt("/family");
  const banner = await main().findByRole("region", { name: "Lim Boon Huat has not checked in today" });
  const band = container.querySelector(".page-band")!;
  const card = main().getByRole("region", { name: "Lim Boon Huat" });
  expect(before(band, banner)).toBe(true);
  expect(before(banner, card)).toBe(true);
  // Nothing that can be read or pressed stands between the band and the question.
  const between = Array.from(container.querySelectorAll("main *")).filter((el) => before(band, el) && before(el, banner) && !band.contains(el));
  expect(between.filter((el) => el.matches("button, a, h1, h2, h3, p, li"))).toEqual([]);
  expect(banner.querySelector('svg[data-picture="telephone"]')).toHaveAttribute("aria-hidden", "true");
});

test("no one linked yet: the empty state carries a picture, not an icon in a box", async () => {
  familyApi({ "GET /api/family/seniors": [], "GET /api/me/messages": [] });
  renderAt("/family");
  const title = await main().findByText("No one is linked to your account yet");
  const panel = title.closest(".empty-state")!;
  expect(panel.querySelector("svg.picture-spot")).toHaveAttribute("aria-hidden", "true");
});

// --- Task 10, fix round 1: while the family is asked, the question is the only yellow, and first on a phone --------

test("while the family is asked, the band takes the day sky and gives its scene up on a phone", async () => {
  // The centre's clock reads 09:15: the morning sky, unless the family is being asked.
  familyApi({ "GET /api/family/seniors": [ALERTED], "GET /api/me/messages": [] });
  renderAt("/family");
  await main().findByRole("region", { name: "Lim Boon Huat has not checked in today" });
  const band = main().getByRole("heading", { level: 1 }).closest(".page-band")!;
  await waitFor(() => expect(band).toHaveClass("page-band-day"));
  expect(band.querySelector("svg.picture-scene")).toHaveAttribute("data-time", "day");
  // action-first: the stylesheet hides the band's scene at 640px or less, so the question starts near the top
  expect(band).toHaveClass("action-first");
});

test("not asked, the band keeps the sky of the hour and its scene", async () => {
  familyApi({ "GET /api/family/seniors": [ALL_WELL], "GET /api/me/messages": [] });
  renderAt("/family");
  await main().findByText("Checked in at 07:42");
  const band = main().getByRole("heading", { level: 1 }).closest(".page-band")!;
  await waitFor(() => expect(band).toHaveClass("page-band-morning"));
  expect(band).not.toHaveClass("action-first");
});

test("returning to Family shows a new alert and notice without losing an away-date draft", async () => {
  let alerted = false;
  familyApi({
    "GET /api/family/seniors": () => [alerted ? ALERTED : senior("WAITING")],
    "GET /api/me/messages": () => (alerted ? NOTICES : []),
  });
  const card = await awayCard();
  await userEvent.click(await card.findByRole("button", { name: "Add away dates" }));
  setDate(card.getByLabelText("Last day away"), "2026-12-04");
  expect(main().getByText("No notices yet")).toBeInTheDocument();

  alerted = true;
  fireEvent.focus(window);
  expect(await main().findByRole("button", { name: "I can't reach them" })).toBeInTheDocument();
  expect(await main().findByText("Seventh")).toBeInTheDocument();
  expect(card.getByLabelText("Last day away")).toHaveValue("2026-12-04");
});

describe("family updates from another device", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function advance(ms = 30_000) {
    await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  }

  function reads(api: ReturnType<typeof familyApi>) {
    return ["GET /api/family/seniors", "GET /api/me/messages"].map((path) => requestsTo(api, path).length);
  }

  test("a new question and notice arrive without a tab switch or losing an away-date draft", async () => {
    let alerted = false;
    const api = familyApi({
      "GET /api/family/seniors": () => [alerted ? ALERTED : senior("WAITING")],
      "GET /api/me/messages": () => alerted ? NOTICES : [],
    });
    const card = await awayCard();
    fireEvent.click(await card.findByRole("button", { name: "Add away dates" }));
    const last = card.getByLabelText("Last day away");
    setDate(last, "2026-12-04");
    last.focus();
    alerted = true;
    await advance(15_000);
    expect(reads(api)).toEqual([1, 1]);
    await advance(15_000);
    expect(reads(api)).toEqual([2, 2]);
    expect(main().getByRole("button", { name: "I can't reach them" })).toBeInTheDocument();
    expect(main().getByText("Lim Boon Huat has not checked in today")).toHaveAttribute("aria-live", "polite");
    expect(main().getAllByText("Seventh")).toHaveLength(1);
    expect(card.getByLabelText("Last day away")).toHaveValue("2026-12-04");
    expect(last).toHaveFocus();
    expect(requestsTo(api, "GET /api/seniors/211/absences")).toHaveLength(1);
  });

  test("a hidden tab stops polling, focus refreshes both feeds, and leaving removes both timers", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    const api = awayApi();
    const { unmount } = renderAt("/family");
    await main().findByText("Checked in at 07:42");
    hidden.mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    await advance(90_000);
    expect(reads(api)).toEqual([1, 1]);
    hidden.mockReturnValue(false);
    fireEvent(document, new Event("visibilitychange"));
    fireEvent.focus(window);
    await advance(30_000);
    expect(reads(api)).toEqual([3, 3]);
    unmount();
    await advance(60_000);
    expect(reads(api)).toEqual([3, 3]);
  });

  test("a slow notices response never overlaps the next poll or holds back a new question", async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    let alerted = false;
    const api = familyApi({
      "GET /api/family/seniors": () => [alerted ? ALERTED : senior("WAITING")],
      "GET /api/me/messages": async () => {
        if (!alerted) return [];
        await pending;
        return NOTICES;
      },
    });
    renderAt("/family");
    await main().findByText("No notices yet");
    alerted = true;
    await advance(60_000);
    expect(reads(api)).toEqual([3, 2]);
    expect(main().getByRole("button", { name: "I can't reach them" })).toBeInTheDocument();
    await act(async () => { release(); });
    expect(main().getByText("Seventh")).toBeInTheDocument();
  });

  test("leaving the foreground cancels a slow poll and its late response cannot undo a newer answer", async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    let reads = 0;
    let signal: AbortSignal | null | undefined;
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    familyApi({
      "GET /api/family/seniors": async (_body: unknown, init: RequestInit) => {
        if (++reads === 1) return [senior("WAITING")];
        if (reads > 2) return [ALL_WELL];
        signal = init.signal;
        await pending;
        return [ALERTED];
      },
      "GET /api/me/messages": [],
    });
    renderAt("/family");
    await main().findByText("Not checked in yet");
    await advance();
    hidden.mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    expect(signal?.aborted).toBe(true);
    hidden.mockReturnValue(false);
    fireEvent(document, new Event("visibilitychange"));
    fireEvent.focus(window);
    await main().findByText("Checked in at 07:42");
    await act(async () => { release(); });
    expect(main().getByText("Checked in at 07:42")).toBeInTheDocument();
    expect(main().queryByRole("button", { name: "I can't reach them" })).toBeNull();
  });

  test("failed polls keep the last successful feeds without repeated alerts and recover on their own", async () => {
    let fail = false;
    let done = false;
    const api = familyApi({
      "GET /api/family/seniors": () => fail ? reply(503, {}) : [done ? ALL_WELL : ALERTED],
      "GET /api/me/messages": () => fail ? reply(503, {}) : done ? [] : NOTICES,
    });
    renderAt("/family");
    await main().findByText("Seventh");
    fail = true;
    await advance(60_000);
    expect(reads(api)).toEqual([3, 3]);
    expect(main().getByText("Seventh")).toBeInTheDocument();
    expect(main().getByRole("button", { name: "I can't reach them" })).toBeInTheDocument();
    expect(main().queryByRole("alert")).toBeNull();
    // A foreground refresh still offers a retry without clearing the last successful results.
    await act(async () => { fireEvent.focus(window); });
    expect(main().getAllByRole("alert")).toHaveLength(2);
    expect(main().getByText("Seventh")).toBeInTheDocument();
    fail = false;
    done = true;
    await advance();
    expect(main().queryByRole("alert")).toBeNull();
    expect(main().getByText("No notices yet")).toBeInTheDocument();
    expect(main().getByText("Checked in at 07:42")).toBeInTheDocument();
  });

  test("an expired prompt stays disabled when the reload fails, then polling picks up the new case", async () => {
    let reads = 0;
    familyApi({
      "GET /api/family/seniors": () => {
        if (++reads === 1) return [ALERTED];
        return reads === 2 ? reply(503) : [nextDaySenior("FAMILY_ALERTED", 78)];
      },
      "GET /api/me/messages": [],
      "POST /api/escalations/77/family-reply": reply(409, { error: "family_prompt_expired", message: "Expired" }),
    });
    renderAt("/family");
    fireEvent.click(await main().findByRole("button", { name: "I can't reach them" }));
    await waitFor(() => expect(main().getAllByRole("alert")).toHaveLength(2));
    expect(main().getByText(/The request for 1 Dec has expired/)).toHaveTextContent("Your reply was not saved. Please contact the centre");
    expect(main().queryByText("This has already been settled")).toBeNull();
    expect(main().queryByRole("button", { name: "I can't reach them" })).toBeNull();
    await advance();
    expect(main().getByRole("button", { name: "I can't reach them" })).toBeEnabled();
  });

  test("a successful reply cannot be sent twice on reload failure or carried into a new day", async () => {
    let reads = 0;
    familyApi({
      "GET /api/family/seniors": () => {
        if (++reads === 1) return [ALERTED];
        return reads === 2 ? reply(503) : [nextDaySenior("FAMILY_ALERTED", 78)];
      },
      "GET /api/me/messages": [],
      "POST /api/escalations/77/family-reply": { id: 77, family_reply: "reached_ok" },
    });
    renderAt("/family");
    fireEvent.click(await main().findByRole("button", { name: "I reached them, they're OK" }));
    await main().findByRole("alert");
    expect(main().getByText("Thank you. We have told the centre")).toBeInTheDocument();
    expect(main().queryByRole("button", { name: "I can't reach them" })).toBeNull();
    await advance();
    expect(main().queryByText("Thank you. We have told the centre")).toBeNull();
    expect(main().getByRole("button", { name: "I can't reach them" })).toBeEnabled();
  });

  test("polls pause during a reply and resume after the normal post-save refresh", async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    let done = false;
    const api = familyApi({
      "GET /api/family/seniors": () => [done ? senior("CLOSED") : ALERTED],
      "GET /api/me/messages": [],
      "POST /api/escalations/77/family-reply": async () => {
        await pending;
        done = true;
        return { id: 77, family_reply: "reached_ok" };
      },
    });
    renderAt("/family");
    fireEvent.click(await main().findByRole("button", { name: "I reached them, they're OK" }));
    await advance(60_000);
    expect(reads(api)).toEqual([1, 1]);
    await act(async () => { release(); });
    expect(reads(api)).toEqual([2, 2]);
    expect(main().getByText("Settled today")).toBeInTheDocument();
    await advance();
    expect(reads(api)).toEqual([3, 3]);
  });
});
