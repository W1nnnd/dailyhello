import { awayDays, dayParts, formatDay, formatSgt, formatSgtDay, formatSgtTime, isoToSgtLocal, sgtDate, sgtHour, sgtLocalToIso, sgtTimeOfDay } from "./time";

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

test("formatSgtTime shows the Singapore clock time only", () => {
  expect(formatSgtTime("2026-12-01T00:30:00Z")).toBe("08:30");
  expect(formatSgtTime("2026-12-01T16:05:00Z")).toBe("00:05");
});

test("sgtDate is the Singapore calendar date, even when UTC is still on the day before", () => {
  expect(sgtDate("2026-11-30T23:30:00Z")).toBe("2026-12-01");
  expect(sgtDate("2026-12-01T15:59:00Z")).toBe("2026-12-01");
});

test("sgtHour is the hour of the day in Singapore", () => {
  expect(sgtHour("2026-11-30T23:30:00Z")).toBe(7);
});

test("formatDay and dayParts read a calendar date as it is, in any time zone", () => {
  expect(formatDay("2026-12-01")).toBe("1 Dec 2026");
  expect(dayParts("2026-12-01")).toEqual({ weekday: "Tue", date: "1", short: "1 Dec", full: "Tue 1 Dec" });
});

test("awayDays: a span or one day, with the year only when it is not this year", () => {
  expect(awayDays("2026-11-26", "2026-12-03", "2026-11-27")).toBe("26 Nov to 3 Dec");
  expect(awayDays("2026-11-26", "2026-11-26", "2026-11-27")).toBe("26 Nov");
  expect(awayDays("2026-12-28", "2027-01-02", "2026-12-01")).toBe("28 Dec to 2 Jan 2027");
  expect(awayDays("2027-01-05", "2027-01-05", "2026-12-01")).toBe("5 Jan 2027");
});

describe("in Chinese", () => {
  test("formatDay writes the year, month and day", () => {
    expect(formatDay("2026-12-01", "zh")).toBe("2026年12月1日");
    expect(formatDay("2026-12-01", "en")).toBe("1 Dec 2026");
  });

  test("formatSgt writes the Singapore date and the 24-hour time", () => {
    expect(formatSgt("2026-12-01T11:00:00Z", "zh")).toBe("2026年12月1日 19:00");
    expect(formatSgt("2026-12-01T16:30:00Z", "zh")).toBe("2026年12月2日 00:30");
    expect(formatSgt("2026-12-01T11:00:00Z", "en")).toBe(formatSgt("2026-12-01T11:00:00Z"));
  });

  test("formatSgtDay writes the Singapore date only", () => {
    expect(formatSgtDay("2026-12-01T17:00:00Z", "zh")).toBe("2026年12月2日");
    expect(formatSgtDay("2026-12-01T17:00:00Z", "en")).toBe("2 Dec 2026");
  });

  test("dayParts gives the weekday as 周 and the date without the year", () => {
    expect(dayParts("2026-12-01", "zh")).toEqual({ weekday: "周二", date: "1", short: "12月1日", full: "12月1日 周二" });
    expect(dayParts("2026-11-29", "zh").weekday).toBe("周日");
    expect(dayParts("2026-12-01", "en")).toEqual({ weekday: "Tue", date: "1", short: "1 Dec", full: "Tue 1 Dec" });
  });

  test("awayDays joins a span with 至, and adds the year only when it is not this year", () => {
    expect(awayDays("2026-11-26", "2026-12-03", "2026-11-27", "zh")).toBe("11月26日至12月3日");
    expect(awayDays("2026-11-26", "2026-11-26", "2026-11-27", "zh")).toBe("11月26日");
    expect(awayDays("2026-12-28", "2027-01-02", "2026-12-01", "zh")).toBe("12月28日至2027年1月2日");
    expect(awayDays("2026-11-26", "2026-12-03", "2026-11-27", "en")).toBe("26 Nov to 3 Dec");
  });
});

test("sgtTimeOfDay is morning before noon, day until 18:00 and evening after, in Singapore", () => {
  expect(sgtTimeOfDay("2026-11-30T16:00:00Z")).toBe("morning"); // 00:00
  expect(sgtTimeOfDay("2026-11-30T23:30:00Z")).toBe("morning"); // 07:30
  expect(sgtTimeOfDay("2026-12-01T03:59:00Z")).toBe("morning"); // 11:59
  expect(sgtTimeOfDay("2026-12-01T04:00:00Z")).toBe("day"); // 12:00
  expect(sgtTimeOfDay("2026-12-01T09:59:00Z")).toBe("day"); // 17:59
  expect(sgtTimeOfDay("2026-12-01T10:00:00Z")).toBe("evening"); // 18:00
  expect(sgtTimeOfDay("2026-12-01T15:59:00Z")).toBe("evening"); // 23:59
});
