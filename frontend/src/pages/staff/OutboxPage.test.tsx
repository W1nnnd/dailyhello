import { screen, within } from "@testing-library/react";

import type { OutboxOut } from "../../api/types";
import { renderAt, signedInAs } from "../../test/app";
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
