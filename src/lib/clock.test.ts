import { describe, expect, it } from "vitest";
import { clock, timeRange, weekdayOf } from "./clock";

describe("clock", () => {
  it.each([["00:05:00", "12:05 AM"], ["11:59", "11:59 AM"], ["12:00:00", "12:00 PM"], ["14:30:00", "2:30 PM"]])(
    "%s is %s", (time, shown) => expect(clock(time)).toBe(shown));
  it("says so when an exam has no time", () => expect(timeRange(null, null)).toBe("Time not set yet"));
  it("starts the week on Monday", () => {
    expect(weekdayOf(new Date(2026, 0, 5))).toBe(0);
    expect(weekdayOf(new Date(2026, 0, 4))).toBe(6);
  });
});
