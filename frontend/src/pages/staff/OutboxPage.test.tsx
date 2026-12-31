import userEvent from "@testing-library/user-event";
import { translate } from "../../i18n";
import { DEMO_CLOCK_EVENT } from "../../components/DemoClock";
import { act, screen, within } from "@testing-library/react";

import type { OutboxOut } from "../../api/types";
import { renderAt, signedInAs } from "../../test/app";
import { expectNoEnglish } from "../../test/chinese";
import { testUser } from "../../test/users";
import { reply } from "../../test/mockApi";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const STAFF = testUser({ id: 1, name: "Priya Nair", role: "staff", centre_id: 1 });

const SENT: OutboxOut[] = [
  {
    id: 547,
    recipient_name: "Goh Li Ting",
    body: "DailyHello: Goh Kim Seng has not checked in today. Please reply in the app once you have reached them.",
    created_at: "2026-11-18T02:00:00Z",
  },
  {
    id: 541,
    recipient_name: "Lim Mei Ling",
    body: "DailyHello: Lim Boon Huat has not checked in today. Please reply in the app once you have reached them.",
    created_at: "2026-11-15T02:00:00Z",
  },
];

function main() {
  return within(screen.getByRole("main"));
}

test("the outbox lists when, to whom and the message text, newest first, and says nothing was really sent", async () => {
  signedInAs(STAFF, { "GET /api/outbox": SENT });
  renderAt("/staff/outbox");
  expect(await main().findByRole("heading", { level: 1, name: "Outbox" })).toBeInTheDocument();
  expect(main().getByText("Simulated. Nothing is sent to a real phone")).toBeInTheDocument();
  const table = await main().findByRole("table", { name: "Text messages" });
  const [head, first, second] = within(table).getAllByRole("row");
  expect(head).toHaveTextContent("When");
  expect(head).toHaveTextContent("To");
  expect(head).toHaveTextContent("Message");
  expect(first).toHaveTextContent("18 Nov 2026, 10:00");
  expect(first).toHaveTextContent("Goh Li Ting");
  expect(first).toHaveTextContent("DailyHello: Goh Kim Seng has not checked in today.");
  expect(second).toHaveTextContent("Lim Mei Ling");
});

test("an empty outbox and a failed load are designed states", async () => {
  signedInAs(STAFF, { "GET /api/outbox": [] });
  const { unmount } = renderAt("/staff/outbox");
  expect(await main().findByText("No text messages yet")).toBeInTheDocument();
  unmount();
  vi.unstubAllGlobals();

  signedInAs(STAFF, { "GET /api/outbox": reply(500, { error: "boom", message: "Server error" }) });
  renderAt("/staff/outbox");
  expect(await main().findByRole("alert")).toHaveTextContent("We cannot load the outbox");
});

// In Chinese. A message is shown as it was sent, in the language it was written in: the first one here was sent to a
// reader of Chinese, the second to a reader of English, and stays English.
const SENT_ZH: OutboxOut[] = [
  { id: 548, recipient_name: "Goh Li Ting", body: "DailyHello：Goh Kim Seng 今天还没有报平安。联系上后，请在应用里回复。", created_at: "2026-11-18T02:00:00Z" },
  SENT[1],
];

test("the outbox in Chinese has no English left, and each message stays in the language it was sent in", async () => {
  signedInAs(STAFF, { "GET /api/outbox": SENT_ZH });
  const { container } = renderAt("/staff/outbox", { lang: "zh" });
  expect(await main().findByRole("heading", { level: 1, name: "发件箱" })).toBeInTheDocument();
  expect(main().getByText("模拟发送，不会发到真实手机")).toBeInTheDocument();
  expect(await main().findByText("共 2 条短信")).toBeInTheDocument();
  const table = await main().findByRole("table", { name: "短信" });
  const [head, first, second] = within(table).getAllByRole("row");
  expect(within(head).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["时间", "收件人", "内容"]);
  expect(first).toHaveTextContent("2026年11月18日 10:00");
  expect(first).toHaveTextContent("DailyHello：Goh Kim Seng 今天还没有报平安。");
  expect(second).toHaveTextContent("DailyHello: Lim Boon Huat has not checked in today. Please reply in the app once you have reached them.");
  expectNoEnglish(container, ["Priya Nair", "Goh Li Ting", "Goh Kim Seng", "Lim Mei Ling", SENT[1].body]);
});

test("the outbox in Chinese: loading, empty and failed states have no English left", async () => {
  let release: (() => void) | null = null;
  signedInAs(STAFF, {
    "GET /api/outbox": async () => {
      await new Promise<void>((resolve) => (release = resolve));
      return [];
    },
  });
  const first = renderAt("/staff/outbox", { lang: "zh" });
  expect(await main().findByText("正在加载短信…")).toBeInTheDocument();
  expectNoEnglish(first.container, ["Priya Nair"]);
  await act(async () => release?.());
  expect(await main().findByText("还没有短信")).toBeInTheDocument();
  expect(main().getByText("长者到报平安时段结束仍未报平安时，会给家属发短信")).toBeInTheDocument();
  expectNoEnglish(first.container, ["Priya Nair"]);
  first.unmount();
  vi.unstubAllGlobals();

  signedInAs(STAFF, { "GET /api/outbox": reply(500, { error: "boom", message: "服务器出错了" }) });
  const failed = renderAt("/staff/outbox", { lang: "zh" });
  expect(await main().findByRole("alert")).toHaveTextContent("没能加载发件箱。服务器出错了");
  expectNoEnglish(failed.container, ["Priya Nair"]);
});

test("staff can read personal in-app alerts without mixing in the centre's SMS, even during a clock change", async () => {
  let arrived = false;
  const event = { channel: "in_app", body: "Please follow up with Lim Boon Huat.", id: 5, created_at: SENT[0].created_at };
  signedInAs(STAFF, {
    "GET /api/outbox": SENT,
    "GET /api/me/messages": () => [
      { ...event, id: 4, body: "Duplicate by SMS", channel: "sms" },
      ...(arrived ? [event] : []),
    ],
  });
  renderAt("/staff/outbox");
  expect(await main().findByText("Goh Li Ting")).toBeInTheDocument();
  await userEvent.click(main().getByRole("button", { name: "My notices" }));
  expect(await main().findByText("No notices yet")).toBeInTheDocument();
  arrived = true;
  act(() => { window.dispatchEvent(new Event(DEMO_CLOCK_EVENT)); });
  expect(await main().findByText(event.body)).toBeInTheDocument();
  expect(main().queryByText("Duplicate by SMS")).not.toBeInTheDocument();
  expect(main().queryByText("Goh Li Ting")).not.toBeInTheDocument();
  await userEvent.click(main().getByRole("button", { name: "Sent texts" }));
  expect(await main().findByText("Goh Li Ting")).toBeInTheDocument();
  expect(main().queryByText(event.body)).not.toBeInTheDocument();
});

test("a failed personal feed can be retried without leaving the Chinese page", async () => {
  let failed = true;
  signedInAs(STAFF, {
    "GET /api/outbox": [],
    "GET /api/me/messages": () => failed ? reply(500, { message: "服务器出错了" }) : [],
  });
  renderAt("/staff/outbox", { lang: "zh" });
  await userEvent.click(await main().findByRole("button", { name: "我的通知" }));
  expect(await main().findByRole("alert")).toHaveTextContent("服务器出错了");
  failed = false;
  await userEvent.click(main().getByRole("button", { name: translate("zh", "common.try_again") }));
  expect(await main().findByText(translate("zh", "common.notices.empty"))).toBeInTheDocument();
});
