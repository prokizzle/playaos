import { describe, expect, it } from "vitest";

import { isFutureIsoDate, isRealIsoDate } from "./dates";

describe("date helpers", () => {
  describe("isRealIsoDate", () => {
    it("returns true for real ISO calendar dates", () => {
      expect(isRealIsoDate("1995-06-05")).toBe(true);
      expect(isRealIsoDate("2000-02-29")).toBe(true);
    });

    it("returns false for malformed or impossible dates", () => {
      expect(isRealIsoDate("12/25/1990")).toBe(false);
      expect(isRealIsoDate("1995-02-31")).toBe(false);
      expect(isRealIsoDate("2001-02-29")).toBe(false);
      expect(isRealIsoDate("1900-02-29")).toBe(false);
      expect(isRealIsoDate("95-06-05")).toBe(false);
      expect(isRealIsoDate("")).toBe(false);
    });
  });

  describe("isFutureIsoDate", () => {
    it("returns true for future ISO dates", () => {
      expect(isFutureIsoDate("2999-01-01")).toBe(true);
    });

    it("returns false for past ISO dates", () => {
      expect(isFutureIsoDate("1995-06-05")).toBe(false);
    });

    it("returns false for today's application date", () => {
      const parts = new Intl.DateTimeFormat("en-US", {
        day: "2-digit",
        month: "2-digit",
        timeZone: "America/Los_Angeles",
        year: "numeric",
      }).formatToParts(new Date());
      const year = parts.find((part) => part.type === "year")?.value ?? "";
      const month = parts.find((part) => part.type === "month")?.value ?? "";
      const day = parts.find((part) => part.type === "day")?.value ?? "";
      const today = `${year}-${month}-${day}`;

      expect(isFutureIsoDate(today)).toBe(false);
    });

    it("returns false for malformed dates", () => {
      expect(isFutureIsoDate("invalid")).toBe(false);
      expect(isFutureIsoDate("12/31/2020")).toBe(false);
      expect(isFutureIsoDate("")).toBe(false);
    });
  });
});
