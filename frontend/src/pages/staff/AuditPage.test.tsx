import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AuditOut } from "../../api/types";
import { renderAt, signedInAs } from "../../test/app";
import { testUser } from "../../test/users";
import { reply } from "../../test/mockApi";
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
