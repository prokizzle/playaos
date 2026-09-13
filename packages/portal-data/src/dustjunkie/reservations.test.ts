import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type BikeInterestRow,
  type DustjunkieReservation,
  findInterestedNotReserved,
  findMemberReservations,
  getCampReservations,
  parseBikeSummary,
  reservationEmailSet,
  toReservation,
} from "./reservations";
import type { DustjunkieRenter } from "./schemas";

const renter = (overrides: Partial<DustjunkieRenter> = {}): DustjunkieRenter => ({
  id: "r1",
  camp_id: "camp",
  first_name: "Bennett",
  last_name: "Lane",
  email: "bennettlane@example.com",
  reservation_type: "pedal_bike",
  payment_amount: 699.99,
  payment_status: "Pending",
  rental_status: "Reserved",
  waiver_status: "Not Signed",
  notes: "Pending payment. Bike: Step-Thru Playa Cruiser (Aluminum) — Camp Group: Waffles / House — Waffles truck",
  created_date: "2026-06-12T15:09:55.291000",
  ...overrides,
});

const interestRow = (overrides: Partial<BikeInterestRow> = {}): BikeInterestRow => ({
  userId: "u1",
  wantsBikeRental: true,
  bikeTypePreference: "ebike",
  arrivalDate: "2026-08-25",
  profiles: { name: "Cat Moreau", email: "cat.moreau@example.com" },
  ...overrides,
});

describe("parseBikeSummary", () => {
  it("extracts the bike description between 'Bike:' and 'Camp Group'", () => {
    expect(parseBikeSummary("Pending payment. Bike: Classic Electric Cruiser — Camp Group: Waffles")).toBe(
      "Classic Electric Cruiser",
    );
  });

  it("tolerates a plain hyphen or en-dash delimiter", () => {
    expect(parseBikeSummary("Bike: Cruiser - Camp Group: Waffles")).toBe("Cruiser");
    expect(parseBikeSummary("Bike: Cruiser – Camp Group: Waffles")).toBe("Cruiser");
  });

  it("returns null when there is no bike marker or notes", () => {
    expect(parseBikeSummary(null)).toBeNull();
    expect(parseBikeSummary("just a note")).toBeNull();
  });
});

describe("toReservation", () => {
  it("normalizes a renter and parses the bike summary + name", () => {
    expect(toReservation(renter())).toMatchObject({
      id: "r1",
      name: "Bennett Lane",
      email: "bennettlane@example.com",
      reservationType: "pedal_bike",
      bikeSummary: "Step-Thru Playa Cruiser (Aluminum)",
      paymentAmount: 699.99,
      paymentStatus: "Pending",
      rentalStatus: "Reserved",
    });
  });

  it("falls back to email then 'Unknown' when names are missing", () => {
    expect(toReservation(renter({ first_name: null, last_name: null })).name).toBe("bennettlane@example.com");
    expect(toReservation(renter({ first_name: null, last_name: null, email: null })).name).toBe("Unknown");
  });
});

describe("findMemberReservations", () => {
  const reservations = [
    { id: "1", email: "Cat@Example.com" },
    { id: "2", email: "  cat@example.com " },
    { id: "3", email: "other@example.com" },
    { id: "4", email: null },
  ] as DustjunkieReservation[];

  it("matches a member's reservations by email, case- and whitespace-insensitive", () => {
    const mine = findMemberReservations(reservations, "cat@example.com");
    expect(mine.map((r) => r.id)).toEqual(["1", "2"]);
  });

  it("returns empty for a member with no email", () => {
    expect(findMemberReservations(reservations, null)).toEqual([]);
    expect(findMemberReservations(reservations, "   ")).toEqual([]);
  });
});

describe("reservationEmailSet", () => {
  it("lowercases and drops empty emails", () => {
    const reservations = [{ email: "A@B.com" }, { email: null }, { email: "  c@d.com " }] as DustjunkieReservation[];
    const set = reservationEmailSet(reservations);
    expect(set.has("a@b.com")).toBe(true);
    expect(set.has("c@d.com")).toBe(true);
    expect(set.size).toBe(2);
  });
});

describe("findInterestedNotReserved", () => {
  const reservations = [toReservation(renter({ email: "bennettlane@example.com" }))];

  it("returns interested members whose email is not in the reservations", () => {
    const result = findInterestedNotReserved([interestRow({ userId: "u-cat" })], reservations);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ userId: "u-cat", name: "Cat Moreau", unmatchable: false });
  });

  it("excludes members who already have a reservation (case-insensitive email)", () => {
    const reserved = interestRow({
      userId: "u-ben",
      profiles: { name: "Ben", email: "BENNETTLANE@example.com" } as BikeInterestRow["profiles"],
    });
    expect(findInterestedNotReserved([reserved], reservations)).toHaveLength(0);
  });

  it("excludes members who don't want a bike", () => {
    expect(findInterestedNotReserved([interestRow({ wantsBikeRental: false })], reservations)).toHaveLength(0);
    expect(findInterestedNotReserved([interestRow({ wantsBikeRental: null })], reservations)).toHaveLength(0);
  });

  it("flags members with no email as unmatchable but still lists them", () => {
    const noEmail = interestRow({
      userId: "u-none",
      profiles: { name: "No Email", email: null } as BikeInterestRow["profiles"],
    });
    const result = findInterestedNotReserved([noEmail], reservations);
    expect(result).toHaveLength(1);
    expect(result[0].unmatchable).toBe(true);
  });

  it("treats a whitespace-only email as unmatchable, not as a real match", () => {
    const blank = interestRow({
      userId: "u-blank",
      profiles: { name: "Blank", email: "   " } as BikeInterestRow["profiles"],
    });
    const result = findInterestedNotReserved([blank], reservations);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ unmatchable: true, email: null });
  });
});

describe("getCampReservations", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("queries the configured camp and returns reservations newest first", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(
          JSON.stringify([
            renter({ id: "old", created_date: "2026-06-01T00:00:00" }),
            renter({ id: "new", created_date: "2026-07-01T00:00:00" }),
          ]),
          { status: 200 },
        ),
      );

    const result = await getCampReservations({ appId: "app1", campId: "camp1" });

    expect(fetchMock.mock.calls[0][0]).toContain("/apps/app1/entities/Renter?q=");
    expect(fetchMock.mock.calls[0][0]).toContain(encodeURIComponent(JSON.stringify({ camp_id: "camp1" })));
    expect(result.map((r) => r.id)).toEqual(["new", "old"]);
  });

  // #1955 review: order by parsed time, not string comparison, so a vendor format change
  // cannot silently misorder the list. Missing or unparseable dates sort last, by id.
  it("orders by parsed time across date formats, with undated rows last", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify([
          renter({ id: "b-undated", created_date: null }),
          renter({ id: "june-iso", created_date: "2026-06-12T15:09:55.291000" }),
          renter({ id: "a-garbage", created_date: "not a date" }),
          renter({ id: "july-long", created_date: "July 1, 2026" }),
          renter({ id: "may-iso", created_date: "2026-05-30T08:00:00Z" }),
        ]),
        { status: 200 },
      ),
    );

    const result = await getCampReservations({ appId: "app1", campId: "camp1" });

    expect(result.map((r) => r.id)).toEqual(["july-long", "june-iso", "may-iso", "a-garbage", "b-undated"]);
  });
});
