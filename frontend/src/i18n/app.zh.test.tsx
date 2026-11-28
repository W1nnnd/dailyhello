// The whole app in Chinese, role by role: sign in as each of the five roles with the mock API, open the role's home
// and check that no English is left on it. The pages' own tests go deeper (each state, each form); this one is the
// seam between them: the shell around each page (top bar, navigation, notices, demo clock) and the home a role lands on.
import { screen, waitFor, within } from "@testing-library/react";

import type { DemoClockOut, FamilySeniorOut, Role, TodayRow, VolunteerTaskOut } from "../api/types";
import { expectNoEnglish } from "../test/chinese";
import { EMPTY_DAY, signedInAsSenior } from "../test/senior";
import { renderAt, signedInAs } from "../test/app";
import { testUser } from "../test/users";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

// 00:30 UTC on 1 Dec is 08:30 on 1 Dec in Singapore.
const CLOCK: DemoClockOut = { now: "2026-12-01T00:30:00Z", offset_minutes: 0, is_demo: false };
const sgt = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(2026, 11, 1, h - 8, m)).toISOString();
};

const FAMILY = testUser({ id: 12, name: "Lim Mei Ling", role: "family", centre_id: 1 });
const VOLUNTEER = testUser({ id: 13, name: "Ahmad Ismail", role: "volunteer", centre_id: 1 });
const DONOR = testUser({ id: 14, name: "Grace Ong", role: "donor", centre_id: 1 });
const STAFF = testUser({ id: 15, name: "Priya Nair", role: "staff", centre_id: 1 });

const LIM: FamilySeniorOut = {
  senior_id: 739,
  name: "Lim Boon Huat",
  days: [
    { day: "2026-11-30", state: "CHECKED_IN", checked_in_at: sgt("07:42") },
    { day: "2026-12-01", state: "WAITING", checked_in_at: null },
  ],
  open_escalation_id: null,
  family_reply: null,
};

const TASKS: VolunteerTaskOut[] = [
  {
    id: 31,
    kind: "meal",
    senior_name: "Tan Ah Mei",
    address: "Blk 85 Redhill Lane #05-12",
    window_start: sgt("12:00"),
    window_end: sgt("13:00"),
    items: [],
    meal: "鱼丸面，来自 Ah Seng，Redhill Food Centre", // the server writes it in the reader's language
    care_note: null,
    status: "assigned",
  },
  {
    id: 33,
    kind: "goods",
    senior_name: "Wong Siew Lan",
    address: "Blk 115 Bukit Merah View #03-40",
    window_start: sgt("14:00"),
    window_end: sgt("17:00"),
    items: ["白米（5 公斤） × 1"],
    meal: null,
    care_note: null,
    status: "assigned",
  },
];

const ROW: TodayRow = {
  senior_id: 739,
  name: "Lim Boon Huat",
  state: "WAITING",
  checked_in_at: null,
  escalation_id: null,
  escalation_stage: null,
  unclosed_earlier: 0,
  meals: [],
  goods: [],
  overdue_deliveries: 0,
  family_asked_at: null,
  centre_alerted_at: null,
  follow_up: null,
  concerns: [],
};

interface Home {
  path: string;
  /** What shows once the home has loaded. */
  ready: string | RegExp;
  names: string[];
  sign: () => void;
}

const HOMES: Record<Role, Home> = {
  senior: {
    path: "/senior",
    ready: /Tan Ah Mei/,
    names: ["Tan Ah Mei", "Redhill Food Centre"],
    sign: () => void signedInAsSenior("08:30", { "GET /api/me/today": EMPTY_DAY, "GET /api/me/messages": [] }),
  },
  family: {
    path: "/family",
    ready: "Lim Boon Huat",
    names: ["Lim Mei Ling", "Lim Boon Huat"],
    sign: () =>
      void signedInAs(FAMILY, { "GET /api/demo-clock": CLOCK, "GET /api/family/seniors": [LIM], "GET /api/me/messages": [] }),
  },
  volunteer: {
    path: "/volunteer",
    ready: "Tan Ah Mei",
    names: ["Ahmad Ismail", "Tan Ah Mei", "Wong Siew Lan", "Ah Seng", "Redhill Food Centre", "Blk 85 Redhill Lane #05-12", "Blk 115 Bukit Merah View #03-40"],
    sign: () => void signedInAs(VOLUNTEER, { "GET /api/demo-clock": CLOCK, "GET /api/me/tasks": TASKS, "GET /api/me/messages": [] }),
  },
  donor: {
    path: "/donor",
    ready: /白米/,
    names: ["Grace Ong"],
    sign: () =>
      void signedInAs(DONOR, {
        "GET /api/demo-clock": CLOCK,
        "GET /api/item-categories": [{ code: "rice", name: "Rice (5 kg bag)", monthly_limit: 20, is_food: true, is_appliance: false }],
        "GET /api/me/pledges": [{ id: 1, category: "rice", qty: 4, status: "pledged", received: 0, distributed: 0, remaining: 0, written_off: 0 }],
        "GET /api/me/messages": [],
      }),
  },
  staff: {
    path: "/staff",
    ready: "Lim Boon Huat",
    names: ["Priya Nair", "Lim Boon Huat"],
    sign: () => void signedInAs(STAFF, { "GET /api/demo-clock": CLOCK, "GET /api/today": { rows: [ROW] } }),
  },
};

test.each(Object.keys(HOMES) as Role[])("the %s home in Chinese has no English left", async (role) => {
  const home = HOMES[role];
  home.sign();
  const { container } = renderAt("/", { lang: "zh" });
  await waitFor(() => expect(window.location.pathname).toBe(home.path));
  const main = await screen.findByRole("main");
  expect((await within(main).findAllByText(home.ready)).length).toBeGreaterThan(0);
  await waitFor(() => expect(within(main).queryAllByRole("status").filter((el) => /…$/.test(el.textContent ?? ""))).toEqual([]));
  expectNoEnglish(container, home.names);
  expect(document.documentElement.lang).toBe("zh-Hans");
});
