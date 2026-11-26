import { formatSgt, formatSgtDay, isoToSgtLocal, sgtLocalToIso } from "./time";

test("formatSgt shows Singapore time", () => {
  expect(formatSgt("2026-12-01T11:00:00Z")).toBe("1 Dec 2026, 19:00");
});

test("formatSgt crosses midnight into the next Singapore day", () => {
  expect(formatSgt("2026-12-01T20:30:00Z")).toBe("2 Dec 2026, 04:30");
});

test("sgtLocalToIso treats input as Singapore time", () => {
  expect(sgtLocalToIso("2026-12-01T19:00")).toBe("2026-12-01T11:00:00.000Z");
  expect(sgtLocalToIso("2026-12-01T03:00")).toBe("2026-11-30T19:00:00.000Z");
});

test("isoToSgtLocal is the inverse for form inputs", () => {
  expect(isoToSgtLocal("2026-11-30T19:00:00Z")).toBe("2026-12-01T03:00");
  expect(sgtLocalToIso(isoToSgtLocal("2026-12-05T09:15:00Z"))).toBe("2026-12-05T09:15:00.000Z");
});

test("formatSgtDay shows the Singapore date only", () => {
  expect(formatSgtDay("2026-12-01T17:00:00Z")).toBe("2 Dec 2026");
});
