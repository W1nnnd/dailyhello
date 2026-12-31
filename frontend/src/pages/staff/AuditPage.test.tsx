import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AuditOut } from "../../api/types";
import { renderAt, signedInAs } from "../../test/app";
import { expectNoEnglish } from "../../test/chinese";
import { testUser } from "../../test/users";
import { askedIn, reply } from "../../test/mockApi";
import { Key, translate } from "../../i18n";
import { auditSentence } from "./AuditPage";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const STAFF = testUser({ id: 1, name: "Priya Nair", role: "staff", centre_id: 1 });

let nextId = 1000;
function entry(action: string, fields: Partial<AuditOut> = {}): AuditOut {
  return {
    id: nextId++,
    actor_id: 722,
    actor_name: "Priya Nair",
    action,
    entity_type: "senior",
    entity_id: "739",
    subject: "Lim Boon Huat",
    detail: {},
    at: "2026-12-01T02:00:00Z",
    ...fields,
  };
}

test("action codes become plain sentences", () => {
  expect(auditSentence(entry("senior.viewed"))).toBe("Opened Lim Boon Huat's record");
  expect(auditSentence(entry("escalation.closed", { subject: "Lim Boon Huat", detail: { outcome: "volunteer_seen_well" } }))).toBe(
    "Closed a case: a volunteer saw them and they are well",
  );
  expect(auditSentence(entry("demo_clock.set", { entity_type: "centre", subject: "Bukit Merah AAC", at: "2026-12-01T02:00:00Z" }))).toBe(
    "Moved the demo clock to 10:00",
  );
  expect(auditSentence(entry("senior.pin_reset"))).toBe("Reset Lim Boon Huat's PIN");
  expect(auditSentence(entry("senior.updated", { detail: { fields: ["checkin_end", "checkin_start", "diet_flags"] } }))).toBe(
    "Changed Lim Boon Huat's check-in time and diet notes",
  );
  expect(auditSentence(entry("checkin.recorded", { detail: { source: "staff" } }))).toBe(
    "Recorded a check-in for Lim Boon Huat",
  );
  expect(auditSentence(entry("checkin.recorded", { detail: { source: "self" } }))).toBe("Lim Boon Huat checked in");
  expect(auditSentence(entry("escalation.family_notified", { actor_name: null }))).toBe("Texted Lim Boon Huat's family");
  expect(auditSentence(entry("lot.written_off", { subject: "Canned food (can)", detail: { qty: 12, reason: "Expired" } }))).toBe(
    "Wrote off 12: Expired",
  );
  expect(auditSentence(entry("user.created", { subject: "Lim Wei Jie", detail: { role: "family" } }))).toBe(
    "Added Lim Wei Jie as a family member",
  );
});

test("a case opened for an earlier day names that day; one opened on its own day does not", () => {
  // The tick found, at 08:05 on 1 Dec, that 30 Nov's missed check-in had never been followed up
  const late = { entity_type: "escalation", actor_name: null, at: "2026-12-01T00:05:00Z" };
  expect(auditSentence(entry("escalation.opened", { ...late, detail: { senior_id: 739, day: "2026-11-30" } }))).toBe(
    "Opened a case: Lim Boon Huat had not checked in on 30 Nov",
  );
  expect(auditSentence(entry("escalation.centre_alerted", { ...late, detail: { day: "2026-11-30" } }))).toBe(
    "Alerted the centre: Lim Boon Huat did not check in on 30 Nov",
  );
  const sameDay = { entity_type: "escalation", actor_name: null, at: "2026-12-01T02:00:00Z" };
  expect(auditSentence(entry("escalation.opened", { ...sameDay, detail: { senior_id: 739, day: "2026-12-01" } }))).toBe(
    "Opened a case: Lim Boon Huat had not checked in",
  );
  expect(auditSentence(entry("escalation.centre_alerted", sameDay))).toBe("Alerted the centre: no word from Lim Boon Huat");
});

test("away periods read in plain words, with their days and reason", () => {
  const days = { start_day: "2026-11-26", end_day: "2026-12-03" };
  expect(auditSentence(entry("absence.added", { subject: "Chen Mei Hua", detail: { ...days, reason: "In hospital" } }))).toBe(
    "Marked Chen Mei Hua as away, 26 Nov to 3 Dec: In hospital",
  );
  expect(auditSentence(entry("absence.added", { subject: "Chen Mei Hua", detail: { ...days, reason: null } }))).toBe(
    "Marked Chen Mei Hua as away, 26 Nov to 3 Dec",
  );
  expect(auditSentence(entry("absence.ended", { subject: "Chen Mei Hua", detail: { ...days, reason: null } }))).toBe(
    "Ended Chen Mei Hua's away period",
  );
  expect(auditSentence(entry("absence.removed", { subject: "Chen Mei Hua", detail: { ...days, reason: null } }))).toBe(
    "Removed Chen Mei Hua's away dates, 26 Nov to 3 Dec",
  );
});

test("a call-back reads in plain words", () => {
  const about = { entity_type: "follow_up", subject: "Goh Kim Seng", detail: { reason: "mood_not_good" } };
  expect(auditSentence(entry("follow_up.created", about))).toBe("Goh Kim Seng said they do not feel well");
  expect(auditSentence(entry("follow_up.done", about))).toBe("Called Goh Kim Seng back");
  const concern = { entity_type: "follow_up", subject: "Goh Kim Seng", detail: { reason: "volunteer_concern" } };
  expect(auditSentence(entry("follow_up.created", concern))).toBe(
    "A volunteer could not see Goh Kim Seng, or found them unwell",
  );
});

test("a void pledge reads in plain words", () => {
  const voided = entry("pledge.voided", { actor_name: null, entity_type: "pledge", subject: "Milk powder (tin) × 2 from Grace Chua" });
  expect(auditSentence(voided)).toBe("A pledge was not dropped off within 14 days and is now void");
});

test("an unknown action shows its code, so nothing is hidden", () => {
  expect(auditSentence(entry("report.exported"))).toBe("report.exported");
});

test("the log: when, who (or System), what happened and about whom, newest first", async () => {
  signedInAs(STAFF, {
    "GET /api/audit?limit=50": [
      entry("senior.viewed", { at: "2026-12-01T02:05:00Z" }),
      entry("escalation.centre_alerted", { actor_id: null, actor_name: null, at: "2026-12-01T02:00:00Z" }),
    ],
  });
  renderAt("/staff/audit");
  expect(await main().findByRole("heading", { level: 1, name: "Activity" })).toBeInTheDocument();
  expect(main().getByText("Entries cannot be changed or deleted")).toBeInTheDocument();
  const table = await main().findByRole("table", { name: "Activity" });
  const [head, viewed, alerted] = within(table).getAllByRole("row");
  expect(head).toHaveTextContent("When");
  expect(head).toHaveTextContent("Who");
  expect(head).toHaveTextContent("What happened");
  expect(head).toHaveTextContent("About");
  expect(viewed).toHaveTextContent("1 Dec 2026, 10:05");
  expect(viewed).toHaveTextContent("Priya Nair");
  expect(viewed).toHaveTextContent("Opened Lim Boon Huat's record");
  expect(alerted).toHaveTextContent("System");
  expect(alerted).toHaveTextContent("Alerted the centre");
  expect(main().queryByRole("button", { name: "Show more" })).not.toBeInTheDocument(); // fewer than 50: that is all
});

function main() {
  return within(screen.getByRole("main"));
}

test("Show more asks for the next 50", async () => {
  const fifty = Array.from({ length: 50 }, () => entry("senior.viewed"));
  const api = signedInAs(STAFF, {
    "GET /api/audit?limit=50": fifty,
    "GET /api/audit?limit=100": [...fifty, ...Array.from({ length: 10 }, () => entry("senior.created"))],
  });
  renderAt("/staff/audit");
  const table = await main().findByRole("table", { name: "Activity" });
  expect(within(table).getAllByRole("row")).toHaveLength(51);
  await userEvent.click(main().getByRole("button", { name: "Show more" }));
  await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(61));
  expect(api.mock.calls.some(([url]) => String(url).endsWith("/api/audit?limit=100"))).toBe(true);
  expect(main().queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
});

test("a failed load says so", async () => {
  signedInAs(STAFF, { "GET /api/audit?limit=50": reply(500, { error: "boom", message: "Server error" }) });
  renderAt("/staff/audit");
  expect(await main().findByRole("alert")).toHaveTextContent("We cannot load the activity");
});

// In Chinese. Every action code the server writes (`grep -rhn "record_audit(" services/core-api/app`; the seed and the
// tick write the same codes, and the absence and demo-clock ones go through a variable), with the `detail` values
// each one reads. The subject arrives in the reader's language; a reason a person typed is shown as typed.
const ABOUT = "Lim Boon Huat";
const DAYS = { start_day: "2026-11-26", end_day: "2026-12-03" };
const LATE_TICK = { entity_type: "escalation", actor_name: null, at: "2026-12-01T00:05:00Z" };
const SAME_DAY = { entity_type: "escalation", actor_name: null, at: "2026-12-01T02:00:00Z" };
const CODES: [string, AuditOut, string][] = [
  ["senior.viewed", entry("senior.viewed"), "打开了 Lim Boon Huat 的档案"],
  ["senior.created", entry("senior.created"), "登记了 Lim Boon Huat"],
  ["senior.updated", entry("senior.updated", { detail: { fields: ["checkin_end", "checkin_start", "diet_flags"] } }), "修改了 Lim Boon Huat 的报平安时段和饮食备注"],
  ["senior.updated (three kinds)", entry("senior.updated", { detail: { fields: ["address", "x", "staff_notes", "care_note"] } }), "修改了 Lim Boon Huat 的地址、职员备注和探访备注"],
  ["senior.updated (no fields)", entry("senior.updated", { detail: {} }), "修改了 Lim Boon Huat 的资料"],
  ["senior.pin_reset", entry("senior.pin_reset"), "重置了 Lim Boon Huat 的 6 位数字密码"],
  ["senior.contact_added", entry("senior.contact_added", { detail: { family_id: 728, priority: 2 } }), "为 Lim Boon Huat 添加了第二位家属联系人"],
  ["senior.contact_added (first)", entry("senior.contact_added", { detail: { family_id: 728, priority: 1 } }), "为 Lim Boon Huat 添加了第一位家属联系人"],
  ["user.created (family)", entry("user.created", { entity_type: "user", subject: "Lim Wei Jie", detail: { role: "family" } }), "添加了家属 Lim Wei Jie"],
  ["user.created (volunteer)", entry("user.created", { entity_type: "user", subject: "Ong Wei Jie", detail: { role: "volunteer" } }), "添加了义工 Ong Wei Jie"],
  ["user.registered", entry("user.registered", { entity_type: "user", subject: "Grace Chua", actor_name: "Grace Chua" }), "注册成为捐赠者"],
  ["absence.added", entry("absence.added", { detail: { ...DAYS, reason: "In hospital" } }), "标记 Lim Boon Huat 外出，11月26日至12月3日：住院"],
  ["absence.added (typed reason)", entry("absence.added", { detail: { ...DAYS, reason: "Cousin's wedding" } }), "标记 Lim Boon Huat 外出，11月26日至12月3日：Cousin's wedding"],
  ["absence.added (no reason)", entry("absence.added", { detail: { ...DAYS, reason: null } }), "标记 Lim Boon Huat 外出，11月26日至12月3日"],
  ["absence.ended", entry("absence.ended", { detail: { ...DAYS, reason: null } }), "结束了 Lim Boon Huat 的外出时段"],
  ["absence.removed", entry("absence.removed", { detail: { ...DAYS, reason: null } }), "移除了 Lim Boon Huat 的外出日期，11月26日至12月3日"],
  ["checkin.recorded (self)", entry("checkin.recorded", { entity_type: "checkin", detail: { source: "self" } }), "Lim Boon Huat 报了平安"],
  ["checkin.recorded (volunteer)", entry("checkin.recorded", { entity_type: "checkin", detail: { source: "volunteer" } }), "探访时见到 Lim Boon Huat，算作报平安"],
  ["checkin.recorded (staff)", entry("checkin.recorded", { entity_type: "checkin", detail: { source: "staff" } }), "为 Lim Boon Huat 记录了报平安"],
  ["escalation.opened", entry("escalation.opened", { ...SAME_DAY, detail: { senior_id: 739, day: "2026-12-01" } }), "新建个案：Lim Boon Huat 未报平安"],
  ["escalation.opened (earlier day)", entry("escalation.opened", { ...LATE_TICK, detail: { senior_id: 739, day: "2026-11-30" } }), "新建个案：Lim Boon Huat 在 11月30日未报平安"],
  ["escalation.family_notified", entry("escalation.family_notified", { entity_type: "escalation", actor_name: null }), "给 Lim Boon Huat 的家属发了短信"],
  ["escalation.family_reply (reached)", entry("escalation.family_reply", { entity_type: "escalation", detail: { reply: "reached_ok" } }), "回复：已联系上 Lim Boon Huat，对方平安"],
  ["escalation.family_reply (not reached)", entry("escalation.family_reply", { entity_type: "escalation", detail: { reply: "not_reached" } }), "回复：联系不上 Lim Boon Huat"],
  ["escalation.centre_alerted", entry("escalation.centre_alerted", SAME_DAY), "已通知中心：没有 Lim Boon Huat 的消息"],
  ["escalation.centre_alerted (earlier day)", entry("escalation.centre_alerted", { ...LATE_TICK, detail: { day: "2026-11-30" } }), "已通知中心：Lim Boon Huat 在 11月30日未报平安"],
  ["escalation.closed", entry("escalation.closed", { entity_type: "escalation", detail: { outcome: "volunteer_seen_well" } }), "为个案结了案：义工见到了长者，长者状况良好"],
  ["escalation.closed (no outcome)", entry("escalation.closed", { entity_type: "escalation", detail: {} }), "为个案结了案"],
  ["task.created (visit)", entry("task.created", { entity_type: "task", detail: { kind: "visit" } }), "为 Lim Boon Huat 创建了上门探访任务"],
  ["task.created (meal)", entry("task.created", { entity_type: "task", detail: { kind: "meal" } }), "为 Lim Boon Huat 创建了送餐任务"],
  ["task.created (goods)", entry("task.created", { entity_type: "task", detail: { kind: "goods" } }), "为 Lim Boon Huat 创建了物资派送任务"],
  ["task.created (other)", entry("task.created", { entity_type: "task", detail: {} }), "为 Lim Boon Huat 创建了任务"],
  ["task.assigned", entry("task.assigned", { entity_type: "task" }), "为 Lim Boon Huat 的任务安排了义工"],
  ["task.done", entry("task.done", { entity_type: "task", detail: { seen_well: true } }), "完成了 Lim Boon Huat 的任务"],
  ["task.failed", entry("task.failed", { entity_type: "task", detail: { reason: "No one answered the door" } }), "没能完成 Lim Boon Huat 的任务：No one answered the door"],
  ["task.failed (no reason)", entry("task.failed", { entity_type: "task", detail: {} }), "没能完成 Lim Boon Huat 的任务"],
  ["follow_up.created (concern)", entry("follow_up.created", { entity_type: "follow_up", detail: { reason: "volunteer_concern" } }), "义工没见到 Lim Boon Huat，或发现对方身体不适"],
  ["follow_up.created (mood)", entry("follow_up.created", { entity_type: "follow_up", detail: { reason: "mood_not_good" } }), "Lim Boon Huat 说自己不舒服"],
  ["follow_up.done", entry("follow_up.done", { entity_type: "follow_up", detail: { reason: "mood_not_good" } }), "回电给 Lim Boon Huat"],
  ["meal.ordered", entry("meal.ordered", { entity_type: "meal_order", detail: { meal: "lunch" } }), "订了餐食"],
  ["meal.cancelled (lunch)", entry("meal.cancelled", { entity_type: "meal_order", detail: { meal: "lunch" } }), "取消了午餐订单"],
  ["meal.cancelled (dinner)", entry("meal.cancelled", { entity_type: "meal_order", detail: { meal: "dinner" } }), "取消了晚餐订单"],
  ["pledge.created", entry("pledge.created", { entity_type: "pledge", subject: "奶粉（罐） × 2，来自 Grace Chua", detail: { category: "milk_powder", qty: 2 } }), "认捐了一份捐赠"],
  ["pledge.voided", entry("pledge.voided", { entity_type: "pledge", actor_name: null, subject: "奶粉（罐） × 2，来自 Grace Chua" }), "认捐超过 14 天未送交，已作废"],
  ["pledge.received", entry("pledge.received", { entity_type: "pledge", subject: "奶粉（罐） × 2，来自 Grace Chua", detail: { qty: 8, lot_id: 12 } }), "接收了捐赠，清点入库 8 件"],
  ["pledge.received (no count)", entry("pledge.received", { entity_type: "pledge", subject: "奶粉（罐） × 2，来自 Grace Chua", detail: {} }), "接收了捐赠"],
  ["item_request.created", entry("item_request.created", { entity_type: "item_request", subject: "食用油（2 升） × 1，给 Tan Ah Mei" }), "申请了物资"],
  ["item_request.allocated", entry("item_request.allocated", { entity_type: "item_request", subject: "食用油（2 升） × 1，给 Tan Ah Mei" }), "为一项申请留出了物资"],
  ["item_request.collected", entry("item_request.collected", { entity_type: "item_request", subject: "食用油（2 升） × 1，给 Tan Ah Mei" }), "在中心交付了物资"],
  ["lot.written_off", entry("lot.written_off", { entity_type: "stock_lot", subject: "罐头食品（罐）", detail: { qty: 12, reason: "Expired" } }), "报废了 12 件：Expired"],
  ["lot.written_off (no count)", entry("lot.written_off", { entity_type: "stock_lot", subject: "罐头食品（罐）", detail: {} }), "报废了库存"],
  ["demo_clock.set", entry("demo_clock.set", { entity_type: "centre", subject: "Bukit Merah AAC" }), "把演示时钟调到了 10:00"],
  ["demo_clock.reset", entry("demo_clock.reset", { entity_type: "centre", subject: "Bukit Merah AAC" }), "把演示时钟恢复到实际时间"],
];
const ZH_NAMES = [ABOUT, "Priya Nair", "Lim Wei Jie", "Ong Wei Jie", "Grace Chua", "Tan Ah Mei", "Bukit Merah AAC", "Expired", "Cousin's wedding", "No one answered the door"];

test("every action code the server writes is said in Chinese, with no English left", async () => {
  const codes = new Set(CODES.map(([name]) => name.split(" ")[0]));
  // the server's codes (the grep in the comment above) plus the absence and demo-clock ones
  expect([...codes].sort()).toEqual(
    [
      "absence.added", "absence.ended", "absence.removed", "checkin.recorded", "demo_clock.reset", "demo_clock.set",
      "escalation.centre_alerted", "escalation.closed", "escalation.family_notified", "escalation.family_reply", "escalation.opened",
      "follow_up.created", "follow_up.done", "item_request.allocated", "item_request.collected", "item_request.created",
      "lot.written_off", "meal.cancelled", "meal.ordered", "pledge.created", "pledge.received", "pledge.voided",
      "senior.contact_added", "senior.created", "senior.pin_reset", "senior.updated", "senior.viewed",
      "task.assigned", "task.created", "task.done", "task.failed", "user.created", "user.registered",
    ].sort(),
  );
  signedInAs(STAFF, { "GET /api/audit?limit=50": CODES.map(([, e]) => e) });
  const { container } = renderAt("/staff/audit", { lang: "zh" });
  const table = await main().findByRole("table", { name: "操作记录" });
  const rows = within(table).getAllByRole("row").slice(1);
  expect(rows).toHaveLength(CODES.length);
  CODES.forEach(([name, , sentence], i) => {
    expect(within(rows[i]).getByRole("rowheader").textContent, name).toBe(sentence);
  });
  expectNoEnglish(container, ZH_NAMES);
});

test("the log in Chinese: headings, the System actor, an entry with no subject and the foot line", async () => {
  signedInAs(STAFF, {
    "GET /api/audit?limit=50": [
      entry("senior.viewed", { at: "2026-12-01T02:05:00Z" }),
      entry("escalation.centre_alerted", { actor_id: null, actor_name: null, subject: null, at: "2026-12-01T02:00:00Z" }),
    ],
  });
  const { container } = renderAt("/staff/audit", { lang: "zh" });
  expect(await main().findByRole("heading", { level: 1, name: "操作记录" })).toBeInTheDocument();
  expect(main().getByText("记录不能被修改或删除")).toBeInTheDocument();
  const table = await main().findByRole("table", { name: "操作记录" });
  const [head, viewed, alerted] = within(table).getAllByRole("row");
  expect(within(head).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["时间", "操作人", "发生了什么", "涉及"]);
  expect(viewed).toHaveTextContent("2026年12月1日 10:05");
  expect(alerted).toHaveTextContent("系统");
  expect(alerted).toHaveTextContent("无");
  expect(main().getByText("全部 2 条记录")).toBeInTheDocument();
  expectNoEnglish(container, ZH_NAMES);
});

test("Show more in Chinese: the foot line, the button and a failed second page", async () => {
  const fifty = Array.from({ length: 50 }, () => entry("senior.viewed"));
  let release: (() => void) | null = null;
  signedInAs(STAFF, {
    "GET /api/audit?limit=50": fifty,
    "GET /api/audit?limit=100": async () => {
      await new Promise<void>((resolve) => (release = resolve));
      return reply(500, { error: "boom", message: "服务器出错了" });
    },
  });
  const { container } = renderAt("/staff/audit", { lang: "zh" });
  expect(await main().findByText("最近 50 条记录")).toBeInTheDocument();
  await userEvent.click(main().getByRole("button", { name: "显示更多" }));
  expect(await main().findByRole("button", { name: "正在加载…" })).toBeDisabled();
  await act(async () => release?.());
  expect(await main().findByRole("alert")).toHaveTextContent("没能加载更多记录，请稍后再试");
  expectNoEnglish(container, ZH_NAMES);
});

test("the log in Chinese: loading, empty and failed states have no English left", async () => {
  let release: (() => void) | null = null;
  signedInAs(STAFF, {
    "GET /api/audit?limit=50": async () => {
      await new Promise<void>((resolve) => (release = resolve));
      return [];
    },
  });
  const first = renderAt("/staff/audit", { lang: "zh" });
  expect(await main().findByText("正在加载操作记录…")).toBeInTheDocument();
  expectNoEnglish(first.container, ["Priya Nair"]);
  await act(async () => release?.());
  expect(await main().findByText("暂无操作记录")).toBeInTheDocument();
  expect(main().getByText("每次修改，以及每次打开长者档案，都会记在这里")).toBeInTheDocument();
  expectNoEnglish(first.container, ["Priya Nair"]);
  first.unmount();
  vi.unstubAllGlobals();

  signedInAs(STAFF, { "GET /api/audit?limit=50": reply(500, { error: "boom", message: "服务器出错了" }) });
  const failed = renderAt("/staff/audit", { lang: "zh" });
  expect(await main().findByRole("alert")).toHaveTextContent("没能加载操作记录。服务器出错了");
  expectNoEnglish(failed.container, ["Priya Nair"]);
});

test("an action code the dictionary does not know shows the code itself, in either language", async () => {
  const unknown = entry("report.exported");
  expect(auditSentence(unknown)).toBe("report.exported");
  signedInAs(STAFF, { "GET /api/audit?limit=50": [unknown] });
  const { container } = renderAt("/staff/audit", { lang: "zh" });
  const table = await main().findByRole("table", { name: "操作记录" });
  expect(within(table).getByRole("rowheader")).toHaveTextContent("report.exported");
  expectNoEnglish(container, [...ZH_NAMES, "report.exported"]);
});

test("an outcome code the dictionary does not know shows the code, and the page still renders", async () => {
  const odd = entry("escalation.closed", { entity_type: "escalation", detail: { outcome: "moved_house" } });
  expect(auditSentence(odd, (k, p) => translate("en", k, p), "en")).toBe("Closed a case: moved_house");
  signedInAs(STAFF, { "GET /api/audit?limit=50": [odd, entry("senior.viewed")] });
  renderAt("/staff/audit");
  const table = await main().findByRole("table", { name: "Activity" });
  const rows = within(table).getAllByRole("row");
  expect(rows[1]).toHaveTextContent("Closed a case: moved_house");
  expect(rows[2]).toHaveTextContent("Opened Lim Boon Huat's record");
});

test("an away entry with no days leaves no dangling comma, in either language", () => {
  const tr = (key: string, params?: Record<string, string | number>) => translate("zh", key as Key, params);
  const te = (key: string, params?: Record<string, string | number>) => translate("en", key as Key, params);
  expect(auditSentence(entry("absence.added", { detail: { reason: "In hospital" } }), te, "en")).toBe("Marked Lim Boon Huat as away: In hospital");
  expect(auditSentence(entry("absence.added", { detail: {} }), te, "en")).toBe("Marked Lim Boon Huat as away");
  expect(auditSentence(entry("absence.removed", { detail: {} }), te, "en")).toBe("Removed Lim Boon Huat's away dates");
  expect(auditSentence(entry("absence.added", { detail: { reason: "In hospital" } }), tr, "zh")).toBe("标记 Lim Boon Huat 外出：住院");
  expect(auditSentence(entry("absence.added", { detail: {} }), tr, "zh")).toBe("标记 Lim Boon Huat 外出");
  expect(auditSentence(entry("absence.removed", { detail: {} }), tr, "zh")).toBe("移除了 Lim Boon Huat 的外出日期");
});

test("a senior's language change is said in words in either language, never as the field's code", () => {
  const changed = entry("senior.updated", { detail: { fields: ["language"] } });
  expect(auditSentence(changed, (key, params) => translate("en", key, params), "en")).toBe("Changed Lim Boon Huat's language");
  expect(auditSentence(changed, (key, params) => translate("zh", key, params), "zh")).toBe("修改了 Lim Boon Huat 的语言");
  const more = entry("senior.updated", { detail: { fields: ["care_note", "language"] } });
  expect(auditSentence(more, (key, params) => translate("zh", key, params), "zh")).toBe("修改了 Lim Boon Huat 的探访备注和语言");
});

test("a senior's language change in the Chinese log has no English left", async () => {
  signedInAs(STAFF, { "GET /api/audit?limit=50": [entry("senior.updated", { detail: { fields: ["language"] } })] });
  const { container } = renderAt("/staff/audit", { lang: "zh" });
  const table = await main().findByRole("table", { name: "操作记录" });
  expect(within(table).getAllByRole("row")[1]).toHaveTextContent("修改了 Lim Boon Huat 的语言");
  expectNoEnglish(container, ZH_NAMES);
});

test("a switch of language in place asks again for the rows on screen, so the server's subjects follow", async () => {
  // The server writes goods in a subject in the language each request asks for; Show more has already been pressed.
  const goods = (zh: boolean, i: number) =>
    entry("item_request.created", {
      id: 5000 + i,
      entity_type: "item_request",
      subject: zh ? "食用油（2 升） × 1，给 Tan Ah Mei" : "Cooking oil (2 L) × 1 for Tan Ah Mei",
    });
  const page = (size: number) => (_body: unknown, init: RequestInit) =>
    Array.from({ length: size === 50 ? 50 : 60 }, (_, i) => goods(askedIn(init) === "zh", i));
  const api = signedInAs(STAFF, {
    "GET /api/audit?limit=50": page(50),
    "GET /api/audit?limit=100": page(100),
    "PATCH /api/auth/me": { ...STAFF, language: "zh" },
  });
  const { container } = renderAt("/staff/audit");
  const table = await main().findByRole("table", { name: "Activity" });
  await userEvent.click(main().getByRole("button", { name: "Show more" }));
  await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(61));
  expect(within(table).getAllByRole("row")[1]).toHaveTextContent("Cooking oil (2 L) × 1 for Tan Ah Mei");

  await userEvent.click(screen.getByRole("button", { name: "切换到中文" }));
  const zhTable = await main().findByRole("table", { name: "操作记录" });
  await waitFor(() => expect(within(zhTable).getAllByRole("row")[1]).toHaveTextContent("食用油（2 升） × 1，给 Tan Ah Mei"));
  expect(within(zhTable).getAllByRole("row")).toHaveLength(61); // the rows already shown, not a first page again
  const asked = api.mock.calls.filter(([url]) => String(url).includes("/api/audit")).map(([url]) => String(url).split("?")[1]);
  expect(asked).toEqual(["limit=50", "limit=100", "limit=100"]);
  expectNoEnglish(container, ZH_NAMES);
});

test("search matches subjects, actors and visible actions, keeps the query on refresh and ignores hidden detail", async () => {
  const entries = [
    entry("senior.viewed", { detail: { private: "unrendered" } }),
    entry("senior.created", { subject: "Tan Ah Mei", actor_name: "Daniel Koh" }),
  ];
  signedInAs(STAFF, { "GET /api/audit?limit=50": () => [...entries] });
  renderAt("/staff/audit");
  const field = await main().findByRole("searchbox");
  await userEvent.type(field, "lim boon");
  expect(main().getByText("1 of 2 entries match")).toBeInTheDocument();
  expect(main().queryByText("Daniel Koh")).not.toBeInTheDocument();
  entries.push(entry("senior.created"));
  act(() => { window.dispatchEvent(new Event("focus")); });
  expect(await main().findByText("2 of 3 entries match")).toBeInTheDocument();
  await userEvent.clear(field);
  await userEvent.type(field, "daniel");
  expect(main().getByText("Daniel Koh")).toBeInTheDocument();
  await userEvent.clear(field);
  await userEvent.type(field, "opened");
  expect(main().getByText("1 of 3 entries match")).toBeInTheDocument();
  await userEvent.clear(field);
  await userEvent.type(field, "unrendered");
  expect(main().queryByRole("table")).not.toBeInTheDocument();
  await userEvent.click(main().getByRole("button", { name: "Clear search" }));
  expect(field).toHaveFocus();
  expect(main().getAllByRole("row")).toHaveLength(4);
});
