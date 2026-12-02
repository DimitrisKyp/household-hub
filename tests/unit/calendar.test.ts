import { describe, expect, it } from "vitest";
import { datesBetween, monthBounds, monthGrid, monthOf, parseMonth, shiftMonth } from "@/lib/calendar";

describe("months", () => {
  it("reads a month from the URL, or falls back", () => {
    expect(parseMonth("2027-03", "2026-12")).toBe("2027-03");
    expect(parseMonth("2027-13", "2026-12")).toBe("2026-12");
    expect(parseMonth(["2027-03"], "2026-12")).toBe("2026-12");
    expect(parseMonth(undefined, "2026-12")).toBe("2026-12");
  });

  it("moves across years", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftMonth("2026-05", -17)).toBe("2024-12");
    expect(monthOf("2026-12-02")).toBe("2026-12");
  });

  it("knows the last day, leap years included", () => {
    expect(monthBounds("2026-02")).toEqual({ first: "2026-02-01", last: "2026-02-28" });
    expect(monthBounds("2028-02").last).toBe("2028-02-29");
    expect(monthBounds("2026-12").last).toBe("2026-12-31");
  });
});

describe("monthGrid", () => {
  it("is whole weeks from Monday, padded with the months around it", () => {
    // December 2026 starts on a Tuesday and ends on a Thursday.
    const weeks = monthGrid("2026-12");
    expect(weeks).toHaveLength(5);
    expect(weeks[0][0]).toBe("2026-11-30");
    expect(weeks[0][1]).toBe("2026-12-01");
    expect(weeks.at(-1)?.at(-1)).toBe("2027-01-03");
    expect(weeks.every(week => week.length === 7)).toBe(true);
  });

  it("needs no padding when the month starts on a Monday", () => {
    // February 2027 starts on a Monday and has exactly four weeks.
    const weeks = monthGrid("2027-02");
    expect(weeks).toHaveLength(4);
    expect(weeks[0][0]).toBe("2027-02-01");
    expect(weeks[3][6]).toBe("2027-02-28");
  });
});

describe("datesBetween", () => {
  it("shows a one-off only in its own range", () => {
    expect(datesBetween("2026-12-10", null, "2026-12-01", "2026-12-31")).toEqual(["2026-12-10"]);
    expect(datesBetween("2026-12-10", null, "2027-01-01", "2027-01-31")).toEqual([]);
  });

  it("projects repeats into later months", () => {
    expect(datesBetween("2026-12-05", "weekly", "2027-01-01", "2027-01-31")).toEqual([
      "2027-01-02",
      "2027-01-09",
      "2027-01-16",
      "2027-01-23",
      "2027-01-30",
    ]);
    expect(datesBetween("2026-03-15", "yearly", "2027-03-01", "2027-03-31")).toEqual(["2027-03-15"]);
    expect(datesBetween("2026-03-15", "yearly", "2027-04-01", "2027-04-30")).toEqual([]);
  });

  it("keeps a monthly date anchored on the first due date", () => {
    expect(datesBetween("2026-01-31", "monthly", "2026-02-01", "2026-02-28")).toEqual(["2026-02-28"]);
    expect(datesBetween("2026-01-31", "monthly", "2026-03-01", "2026-03-31")).toEqual(["2026-03-31"]);
  });

  it("doesn't show dates before the series starts", () => {
    expect(datesBetween("2026-12-20", "daily", "2026-12-01", "2026-12-22")).toEqual(["2026-12-20", "2026-12-21", "2026-12-22"]);
    expect(datesBetween("2027-02-01", "monthly", "2026-12-01", "2026-12-31")).toEqual([]);
  });

  it("stays cheap for a daily task years ahead", () => {
    expect(datesBetween("2026-01-01", "daily", "2030-06-01", "2030-06-30")).toHaveLength(30);
  });
});
