import { memberCampYears } from "@playa-os/db/schema";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { assertParticipationDates, datesInOrder, PARTICIPATION_DATE_FIELDS } from "./dates";
import { datePairValid } from "./mirror";

describe("participation dates (playa-0i3qp.11.2.36)", () => {
  it("lists every member_camp_years date column", () => {
    const dateColumns = Object.entries(getTableColumns(memberCampYears))
      .filter(([, column]) => column.columnType === "PgDateString")
      .map(([key]) => key)
      .sort();
    expect([...PARTICIPATION_DATE_FIELDS].sort()).toEqual(dateColumns);
  });

  it.each(["2026-9-30", "09/30/2026", "2026-02-30", "abc", "2026-09-30T00:00:00Z", 20260930, "0000-01-01"])(
    "refuses %s with a ValidationError naming the field",
    (value) => {
      expect(() => assertParticipationDates({ burnerAirDepartureDate: value })).toThrow(ValidationError);
      try {
        assertParticipationDates({ arrivalDate: "2026-08-25", burnerAirDepartureDate: value });
      } catch (error) {
        expect((error as ValidationError).fields).toEqual({ burnerAirDepartureDate: "Must be a date (YYYY-MM-DD)" });
      }
    },
  );

  it("passes canonical dates, null, undefined and non-date fields", () => {
    expect(() =>
      assertParticipationDates({
        arrivalDate: "2026-08-25",
        departureDate: null,
        buildArrivalDate: undefined,
        arrivalTime: "morning",
      }),
    ).not.toThrow();
  });

  it("orders pairs as calendar days", () => {
    expect(datesInOrder("2026-09-30", "2026-10-01")).toBe(true);
    expect(datesInOrder("2026-10-05", "2026-10-10")).toBe(true);
    expect(datesInOrder("2026-10-01", "2026-09-30")).toBe(false);
    expect(datesInOrder(null, "2026-09-30")).toBe(true);
    expect(datesInOrder("2026-09-30", undefined)).toBe(true);
  });

  it("refuses year 0000, which Postgres does not have, and accepts year 0001", () => {
    expect(() => assertParticipationDates({ arrivalDate: "0000-12-31" })).toThrow(ValidationError);
    expect(assertParticipationDates({ arrivalDate: "0001-01-01", departureDate: "0099-12-31" })).toBeUndefined();
  });

  it("orders years below 100 as written, not as 19xx", () => {
    expect(assertParticipationDates({ arrivalDate: "0099-12-31", departureDate: "0100-01-01" })).toBeUndefined();
    expect(datesInOrder("0099-12-31", "0100-01-01")).toBe(true);
    expect(datesInOrder("0100-01-01", "0099-12-31")).toBe(false);
  });

  it("datePairValid compares the resulting pair as dates", () => {
    const row = { arrivalDate: "2026-10-05", departureDate: "2026-10-10" };
    expect(datePairValid({}, row)).toBe(true);
    expect(datePairValid({ departureDate: "2026-10-04" }, row)).toBe(false);
    expect(datePairValid({ arrivalDate: "2026-10-10" }, row)).toBe(true);
    expect(datePairValid({ arrivalDate: null }, { arrivalDate: null, departureDate: "2026-10-01" })).toBe(true);
  });
});
