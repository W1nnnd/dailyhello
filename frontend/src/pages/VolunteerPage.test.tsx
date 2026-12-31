import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { VolunteerTaskOut } from "../api/types";
import { renderAt, signedInAs } from "../test/app";
import { testUser } from "../test/users";
import { expectNoEnglish } from "../test/chinese";
import { askedIn, reply, requestsTo } from "../test/mockApi";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const AHMAD = testUser({ id: 13, name: "Ahmad Ismail", role: "volunteer", centre_id: 1 });

/** "12:10" → the UTC instant of that Singapore time on 1 Dec 2026. */
function sgt(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(2026, 11, 1, h - 8, m)).toISOString();
}

const MEAL: VolunteerTaskOut = {
  id: 31,
  kind: "meal",
  senior_name: "Tan Ah Mei",
  address: "Blk 85 Redhill Lane #05-12",
  window_start: sgt("12:00"),
  window_end: sgt("13:00"),
  items: [],
  meal: "Fishball noodles from Ah Seng, Redhill Food Centre",
  care_note: null,
  status: "assigned",
};
const VISIT: VolunteerTaskOut = {
  id: 32,
  kind: "visit",
  senior_name: "Lim Boon Huat",
  address: "Blk 79 Redhill Lane #08-03",
  window_start: sgt("10:10"),
  window_end: sgt("12:10"),
  items: [],
  meal: null,
  care_note: "Ring the bell and wait a while; he walks slowly",
  status: "assigned",
};
const GOODS: VolunteerTaskOut = {
  id: 33,
  kind: "goods",
  senior_name: "Wong Siew Lan",
  address: "Blk 115 Bukit Merah View #03-40",
  window_start: sgt("14:00"),
  window_end: sgt("17:00"),
  items: ["Rice (5 kg bag) × 1", "Cooking oil (2 L) × 1"],
  meal: null,
  care_note: null,
  status: "assigned",
};

function main() {
  return within(screen.getByRole("main"));
}

async function cards() {
  return within(await main().findByRole("list", { name: "My tasks" })).getAllByRole("article");
}

function withTasks(tasks: () => VolunteerTaskOut[], routes: Record<string, unknown> = {}) {
  return signedInAs(AHMAD, { "GET /api/me/tasks": tasks, "GET /api/me/messages": [], ...routes });
}

test("one card per task, earliest first, with the kind, who, where, when, what to bring and the care note", async () => {
  withTasks(() => [MEAL, GOODS, VISIT]); // not in time order: the page sorts
  renderAt("/volunteer");
  expect(await main().findByRole("heading", { name: "My tasks", level: 1 })).toBeInTheDocument();
  const [visit, meal, goods] = await cards();

  expect(visit).toHaveTextContent("Home visit");
  expect(within(visit).getByRole("heading", { name: "Lim Boon Huat" })).toBeInTheDocument();
  expect(visit).toHaveTextContent("Blk 79 Redhill Lane #08-03");
  expect(visit).toHaveTextContent("by 12:10 today");
  const note = within(visit).getByRole("note");
  expect(note).toHaveTextContent("Before you knock");
  expect(note).toHaveTextContent("Ring the bell and wait a while; he walks slowly");

  expect(meal).toHaveTextContent("Meal delivery");
  expect(meal).toHaveTextContent("between 12:00 and 13:00");
  expect(meal).toHaveTextContent("Fishball noodles from Ah Seng, Redhill Food Centre");
  expect(within(meal).queryByRole("note")).not.toBeInTheDocument();

  expect(goods).toHaveTextContent("Goods delivery");
  expect(goods).toHaveTextContent("between 14:00 and 17:00");
  expect(within(goods).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
    "Rice (5 kg bag) × 1",
    "Cooking oil (2 L) × 1",
  ]);
  // One primary on the screen: the first card's Done, the task to do next (Task 16, W3).
  expect(within(visit).getByRole("button", { name: "Done" })).toHaveClass("btn-primary");
  for (const card of [meal, goods]) {
    expect(within(card).getByRole("button", { name: "Done" })).toHaveClass("btn-secondary");
    expect(within(card).getByRole("button", { name: "Done" })).not.toHaveClass("btn-primary");
  }
  for (const card of [visit, meal, goods]) {
    expect(within(card).getByRole("button", { name: "Couldn't finish" })).toHaveClass("btn-secondary");
  }
});

test("a delivery window that runs over several days gives its last day", async () => {
  // Goods allocated on 30 Nov may be delivered up to 18:00 on 2 Dec.
  const later = { ...GOODS, window_start: sgt("10:15").replace("12-01", "11-30"), window_end: sgt("18:00").replace("12-01", "12-02") };
  withTasks(() => [later]);
  renderAt("/volunteer");
  const [goods] = await cards();
  expect(goods).toHaveTextContent("by 18:00 on 2 Dec");
  expect(goods).not.toHaveTextContent("between");
});

test.each([
  ["Yes, I saw them and they were well", true, "Note (optional)"],
  ["No. I did not see them, or they were not well", false, "What you found"],
])("Done, then “%s”, posts seen_well %s with the note, and the card leaves the list", async (answer, seenWell, noteLabel) => {
  let tasks = [VISIT, MEAL];
  const fetchMock = withTasks(() => tasks, {
    "POST /api/tasks/32/done": () => {
      tasks = [MEAL];
      return { ...VISIT, status: "done", address: null, care_note: null };
    },
  });
  renderAt("/volunteer");
  const [visit] = await cards();
  await userEvent.click(within(visit).getByRole("button", { name: "Done" }));

  const question = within(visit).getByRole("group", { name: "Did you see them, and were they well?" });
  await userEvent.click(within(question).getByRole("radio", { name: answer }));
  await userEvent.type(within(visit).getByLabelText(noteLabel), "Phone was flat");
  await userEvent.click(within(visit).getByRole("button", { name: "Save" }));

  expect(await main().findByText("Saved. Thank you")).toBeInTheDocument();
  expect(requestsTo(fetchMock, "POST /api/tasks/32/done")).toEqual([{ seen_well: seenWell, note: "Phone was flat" }]);
  const left = await cards();
  expect(left).toHaveLength(1);
  expect(left[0]).toHaveTextContent("Tan Ah Mei");
});

test("Done without an answer asks for one and posts nothing; a blank note is not sent", async () => {
  const fetchMock = withTasks(() => [VISIT], { "POST /api/tasks/32/done": { ...VISIT, status: "done" } });
  renderAt("/volunteer");
  const [visit] = await cards();
  await userEvent.click(within(visit).getByRole("button", { name: "Done" }));
  await userEvent.click(within(visit).getByRole("button", { name: "Save" }));
  expect(within(visit).getByRole("alert")).toHaveTextContent("Please choose one");
  expect(requestsTo(fetchMock, "POST /api/tasks/32/done")).toEqual([]);

  await userEvent.click(within(visit).getByRole("radio", { name: "Yes, I saw them and they were well" }));
  await userEvent.click(within(visit).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(requestsTo(fetchMock, "POST /api/tasks/32/done")).toEqual([{ seen_well: true }]));
});

test("Couldn't finish needs a reason before anything is posted", async () => {
  let tasks = [VISIT];
  const fetchMock = withTasks(() => tasks, {
    "POST /api/tasks/32/failed": () => {
      tasks = [];
      return { ...VISIT, status: "failed" };
    },
  });
  renderAt("/volunteer");
  const [visit] = await cards();
  await userEvent.click(within(visit).getByRole("button", { name: "Couldn't finish" }));
  const reason = within(visit).getByLabelText("What happened?");
  expect(reason).toBeRequired();

  await userEvent.type(reason, "   ");
  await userEvent.click(within(visit).getByRole("button", { name: "Save" }));
  expect(within(visit).getByRole("alert")).toHaveTextContent("Please say what happened");
  expect(requestsTo(fetchMock, "POST /api/tasks/32/failed")).toEqual([]);

  await userEvent.clear(reason);
  await userEvent.type(reason, "No one answered the door");
  await userEvent.click(within(visit).getByRole("button", { name: "Save" }));
  expect(await main().findByText("Saved. Thank you")).toBeInTheDocument();
  expect(requestsTo(fetchMock, "POST /api/tasks/32/failed")).toEqual([{ reason: "No one answered the door" }]);
});

test("while one card answers, the other cards' actions wait, and Cancel frees them", async () => {
  withTasks(() => [VISIT, MEAL]);
  renderAt("/volunteer");
  const [visit, meal] = await cards();
  await userEvent.click(within(visit).getByRole("button", { name: "Done" }));
  await userEvent.type(within(visit).getByLabelText("Note (optional)"), "Half a note");
  expect(within(meal).getByRole("button", { name: "Done" })).toBeDisabled();
  expect(within(meal).getByRole("button", { name: "Couldn't finish" })).toBeDisabled();
  await userEvent.click(within(meal).getByRole("button", { name: "Couldn't finish" }));
  expect(within(visit).getByLabelText("Note (optional)")).toHaveValue("Half a note");
  expect(within(meal).queryByLabelText("What happened?")).not.toBeInTheDocument();

  await userEvent.click(within(visit).getByRole("button", { name: "Cancel" }));
  expect(within(visit).queryByRole("group")).not.toBeInTheDocument();
  expect(within(meal).getByRole("button", { name: "Done" })).toBeEnabled();
  await userEvent.click(within(meal).getByRole("button", { name: "Couldn't finish" }));
  expect(within(meal).getByLabelText("What happened?")).toBeInTheDocument();
});

test.each([404, 409])("a task that is no longer theirs (%s) says so and reloads the list", async (status) => {
  let tasks = [VISIT, MEAL];
  const fetchMock = withTasks(() => tasks, {
    "POST /api/tasks/32/done": () => {
      tasks = [MEAL];
      return reply(status, { error: status === 404 ? "not_found" : "task_not_open", message: "Gone" });
    },
  });
  renderAt("/volunteer");
  const [visit] = await cards();
  await userEvent.click(within(visit).getByRole("button", { name: "Done" }));
  await userEvent.click(within(visit).getByRole("radio", { name: "Yes, I saw them and they were well" }));
  await userEvent.click(within(visit).getByRole("button", { name: "Save" }));

  expect(await main().findByText("This task has changed")).toBeInTheDocument();
  await waitFor(async () => expect(await cards()).toHaveLength(1));
  expect(requestsTo(fetchMock, "GET /api/me/tasks")).toHaveLength(2);
});

test("no tasks: a designed empty state", async () => {
  withTasks(() => []);
  renderAt("/volunteer");
  expect(await main().findByText("No tasks right now")).toBeInTheDocument();
  expect(main().getByText("The centre will send you one when needed")).toBeInTheDocument();
  expect(main().queryByRole("list", { name: "My tasks" })).not.toBeInTheDocument();
});

test("notices show below the tasks, a cancelled visit among them", async () => {
  withTasks(() => [], {
    "GET /api/me/messages": [
      {
        id: 4,
        channel: "in_app",
        body: "Visit to Lim Boon Huat is cancelled: the family has confirmed they are safe.",
        created_at: sgt("10:20"),
        read_at: null,
      },
    ],
  });
  renderAt("/volunteer");
  const notices = within(await main().findByRole("list", { name: "Notices" }));
  expect(notices.getByText(/Visit to Lim Boon Huat is cancelled/)).toBeInTheDocument();
  expect(notices.getByText("1 Dec 2026, 10:20")).toBeInTheDocument();
});

test("a failed load says so and can be tried again", async () => {
  let fail = true;
  withTasks(() => (fail ? (reply(500, { error: "boom", message: "boom" }) as never) : [VISIT]));
  renderAt("/volunteer");
  expect(await main().findByRole("alert")).toHaveTextContent("We cannot load your tasks right now");
  fail = false;
  await userEvent.click(main().getByRole("button", { name: "Try again" }));
  expect(await cards()).toHaveLength(1);
});

// --- Task 16: one primary per screen state (W3); "No" covers "not seen" and "not well", with a required note (W4) ---

function primaries() {
  return main().getAllByRole("button").filter((b) => b.classList.contains("btn-primary"));
}

test("one task: its Done is the one primary button", async () => {
  withTasks(() => [VISIT]);
  renderAt("/volunteer");
  const [visit] = await cards();
  expect(primaries()).toEqual([within(visit).getByRole("button", { name: "Done" })]);
});

test("two tasks: only the first card's Done is primary; the second's is the standard button", async () => {
  withTasks(() => [MEAL, VISIT]);
  renderAt("/volunteer");
  const [visit, meal] = await cards();
  expect(primaries()).toEqual([within(visit).getByRole("button", { name: "Done" })]);
  expect(within(meal).getByRole("button", { name: "Done" })).toHaveClass("btn", "btn-secondary");
});

test.each([
  ["first", "Done"],
  ["second", "Done"],
  ["second", "Couldn't finish"],
])("a %s card in its %s step: that step's Save is the only primary on the page", async (which, action) => {
  withTasks(() => [VISIT, MEAL]);
  renderAt("/volunteer");
  const list = await cards();
  const card = which === "first" ? list[0] : list[1];
  await userEvent.click(within(card).getByRole("button", { name: action }));
  expect(primaries()).toEqual([within(card).getByRole("button", { name: "Save" })]);
});

test("the answers are 'Yes, I saw them and they were well' and 'No. I did not see them, or they were not well'", async () => {
  withTasks(() => [VISIT]);
  renderAt("/volunteer");
  const [visit] = await cards();
  await userEvent.click(within(visit).getByRole("button", { name: "Done" }));
  const question = within(visit).getByRole("group", { name: "Did you see them, and were they well?" });
  expect(within(question).getAllByRole("radio").map((r) => r.closest("label")?.textContent)).toEqual([
    "Yes, I saw them and they were well",
    "No. I did not see them, or they were not well",
  ]);
});

test("'No' makes the note 'What you found' and required: empty, Save says 'Say what you found' beside it", async () => {
  let tasks = [VISIT];
  const fetchMock = withTasks(() => tasks, {
    "POST /api/tasks/32/done": () => {
      tasks = [];
      return { ...VISIT, status: "done" };
    },
  });
  renderAt("/volunteer");
  const [visit] = await cards();
  await userEvent.click(within(visit).getByRole("button", { name: "Done" }));
  expect(within(visit).getByLabelText("Note (optional)")).not.toBeRequired();
  await userEvent.click(within(visit).getByRole("radio", { name: "No. I did not see them, or they were not well" }));
  const note = within(visit).getByLabelText("What you found");
  expect(note).toBeRequired();
  expect(within(visit).queryByLabelText("Note (optional)")).not.toBeInTheDocument();

  await userEvent.type(note, "   ");
  await userEvent.click(within(visit).getByRole("button", { name: "Save" }));
  expect(note).toHaveAccessibleDescription("Say what you found");
  expect(note).toHaveAttribute("aria-invalid", "true");
  expect(note).toHaveFocus();
  expect(requestsTo(fetchMock, "POST /api/tasks/32/done")).toEqual([]);

  await userEvent.clear(note);
  await userEvent.type(note, "Feverish, called the centre");
  await userEvent.click(within(visit).getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(requestsTo(fetchMock, "POST /api/tasks/32/done")).toEqual([
      { seen_well: false, note: "Feverish, called the centre" },
    ]),
  );
});

test("'Yes' keeps the note optional", async () => {
  const fetchMock = withTasks(() => [VISIT], { "POST /api/tasks/32/done": { ...VISIT, status: "done" } });
  renderAt("/volunteer");
  const [visit] = await cards();
  await userEvent.click(within(visit).getByRole("button", { name: "Done" }));
  await userEvent.click(within(visit).getByRole("radio", { name: "Yes, I saw them and they were well" }));
  expect(within(visit).getByLabelText("Note (optional)")).not.toBeRequired();
  await userEvent.click(within(visit).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(requestsTo(fetchMock, "POST /api/tasks/32/done")).toEqual([{ seen_well: true }]));
});

test("a meal delivery's done step asks the same question, which reads for a delivery too", async () => {
  withTasks(() => [MEAL]);
  renderAt("/volunteer");
  const [meal] = await cards();
  await userEvent.click(within(meal).getByRole("button", { name: "Done" }));
  expect(within(meal).getByRole("group", { name: "Did you see them, and were they well?" })).toBeInTheDocument();
});

test("after the first card is saved and leaves, the next card's Done is the primary", async () => {
  let tasks = [VISIT, MEAL];
  withTasks(() => tasks, {
    "POST /api/tasks/32/done": () => {
      tasks = [MEAL];
      return { ...VISIT, status: "done" };
    },
  });
  renderAt("/volunteer");
  const [visit] = await cards();
  await userEvent.click(within(visit).getByRole("button", { name: "Done" }));
  await userEvent.click(within(visit).getByRole("radio", { name: "Yes, I saw them and they were well" }));
  await userEvent.click(within(visit).getByRole("button", { name: "Save" }));
  expect(await main().findByText("Saved. Thank you")).toBeInTheDocument();
  const [meal] = await cards();
  expect(meal).toHaveTextContent("Tan Ah Mei");
  expect(primaries()).toEqual([within(meal).getByRole("button", { name: "Done" })]);
});

// --- in Chinese ---------------------------------------------------------------------------------------------------

const ZH = { lang: "zh" } as const;
const NAMES = ["Ahmad Ismail", "Tan Ah Mei", "Lim Boon Huat", "Wong Siew Lan", "Blk", "Redhill", "Lane", "Bukit", "Merah", "View", "Ah Seng", "Food", "Centre"];
// Server-written wording (the meal, the goods, the care note's own words) arrives in the reader's language.
const MEAL_ZH: VolunteerTaskOut = { ...MEAL, meal: "鱼丸汤面，来自 Ah Seng，Redhill Food Centre" };
const GOODS_ZH: VolunteerTaskOut = { ...GOODS, items: ["白米（5 公斤） × 1", "食用油（2 升） × 1"] };
const VISIT_ZH: VolunteerTaskOut = { ...VISIT, care_note: "请按门铃，多等一会儿，长者走路慢" };

async function zhCards() {
  return within(await main().findByRole("list", { name: "我的任务" })).getAllByRole("article");
}

test("the volunteer page in Chinese has no English left: a visit, a meal delivery and a goods delivery", async () => {
  withTasks(() => [MEAL_ZH, VISIT_ZH, GOODS_ZH]);
  const { container } = renderAt("/volunteer", ZH);
  expect(await main().findByRole("heading", { name: "我的任务" })).toBeInTheDocument();
  const [visit, meal, goods] = await zhCards();
  expect(visit).toHaveTextContent("上门探访");
  expect(visit).toHaveTextContent("今天 12:10 前");
  expect(visit).toHaveTextContent("敲门前请留意");
  expect(meal).toHaveTextContent("送餐");
  expect(meal).toHaveTextContent("取餐并送去");
  expect(meal).toHaveTextContent("12:00 至 13:00");
  expect(goods).toHaveTextContent("物资派送");
  expect(goods).toHaveTextContent("需带上");
  expect(within(goods).getByRole("button", { name: "已完成" })).toBeInTheDocument();
  expect(within(goods).getByRole("button", { name: "未能完成" })).toBeInTheDocument();
  expectNoEnglish(container, NAMES);
});

test("the volunteer page in Chinese has no English left: a delivery that runs over several days, and one with no window", async () => {
  const days = { ...GOODS_ZH, window_start: sgt("14:00"), window_end: new Date(Date.UTC(2026, 11, 3, 9, 0)).toISOString() };
  const loose = { ...VISIT_ZH, id: 34, window_start: null, window_end: null };
  withTasks(() => [days, loose]);
  const { container } = renderAt("/volunteer", ZH);
  const [first, second] = await zhCards();
  expect(first).toHaveTextContent("12月3日 17:00 前");
  expect(second).toHaveTextContent("今天");
  expectNoEnglish(container, NAMES);
});

test("the volunteer page in Chinese has no English left: the Done step, with each answer and its messages", async () => {
  withTasks(() => [VISIT_ZH], { "POST /api/tasks/32/done": reply(422, { error: "note_required", message: "x" }) });
  const { container } = renderAt("/volunteer", ZH);
  const [visit] = await zhCards();
  await userEvent.click(within(visit).getByRole("button", { name: "已完成" }));
  const question = within(within(visit).getByRole("group", { name: "您见到长者了吗？长者状况好吗？" }));
  expect(question.getByRole("radio", { name: "是，我见到了长者，状况良好" })).toBeInTheDocument();
  expect(within(visit).getByLabelText("备注（可选）")).toBeInTheDocument();
  await userEvent.click(within(visit).getByRole("button", { name: "保存" }));
  expect(within(visit).getByRole("alert")).toHaveTextContent("请选择一项");
  expectNoEnglish(container, NAMES);

  await userEvent.click(question.getByRole("radio", { name: "否。我没有见到长者，或长者状况不好" }));
  expect(within(visit).getByLabelText("您看到的情况")).toBeRequired();
  await userEvent.click(within(visit).getByRole("button", { name: "保存" }));
  expect(await within(visit).findByText("请写下您看到的情况")).toBeInTheDocument();
  expect(within(visit).getByRole("button", { name: "取消" })).toBeInTheDocument();
  expectNoEnglish(container, NAMES);
});

test("the volunteer page in Chinese has no English left: the could-not-complete form, a failed save and a changed task", async () => {
  let status = 500;
  withTasks(() => [VISIT_ZH], {
    "POST /api/tasks/32/failed": () => reply(status, { error: status === 404 ? "not_found" : "boom", message: "x" }),
  });
  const { container } = renderAt("/volunteer", ZH);
  const [visit] = await zhCards();
  await userEvent.click(within(visit).getByRole("button", { name: "未能完成" }));
  expect(within(visit).getByLabelText("发生了什么？")).toBeInTheDocument();
  await userEvent.click(within(visit).getByRole("button", { name: "保存" }));
  expect(within(visit).getByRole("alert")).toHaveTextContent("请说明发生了什么");
  expectNoEnglish(container, NAMES);

  await userEvent.type(within(visit).getByLabelText("发生了什么？"), "没人应门");
  await userEvent.click(within(visit).getByRole("button", { name: "保存" }));
  expect(await within(visit).findByRole("alert")).toHaveTextContent("没能保存。请再试一次");
  expectNoEnglish(container, NAMES);

  status = 404;
  await userEvent.click(within(visit).getByRole("button", { name: "保存" }));
  expect(await main().findByRole("alert")).toHaveTextContent("这项任务已有变动");
  expectNoEnglish(container, NAMES);
});

test("the volunteer page in Chinese has no English left: saved, no task, and a load that fails", async () => {
  let tasks = [VISIT_ZH];
  withTasks(() => tasks, { "POST /api/tasks/32/done": () => ((tasks = []), { ...VISIT_ZH, status: "done" }) });
  const first = renderAt("/volunteer", ZH);
  const [visit] = await zhCards();
  await userEvent.click(within(visit).getByRole("button", { name: "已完成" }));
  await userEvent.click(within(visit).getByRole("radio", { name: "是，我见到了长者，状况良好" }));
  await userEvent.click(within(visit).getByRole("button", { name: "保存" }));
  expect(await main().findByText("已保存。谢谢您")).toBeInTheDocument();
  expect(await main().findByText("目前没有任务")).toBeInTheDocument();
  expect(main().getByText("有需要时，中心会安排给您")).toBeInTheDocument();
  expectNoEnglish(first.container, NAMES);
  first.unmount();

  withTasks(() => [], { "GET /api/me/tasks": reply(500, { error: "boom", message: "x" }) });
  const second = renderAt("/volunteer", ZH);
  expect(await main().findByRole("alert")).toHaveTextContent("现在无法加载您的任务。请稍后再试");
  expectNoEnglish(second.container, NAMES);
});

// --- Final review: a switch of language in place ------------------------------------------------------------------

test("a switch of language in place asks again for the tasks, so the server's meal and goods lines follow; a half-typed note stays", async () => {
  // The server writes the meal line and the goods in the language each request asks for.
  withTasks(() => [], {
    "GET /api/me/tasks": (_body: unknown, init: RequestInit) =>
      askedIn(init) === "zh" ? [MEAL_ZH, VISIT, GOODS_ZH] : [MEAL, VISIT, GOODS],
    "PATCH /api/auth/me": { ...AHMAD, language: "zh" },
  });
  const { container } = renderAt("/volunteer");
  const [visit, meal, goods] = await cards();
  expect(meal).toHaveTextContent("Fishball noodles from Ah Seng, Redhill Food Centre");
  expect(goods).toHaveTextContent("Rice (5 kg bag) × 1");
  await userEvent.click(within(visit).getByRole("button", { name: "Couldn't finish" }));
  await userEvent.type(within(visit).getByLabelText("What happened?"), "No one answered");

  await userEvent.click(screen.getByRole("button", { name: "切换到中文" }));
  const [visitZh, mealZh, goodsZh] = await zhCards();
  await waitFor(() => expect(mealZh).toHaveTextContent("鱼丸汤面，来自 Ah Seng，Redhill Food Centre"));
  expect(goodsZh).toHaveTextContent("白米（5 公斤） × 1");
  expect(goodsZh).toHaveTextContent("食用油（2 升） × 1");
  expect(within(visitZh).getByLabelText("发生了什么？")).toHaveValue("No one answered");
  // The care note and the reason are typed by people, and never translated.
  expectNoEnglish(container, [...NAMES, VISIT.care_note!, "No one answered"]);
});

// --- Task 10: the band, a task card with its service's picture and tint, the window first ----------------------

test("each page's title is in its band: the volunteer's, under the day sky", async () => {
  withTasks(() => [VISIT]);
  renderAt("/volunteer");
  const h1 = await main().findByRole("heading", { level: 1, name: "My tasks" });
  expect(main().getAllByRole("heading", { level: 1 })).toHaveLength(1);
  const band = h1.closest(".page-band");
  expect(band).not.toBeNull();
  expect(band).toHaveTextContent("Your visits and deliveries, the earliest first");
  await waitFor(() => expect(band).toHaveClass("page-band-day"));
  expect(band!.querySelector("svg.picture-scene")).toHaveAttribute("data-time", "day");
  expect(await cards()).toHaveLength(1); // the list is still named by the band's title
});

test("a volunteer's task card names its kind and window", async () => {
  withTasks(() => [MEAL, GOODS, VISIT]);
  renderAt("/volunteer");
  const [visit, meal, goods] = await cards();
  const expected: [HTMLElement, string, string, string, string][] = [
    [visit, "visit", "door", "Home visit", "by 12:10 today"],
    [meal, "meal", "bowl", "Meal delivery", "between 12:00 and 13:00"],
    [goods, "goods", "provision-bag", "Goods delivery", "between 14:00 and 17:00"],
  ];
  for (const [card, service, picture, kind, window] of expected) {
    // The card opens on its service: the service's tint and picture, the kind in words, the window at heading size.
    expect(card).toHaveClass(`task-${service}`);
    const head = card.querySelector(".task-head")!;
    expect(head).toHaveTextContent(kind);
    expect(head.querySelector(`svg[data-picture="${picture}"]`)).toHaveAttribute("aria-hidden", "true");
    const when = within(card).getByText(window);
    expect(when).toHaveClass("task-when");
    expect(head.contains(when)).toBe(true);
    // Then who and where: the name, and the address under it.
    const name = within(card).getByRole("heading", { level: 2 });
    const address = card.querySelector(".task-address")!;
    expect(when.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(name.compareDocumentPosition(address) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
});

test("no tasks: the empty state carries a picture from the set, and the notices' empty line is no dashed box", async () => {
  withTasks(() => []);
  renderAt("/volunteer");
  const title = await main().findByText("No tasks right now");
  expect(title.closest(".empty-state")!.querySelector('svg[data-picture="door"]')).toHaveAttribute("aria-hidden", "true");
  expect(await main().findByText("No notices yet")).not.toHaveClass("empty");
});

// --- Task 10, fix round 1: the volunteer's band follows no clock; on a phone the first task comes first ----------

test.each([
  ["07:00", "2026-11-30T23:00:00Z"],
  ["20:00", "2026-12-01T12:00:00Z"],
])("the volunteer band always takes the day sky and the day scene, whatever the hour (%s in Singapore)", async (_, now) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(now));
  onTestFinished(() => {
    vi.useRealTimers();
  });
  withTasks(() => [VISIT]);
  renderAt("/volunteer");
  const band = (await main().findByRole("heading", { level: 1, name: "My tasks" })).closest(".page-band")!;
  expect(band).toHaveClass("page-band-day");
  expect(band.querySelector("svg.picture-scene")).toHaveAttribute("data-time", "day");
});

test("with a task to do the band gives its scene up on a phone; with none it keeps it", async () => {
  withTasks(() => [VISIT]);
  const first = renderAt("/volunteer");
  await cards();
  // action-first: the stylesheet hides the band's scene at 640px or less, so the first card starts near the top
  expect(main().getByRole("heading", { level: 1 }).closest(".page-band")).toHaveClass("action-first");
  first.unmount();

  withTasks(() => []);
  renderAt("/volunteer");
  await main().findByText("No tasks right now");
  expect(main().getByRole("heading", { level: 1 }).closest(".page-band")).not.toHaveClass("action-first");
});

test("a new assignment keeps the visit draft, then losing the visit hides its address and unlocks the remaining task", async () => {
  let tasks = [VISIT];
  withTasks(() => tasks);
  renderAt("/volunteer");
  const [visit] = await cards();
  await userEvent.click(within(visit).getByRole("button", { name: "Done" }));
  await userEvent.type(within(visit).getByLabelText("Note (optional)"), "First knock");

  tasks = [MEAL, VISIT];
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  const meal = await main().findByRole("article", { name: MEAL.senior_name });
  expect(within(visit).getByLabelText("Note (optional)")).toHaveValue("First knock");
  expect(within(meal).getByRole("button", { name: "Done" })).toBeDisabled();

  tasks = [MEAL];
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(await main().findByText("This task has changed")).toBeInTheDocument();
  expect(main().queryByText("Blk 79 Redhill Lane #08-03")).not.toBeInTheDocument();
  expect(within(meal).getByRole("button", { name: "Done" })).toBeEnabled();
});
