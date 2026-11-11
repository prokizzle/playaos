/** The profile page shows what a save would keep: the main event carries annual-only values (ADR-132). */
import { campParticipationDetails, eventParticipations, memberCampYears } from "@playa-os/db/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  mainEventYear: vi.fn(),
  rows: new Map<unknown, unknown[]>(),
  selected: [] as unknown[],
}));

/** Each select resolves to the rows queued for the table it reads. */
function makeDb() {
  return {
    select: () => ({
      from: (table: unknown) => {
        m.selected.push(table);
        return { where: () => ({ limit: () => Promise.resolve(m.rows.get(table) ?? []) }) };
      },
    }),
  };
}

vi.mock("@playa-os/db/client", () => {
  const db = makeDb();
  return { dbAdmin: { ...db, transaction: (fn: (tx: unknown) => unknown) => fn(makeDb()) } };
});
vi.mock("./write", () => ({ mainEventYear: m.mainEventYear }));

const { readMemberEventParticipationFields, readMemberYearParticipationFields, withCarriedAnnualValues } = await import(
  "./member-profile-read"
);

const ids = { orgId: "org-1", eventId: "event-main", profileId: "member-1" };
const OLD = "2026-01-01T00:00:00Z";
const NEW = "2026-06-01T00:00:00Z";
const participation = {
  id: "part-1",
  attendanceResponse: "attending",
  arrivalDate: "2026-08-24",
  departureDate: null,
  fieldsUpdatedAt: NEW,
};

beforeEach(() => {
  m.mainEventYear.mockReset().mockResolvedValue(2026);
  m.rows.clear();
  m.selected.length = 0;
});

describe("withCarriedAnnualValues", () => {
  it("shows a value held only on the annual row", () => {
    // Arrange
    const before = { updatedAt: OLD, burnerAirArrivalDate: "2026-08-22", departureDate: "2026-09-01" };

    // Act
    const fields = withCarriedAnnualValues(participation, { updatedAt: NEW, burnerAirArrivalDate: null }, before);

    // Assert
    expect(fields.burnerAirArrivalDate).toBe("2026-08-22");
    expect(fields.departureDate).toBe("2026-09-01");
  });

  it("keeps a newer event value over an older annual one", () => {
    // Arrange
    const before = { updatedAt: OLD, arrivalDate: "2026-08-20", transportMode: "rv" };

    // Act
    const fields = withCarriedAnnualValues(participation, { updatedAt: NEW, transportMode: "burner_bus" }, before);

    // Assert
    expect(fields.arrivalDate).toBe("2026-08-24");
    expect(fields.transportMode).toBe("burner_bus");
  });

  it("takes a newer annual value over the event one", () => {
    // Arrange
    const before = { updatedAt: "2026-07-01T00:00:00Z", transportMode: "rv" };

    // Act
    const fields = withCarriedAnnualValues(participation, { updatedAt: NEW, transportMode: "burner_bus" }, before);

    // Assert
    expect(fields.transportMode).toBe("rv");
  });

  it("drops carried dates that would invert the event's pair, as the writer does", () => {
    // Arrange: the event has arrival 08-24 and no departure; the newer annual row departs 08-23.
    const before = { updatedAt: "2026-07-01T00:00:00Z", arrivalDate: null, departureDate: "2026-08-23" };

    // Act
    const fields = withCarriedAnnualValues(participation, undefined, before);

    // Assert
    expect(fields.arrivalDate).toBe("2026-08-24");
    expect(fields.departureDate).toBeNull();
  });

  it("carries both annual dates when they make a valid pair", () => {
    // Arrange
    const before = { updatedAt: "2026-07-01T00:00:00Z", arrivalDate: "2026-08-20", departureDate: "2026-09-01" };

    // Act
    const fields = withCarriedAnnualValues(participation, undefined, before);

    // Assert
    expect(fields.arrivalDate).toBe("2026-08-20");
    expect(fields.departureDate).toBe("2026-09-01");
  });

  it("moves bike interest as one answer", () => {
    // Arrange
    const before = { updatedAt: OLD, wantsBikeRental: true, bikeTypePreference: "ebike" };

    // Act
    const fields = withCarriedAnnualValues(
      participation,
      { updatedAt: NEW, wantsBikeRental: null, bikeTypePreference: "pedal" },
      before,
    );

    // Assert
    expect(fields).toMatchObject({ wantsBikeRental: true, bikeTypePreference: "ebike" });
  });

  it("reads the event alone without an annual row, with missing values as null", () => {
    // Act
    const fields = withCarriedAnnualValues(participation, undefined, undefined);

    // Assert
    expect(fields).toMatchObject({ attendanceResponse: "attending", arrivalDate: "2026-08-24", transportMode: null });
  });
});

describe("readMemberEventParticipationFields", () => {
  it("falls back to the rendered year's annual row on the main event", async () => {
    // Arrange
    m.rows.set(eventParticipations, [participation]);
    m.rows.set(campParticipationDetails, [{ updatedAt: NEW, burnerAirArrivalDate: null }]);
    m.rows.set(memberCampYears, [{ updatedAt: OLD, burnerAirArrivalDate: "2026-08-22" }]);

    // Act
    const fields = await readMemberEventParticipationFields(ids, 2026);

    // Assert
    expect(m.mainEventYear).toHaveBeenCalledWith(expect.anything(), "org-1", "event-main");
    expect(fields?.burnerAirArrivalDate).toBe("2026-08-22");
  });

  it("never reads the annual row for an event that is not the year's main event", async () => {
    // Arrange
    m.mainEventYear.mockResolvedValue(null);
    m.rows.set(eventParticipations, [participation]);
    m.rows.set(memberCampYears, [{ updatedAt: OLD, burnerAirArrivalDate: "2026-08-22" }]);

    // Act
    const fields = await readMemberEventParticipationFields({ ...ids, eventId: "work-weekend" }, 2026);

    // Assert
    expect(fields?.burnerAirArrivalDate).toBeNull();
    expect(m.selected).not.toContain(memberCampYears);
  });

  it("never falls back when the main event belongs to another year than the rendered one", async () => {
    // Arrange
    m.mainEventYear.mockResolvedValue(2025);
    m.rows.set(eventParticipations, [participation]);
    m.rows.set(memberCampYears, [{ updatedAt: OLD, burnerAirArrivalDate: "2026-08-22" }]);

    // Act
    await readMemberEventParticipationFields(ids, 2026);

    // Assert
    expect(m.selected).not.toContain(memberCampYears);
  });

  it.each(["declined", "cancelled"])(
    "treats a %s participation as none for a member-facing read (#2441 review)",
    async (status) => {
      // Arrange
      m.rows.set(eventParticipations, [{ ...participation, status }]);

      // Act
      const fields = await readMemberEventParticipationFields(ids, 2026, { memberVisibleOnly: true });

      // Assert
      expect(fields).toBeNull();
      expect(m.mainEventYear).not.toHaveBeenCalled();
    },
  );

  it.each(["pending", "confirmed", "waitlisted", "legacy_unknown"])(
    "reads a %s participation for a member-facing read",
    async (status) => {
      m.rows.set(eventParticipations, [{ ...participation, status }]);
      const fields = await readMemberEventParticipationFields(ids, 2026, { memberVisibleOnly: true });
      expect(fields?.arrivalDate).toBe("2026-08-24");
      expect(fields).not.toHaveProperty("status");
    },
  );

  it("keeps a declined participation for an admin read, which leaves the option off", async () => {
    m.rows.set(eventParticipations, [{ ...participation, status: "declined" }]);
    const fields = await readMemberEventParticipationFields(ids, 2026);
    expect(fields?.arrivalDate).toBe("2026-08-24");
  });

  it("returns null when the member has no participation in the event", async () => {
    // Act
    const fields = await readMemberEventParticipationFields(ids, 2026);

    // Assert
    expect(fields).toBeNull();
    expect(m.mainEventYear).not.toHaveBeenCalled();
  });
});

describe("readMemberYearParticipationFields", () => {
  it("returns the annual row's values, missing ones as null", async () => {
    // Arrange
    m.rows.set(memberCampYears, [{ updatedAt: OLD, arrivalDate: "2026-08-24", wantsBikeRental: false }]);

    // Act
    const fields = await readMemberYearParticipationFields({ orgId: "org-1", profileId: "member-1", year: 2026 });

    // Assert
    expect(fields).toMatchObject({ arrivalDate: "2026-08-24", wantsBikeRental: false, transportMode: null });
    expect(fields).not.toHaveProperty("updatedAt");
  });

  it("returns null without an annual row", async () => {
    // Act
    const fields = await readMemberYearParticipationFields({ orgId: "org-1", profileId: "member-1", year: 2026 });

    // Assert
    expect(fields).toBeNull();
  });
});
