import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BikeCatalogItem } from "./bikes";
import { DustjunkieError, DustjunkieHttpError, DustjunkieNotEnabledError, DustjunkieResponseError } from "./errors";
import type { DustjunkieReservation } from "./reservations";

const mocks = vi.hoisted(() => ({
  requireDustjunkieConfig: vi.fn(),
  getDustjunkieCatalog: vi.fn(),
  submitDustjunkieReservationRequest: vi.fn(),
  getCampReservations: vi.fn(),
  listBikeInterestForYear: vi.fn(),
  getActiveCampYear: vi.fn(),
  getProfileById: vi.fn(),
  logError: vi.fn(),
  updateSet: vi.fn(),
  updateWhere: vi.fn(),
  selectWhere: vi.fn(),
  /** Other profiles in the camp sharing the member's email (the shared-email guard). */
  sharedEmailRows: [] as unknown[],
}));

vi.mock("./config", () => ({ requireDustjunkieConfig: mocks.requireDustjunkieConfig }));
vi.mock("./bikes", () => ({ getDustjunkieCatalog: mocks.getDustjunkieCatalog }));
vi.mock("./interest", () => ({ listBikeInterestForYear: mocks.listBikeInterestForYear }));
vi.mock("./reservation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./reservation")>()),
  submitDustjunkieReservationRequest: mocks.submitDustjunkieReservationRequest,
}));
vi.mock("./reservations", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./reservations")>()),
  getCampReservations: mocks.getCampReservations,
}));
vi.mock("../queries/active-year", () => ({ getActiveCampYear: mocks.getActiveCampYear }));
vi.mock("../queries/profiles", () => ({ getProfileById: mocks.getProfileById }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: mocks.logError }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: () => ({
        where: (w: unknown) => {
          mocks.selectWhere(w);
          return { limit: () => Promise.resolve(mocks.sharedEmailRows) };
        },
      }),
    }),
    update: () => ({
      set: (v: unknown) => {
        mocks.updateSet(v);
        return { where: (w: unknown) => mocks.updateWhere(w) };
      },
    }),
  },
}));

import {
  getBikeRentalCatalog,
  listBikeRentalReservations,
  listInterestedNotReserved,
  submitMemberBikeRentalRequest,
} from "./service";

const dialect = new PgDialect();
const render = (fragment: unknown) => dialect.sqlToQuery(fragment as SQL);

const CONFIG = {
  appId: "app1",
  campId: "camp1",
  campName: "Waffles and House",
  sourcePage: "wafflecamp-member-portal",
};

const catalogItem = (over: Partial<BikeCatalogItem> = {}): BikeCatalogItem => ({
  model: "Step-Thru Playa Cruiser (Aluminum)",
  bikeType: "pedal_bike",
  framePreference: "step-through",
  price: 150,
  deposit: 100,
  transportFee: 39.99,
  estimatedTotal: 289.99,
  totalCount: 4,
  ready: 2,
  ...over,
});

const reservation = (id: string, email: string | null): DustjunkieReservation => ({
  id,
  name: `Renter ${id}`,
  email,
  reservationType: null,
  bikeSummary: null,
  paymentAmount: null,
  paymentStatus: null,
  rentalStatus: null,
  waiverStatus: null,
  depositStatus: null,
  deliveryType: null,
  reservedAt: null,
});

const profile = (over: Record<string, unknown> = {}) => ({
  id: "p-1",
  orgId: "org-1",
  email: "member@example.com",
  firstName: "Ada",
  lastName: "Lovelace",
  ...over,
});

const VALID_INPUT = {
  model: "Step-Thru Playa Cruiser (Aluminum)",
  firstName: "Ada",
  lastName: "Lovelace",
  phone: "(555) 123-4567",
  billingStreet: "1 Main St",
  billingCity: "Reno",
  billingState: "NV",
  billingPostalCode: "89501",
  billingCountry: "US",
  agreementConfirmed: true,
};

const submit = (
  over: Partial<{ orgId: string; profileId: string; fallbackEmail: string | null; input: unknown }> = {},
) =>
  submitMemberBikeRentalRequest({
    orgId: "org-1",
    profileId: "p-1",
    fallbackEmail: "auth@example.com",
    input: VALID_INPUT,
    ...over,
  });

beforeEach(() => {
  vi.clearAllMocks();
  // No test in this file may reach DustJunkie: every vendor call is mocked above.
  vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    throw new Error("unexpected fetch in service.test.ts");
  });
  mocks.requireDustjunkieConfig.mockResolvedValue(CONFIG);
  mocks.getProfileById.mockResolvedValue(profile());
  mocks.getDustjunkieCatalog.mockResolvedValue([catalogItem()]);
  mocks.submitDustjunkieReservationRequest.mockResolvedValue({ requestId: "req-1", status: "pending" });
  mocks.updateWhere.mockResolvedValue(undefined);
  mocks.sharedEmailRows = [];
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("getBikeRentalCatalog", () => {
  it("fails closed when the camp is not enabled, without calling the vendor", async () => {
    mocks.requireDustjunkieConfig.mockRejectedValue(new DustjunkieNotEnabledError());
    await expect(getBikeRentalCatalog("org-1")).rejects.toBeInstanceOf(DustjunkieNotEnabledError);
    expect(mocks.getDustjunkieCatalog).not.toHaveBeenCalled();
  });

  it("fetches with the camp's config, defaulting to camp delivery", async () => {
    await expect(getBikeRentalCatalog("org-1")).resolves.toEqual([catalogItem()]);
    expect(mocks.requireDustjunkieConfig).toHaveBeenCalledWith("org-1");
    expect(mocks.getDustjunkieCatalog).toHaveBeenCalledWith(CONFIG, "camp_delivery");

    await getBikeRentalCatalog("org-1", "individual_pickup");
    expect(mocks.getDustjunkieCatalog).toHaveBeenLastCalledWith(CONFIG, "individual_pickup");
  });

  it("lets a vendor DustjunkieError through unchanged for the route's 502 mapping", async () => {
    const vendor = new DustjunkieHttpError("DustJunkie API returned 500", 500);
    mocks.getDustjunkieCatalog.mockRejectedValue(vendor);
    await expect(getBikeRentalCatalog("org-1")).rejects.toBe(vendor);
  });
});

describe("listBikeRentalReservations", () => {
  const camp = [
    reservation("r1", "member@example.com"),
    reservation("r2", "someone.else@example.com"),
    reservation("r3", "MEMBER@example.com"),
    reservation("r4", null),
  ];

  beforeEach(() => {
    mocks.getCampReservations.mockResolvedValue(camp);
  });

  it("returns every renter for the camp scope", async () => {
    await expect(listBikeRentalReservations("org-1", { scope: "camp" })).resolves.toEqual(camp);
    expect(mocks.getCampReservations).toHaveBeenCalledWith(CONFIG);
    expect(mocks.getProfileById).not.toHaveBeenCalled();
  });

  it("returns only the member's own rows — foreign renters never leave the function", async () => {
    const result = await listBikeRentalReservations("org-1", { scope: "member", profileId: "p-1" });
    expect(result.map((r) => r.id)).toEqual(["r1", "r3"]);
    expect(result.every((r) => r.email?.toLowerCase() === "member@example.com")).toBe(true);
    expect(mocks.getProfileById).toHaveBeenCalledWith("p-1", "org-1");
  });

  it("falls back to the given email when the profile has none", async () => {
    mocks.getProfileById.mockResolvedValue(profile({ email: null }));
    const result = await listBikeRentalReservations("org-1", {
      scope: "member",
      profileId: "p-1",
      fallbackEmail: "someone.else@example.com",
    });
    expect(result.map((r) => r.id)).toEqual(["r2"]);
  });

  it("returns nothing (and skips the vendor) when the member has no email at all", async () => {
    mocks.getProfileById.mockResolvedValue(profile({ email: null }));
    await expect(
      listBikeRentalReservations("org-1", { scope: "member", profileId: "p-1", fallbackEmail: null }),
    ).resolves.toEqual([]);
    expect(mocks.getCampReservations).not.toHaveBeenCalled();
  });

  // #1955 review: email is the only member-to-renter link, and profile emails are not unique.
  it("refuses a member list when another camp profile shares the email, without calling the vendor", async () => {
    mocks.sharedEmailRows = [{ id: "p-2" }];
    await expect(listBikeRentalReservations("org-1", { scope: "member", profileId: "p-1" })).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(mocks.getCampReservations).not.toHaveBeenCalled();

    const guard = render(mocks.selectWhere.mock.calls[0]?.[0]);
    expect(guard.sql).toContain('"profiles"."org_id" = $1');
    expect(guard.sql).toContain('lower(btrim("profiles"."email"::text)) = $2');
    expect(guard.sql).toContain('"profiles"."id" <> $3');
    expect(guard.params).toEqual(["org-1", "member@example.com", "p-1"]);
  });

  // #1955 review: citext handles case but not whitespace. The guard must normalize like
  // findMemberReservations (trim + lowercase), on both the stored column and the resolved email.
  it("normalizes whitespace and case on both sides of the shared-email guard", async () => {
    mocks.getProfileById.mockResolvedValue(profile({ email: "  Member@Example.com " }));
    await listBikeRentalReservations("org-1", { scope: "member", profileId: "p-1" });

    const guard = render(mocks.selectWhere.mock.calls[0]?.[0]);
    expect(guard.sql).toContain('lower(btrim("profiles"."email"::text))');
    expect(guard.params).toEqual(["org-1", "member@example.com", "p-1"]);
  });

  it("applies the shared-email guard to the fallback email too", async () => {
    mocks.getProfileById.mockResolvedValue(profile({ email: null }));
    mocks.sharedEmailRows = [{ id: "p-2" }];
    await expect(
      listBikeRentalReservations("org-1", {
        scope: "member",
        profileId: "p-1",
        fallbackEmail: "someone.else@example.com",
      }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(render(mocks.selectWhere.mock.calls[0]?.[0]).params).toEqual(["org-1", "someone.else@example.com", "p-1"]);
  });

  it("does not run the shared-email guard for the camp-wide scope", async () => {
    await listBikeRentalReservations("org-1", { scope: "camp" });
    expect(mocks.selectWhere).not.toHaveBeenCalled();
  });

  it("404s a member who is not in this camp, without calling the vendor", async () => {
    mocks.getProfileById.mockResolvedValue(undefined);
    await expect(listBikeRentalReservations("org-b", { scope: "member", profileId: "p-1" })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(mocks.getProfileById).toHaveBeenCalledWith("p-1", "org-b");
    expect(mocks.getCampReservations).not.toHaveBeenCalled();
  });

  it("fails closed when the camp is not enabled", async () => {
    mocks.requireDustjunkieConfig.mockRejectedValue(new DustjunkieNotEnabledError());
    await expect(listBikeRentalReservations("org-1", { scope: "member", profileId: "p-1" })).rejects.toBeInstanceOf(
      DustjunkieNotEnabledError,
    );
    expect(mocks.getProfileById).not.toHaveBeenCalled();
    expect(mocks.getCampReservations).not.toHaveBeenCalled();
  });
});

describe("submitMemberBikeRentalRequest", () => {
  it("submits with the server-resolved bike, frame, delivery and profile email", async () => {
    await expect(submit()).resolves.toEqual({ requestId: "req-1", status: "pending" });
    expect(mocks.getDustjunkieCatalog).toHaveBeenCalledWith(CONFIG, "camp_delivery");
    expect(mocks.submitDustjunkieReservationRequest).toHaveBeenCalledWith(CONFIG, {
      email: "member@example.com",
      firstName: "Ada",
      lastName: "Lovelace",
      phone: "(555) 123-4567",
      billing: { street: "1 Main St", city: "Reno", state: "NV", postalCode: "89501", country: "US" },
      bikeType: "pedal_bike",
      displayName: "Step-Thru Playa Cruiser (Aluminum)",
      framePreference: "step-through",
      delivery: "camp_delivery",
      agreementConfirmed: true,
    });
  });

  it("normalizes a missing requestId/status to null", async () => {
    mocks.submitDustjunkieReservationRequest.mockResolvedValue({ requestId: undefined, status: undefined });
    await expect(submit()).resolves.toEqual({ requestId: null, status: null });
  });

  it("falls back to the member token's email when the profile email is null", async () => {
    mocks.getProfileById.mockResolvedValue(profile({ email: null }));
    await submit({ fallbackEmail: "auth@example.com" });
    expect(mocks.submitDustjunkieReservationRequest).toHaveBeenCalledWith(
      CONFIG,
      expect.objectContaining({ email: "auth@example.com" }),
    );
  });

  it("rejects a member with no email anywhere, before calling the vendor", async () => {
    mocks.getProfileById.mockResolvedValue(profile({ email: null }));
    await expect(submit({ fallbackEmail: null })).rejects.toThrow(ValidationError);
    expect(mocks.getDustjunkieCatalog).not.toHaveBeenCalled();
    expect(mocks.submitDustjunkieReservationRequest).not.toHaveBeenCalled();
  });

  it("rejects invalid input with field errors, before any read or write", async () => {
    const err = await submit({ input: { ...VALID_INPUT, agreementConfirmed: false } }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).fields).toEqual({
      agreementConfirmed: "You must accept the rental agreement and waiver",
    });
    expect(mocks.getProfileById).not.toHaveBeenCalled();
    expect(mocks.updateSet).not.toHaveBeenCalled();
    expect(mocks.getDustjunkieCatalog).not.toHaveBeenCalled();
  });

  it("rejects an unknown model as a ValidationError", async () => {
    const err = await submit({ input: { ...VALID_INPUT, model: "Hoverboard" } }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as Error).message).toBe("That bike is no longer available to book");
    expect(mocks.submitDustjunkieReservationRequest).not.toHaveBeenCalled();
  });

  it("rejects a sold-out model as a ConflictError", async () => {
    mocks.getDustjunkieCatalog.mockResolvedValue([catalogItem({ ready: 0 })]);
    const err = await submit().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err).not.toBeInstanceOf(ValidationError);
    expect((err as Error).message).toBe("That bike is sold out");
    expect(mocks.submitDustjunkieReservationRequest).not.toHaveBeenCalled();
  });

  it('backfills only the blank ("") name fields, scoped to the profile and org', async () => {
    mocks.getProfileById.mockResolvedValue(profile({ firstName: "Grace", lastName: "" }));
    await submit();
    expect(mocks.updateSet).toHaveBeenCalledTimes(1);
    const set = mocks.updateSet.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(set).toMatchObject({ lastName: "Lovelace" });
    expect(set).not.toHaveProperty("firstName");
    const where = render(mocks.updateWhere.mock.calls[0]?.[0]);
    expect(where.sql).toContain('"profiles"."id" = $1');
    expect(where.sql).toContain('"profiles"."org_id" = $2');
    expect(where.params).toEqual(["p-1", "org-1"]);
  });

  it("treats whitespace-only names as blank and fills both", async () => {
    mocks.getProfileById.mockResolvedValue(profile({ firstName: "", lastName: "  " }));
    await submit();
    expect(mocks.updateSet).toHaveBeenCalledWith(expect.objectContaining({ firstName: "Ada", lastName: "Lovelace" }));
  });

  it("does not write when both names are already set", async () => {
    await submit();
    expect(mocks.updateSet).not.toHaveBeenCalled();
  });

  it("still submits when the name backfill fails, and logs no PII", async () => {
    mocks.getProfileById.mockResolvedValue(profile({ firstName: "", lastName: "" }));
    mocks.updateWhere.mockRejectedValue(new Error('Failed query: update "profiles"\nparams: Ada,Lovelace,p-1,org-1'));

    await expect(submit()).resolves.toEqual({ requestId: "req-1", status: "pending" });
    expect(mocks.submitDustjunkieReservationRequest).toHaveBeenCalledTimes(1);
    expect(mocks.logError).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(mocks.logError.mock.calls[0], (_k, v: unknown) =>
      v instanceof Error ? v.message : v,
    );
    expect(logged).not.toContain("Ada");
    expect(logged).not.toContain("Lovelace");
  });

  it("fails closed when the camp is not enabled, before any read or write", async () => {
    mocks.requireDustjunkieConfig.mockRejectedValue(new DustjunkieNotEnabledError());
    await expect(submit()).rejects.toBeInstanceOf(DustjunkieNotEnabledError);
    expect(mocks.getProfileById).not.toHaveBeenCalled();
    expect(mocks.updateSet).not.toHaveBeenCalled();
    expect(mocks.submitDustjunkieReservationRequest).not.toHaveBeenCalled();
  });

  it("wrong-org deny: config and profile lookups use only the given orgId", async () => {
    mocks.requireDustjunkieConfig.mockImplementation(async (orgId: string) => {
      if (orgId !== "org-1") throw new DustjunkieNotEnabledError();
      return CONFIG;
    });
    await expect(submit({ orgId: "org-b" })).rejects.toBeInstanceOf(DustjunkieNotEnabledError);
    expect(mocks.requireDustjunkieConfig).toHaveBeenCalledWith("org-b");
    expect(mocks.requireDustjunkieConfig).not.toHaveBeenCalledWith("org-1");
    expect(mocks.submitDustjunkieReservationRequest).not.toHaveBeenCalled();
  });

  it("404s a profile that is not in this camp, without writing or calling the vendor", async () => {
    mocks.getProfileById.mockResolvedValue(undefined);
    await expect(submit()).rejects.toBeInstanceOf(NotFoundError);
    expect(mocks.getProfileById).toHaveBeenCalledWith("p-1", "org-1");
    expect(mocks.updateSet).not.toHaveBeenCalled();
    expect(mocks.getDustjunkieCatalog).not.toHaveBeenCalled();
  });

  it("lets a vendor submit failure through as a DustjunkieError", async () => {
    mocks.submitDustjunkieReservationRequest.mockRejectedValue(
      new DustjunkieResponseError("DustJunkie returned an unexpected reservation response"),
    );
    await expect(submit()).rejects.toBeInstanceOf(DustjunkieError);
  });
});

describe("listInterestedNotReserved", () => {
  const interest = [
    {
      userId: "u1",
      wantsBikeRental: true,
      bikeTypePreference: "ebike",
      arrivalDate: null,
      profiles: { name: "Reserved Member", email: "member@example.com" },
    },
    {
      userId: "u2",
      wantsBikeRental: true,
      bikeTypePreference: "pedal",
      arrivalDate: "2026-08-25",
      profiles: { name: "Not Yet", email: "notyet@example.com" },
    },
  ];

  beforeEach(() => {
    mocks.getActiveCampYear.mockResolvedValue(2026);
    mocks.listBikeInterestForYear.mockResolvedValue(interest);
    mocks.getCampReservations.mockResolvedValue([reservation("r1", "member@example.com")]);
  });

  it("matches the active camp year's interest against the camp's reservations", async () => {
    await expect(listInterestedNotReserved("org-1")).resolves.toEqual({
      year: 2026,
      items: [
        {
          userId: "u2",
          name: "Not Yet",
          email: "notyet@example.com",
          bikeTypePreference: "pedal",
          arrivalDate: "2026-08-25",
          unmatchable: false,
        },
      ],
    });
    expect(mocks.getActiveCampYear).toHaveBeenCalledWith("org-1");
    expect(mocks.listBikeInterestForYear).toHaveBeenCalledWith("org-1", 2026);
    expect(mocks.getCampReservations).toHaveBeenCalledWith(CONFIG);
  });

  it("throws (no false all-clear) when the interest query fails", async () => {
    const dbError = new Error("connection terminated");
    mocks.listBikeInterestForYear.mockRejectedValue(dbError);
    const err = await listInterestedNotReserved("org-1").catch((e: unknown) => e);
    expect(err).toBe(dbError);
    expect(err).not.toBeInstanceOf(DustjunkieError);
  });

  it("throws (no everyone-flagged list) when the vendor fetch fails", async () => {
    mocks.getCampReservations.mockRejectedValue(new DustjunkieHttpError("DustJunkie API returned 503", 503));
    await expect(listInterestedNotReserved("org-1")).rejects.toBeInstanceOf(DustjunkieError);
  });

  it("fails closed when the camp is not enabled", async () => {
    mocks.requireDustjunkieConfig.mockRejectedValue(new DustjunkieNotEnabledError());
    await expect(listInterestedNotReserved("org-1")).rejects.toBeInstanceOf(DustjunkieNotEnabledError);
    expect(mocks.listBikeInterestForYear).not.toHaveBeenCalled();
    expect(mocks.getCampReservations).not.toHaveBeenCalled();
  });
});
