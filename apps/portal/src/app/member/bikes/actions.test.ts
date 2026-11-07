import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * `reserveBike` on the rendered scope (ADR-132, playa-0i3qp.11.2.22). The token is re-authorized
 * with `mutate_own` and the member options (never the cookie), the duplicate check and the waiver
 * lookup are bound to that scope, and the insert carries the scope's event and year. A member's
 * archived or unpublished event token surfaces as Forbidden and writes nothing.
 */

type SqlArg = Parameters<PgDialect["sqlToQuery"]>[0];

const h = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockResolveScope: vi.fn(),
  mockTypeFindFirst: vi.fn(),
  mockRentalFindFirst: vi.fn(),
  mockDocFindFirst: vi.fn(),
  mockSignatureFindFirst: vi.fn(),
  mockInsertValues: vi.fn(),
  mockInsert: vi.fn(),
  mockMemberBikes: vi.fn(),
  mockTrack: vi.fn(),
  memberOptions: { allowEvent: () => true },
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    insert: h.mockInsert,
    query: {
      bikeTypes: { findFirst: h.mockTypeFindFirst },
      bikeRentals: { findFirst: h.mockRentalFindFirst },
      documents: { findFirst: h.mockDocFindFirst },
      documentSignatures: { findFirst: h.mockSignatureFindFirst },
    },
  },
}));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
  requireOrgContext: h.mockRequireOrgContext,
}));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: h.mockResolveScope }));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: h.memberOptions }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { memberBikes: h.mockMemberBikes } }));
vi.mock("@playa-os/portal-data/analytics", () => ({
  track: h.mockTrack,
  EVENTS: new Proxy({}, { get: (_t, k) => String(k) }),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { reserveBike } from "./actions";

const ACTOR = { orgId: "org-1", profileId: "member-1", role: "member" };
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2026);

function toQuery(condition: unknown, what: string) {
  if (!condition) throw new Error(`${what} was never filtered`);
  return new PgDialect().sqlToQuery(condition as SqlArg);
}

function rentalWhere() {
  return toQuery(h.mockRentalFindFirst.mock.calls[0]?.[0]?.where, "bike_rentals");
}

function insertedRow() {
  return h.mockInsertValues.mock.calls[0]?.[0];
}

beforeEach(() => {
  for (const mock of [
    h.mockRequireOrgContext,
    h.mockRequireAdminContext,
    h.mockResolveScope,
    h.mockTypeFindFirst,
    h.mockRentalFindFirst,
    h.mockDocFindFirst,
    h.mockSignatureFindFirst,
    h.mockInsertValues,
    h.mockInsert,
    h.mockMemberBikes,
    h.mockTrack,
  ]) {
    mock.mockReset();
  }
  h.mockRequireOrgContext.mockResolvedValue(ACTOR);
  h.mockResolveScope.mockResolvedValue(EVENT_A);
  h.mockTypeFindFirst.mockResolvedValue({ depositAmount: "50.00" });
  h.mockRentalFindFirst.mockResolvedValue(undefined);
  h.mockDocFindFirst.mockResolvedValue({ id: "waiver-a" });
  h.mockSignatureFindFirst.mockResolvedValue({ id: "sig-1" });
  h.mockInsertValues.mockResolvedValue(undefined);
  h.mockInsert.mockReturnValue({ values: h.mockInsertValues });
  h.mockTrack.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("reserveBike", () => {
  it("re-authorizes exactly the rendered token with mutate_own and the member options", async () => {
    const result = await reserveBike("event-a", "type-1");

    expect(result.success).toBe(true);
    expect(h.mockResolveScope).toHaveBeenCalledTimes(1);
    expect(h.mockResolveScope).toHaveBeenCalledWith(ACTOR, "event-a", "mutate_own", {
      ...h.memberOptions,
      access: "write",
    });
  });

  it("inserts the rental for the member in event A, carrying A's id and the scope's year", async () => {
    const result = await reserveBike("event-a", "type-1");

    expect(result.success).toBe(true);
    expect(insertedRow()).toEqual(
      expect.objectContaining({
        memberId: "member-1",
        typeId: "type-1",
        eventId: "event-a",
        year: 2026,
        orgId: "org-1",
        status: "pending_payment",
        depositAmount: "50.00",
        waiverDocumentId: "waiver-a",
      }),
    );
    expect(h.mockMemberBikes).toHaveBeenCalledOnce();
    expect(h.mockTrack).toHaveBeenCalledWith("member-1", "BIKE_RESERVED", { bikeTypeId: "type-1" });
  });

  it("checks for an active rental in event A only, so a rental in event B does not conflict", async () => {
    await reserveBike("event-a", "type-1");

    const { sql, params } = rentalWhere();
    expect(sql).toContain('"bike_rentals"."member_id" = $');
    expect(sql).toContain('"bike_rentals"."org_id" = $');
    expect(sql).toMatch(/"bike_rentals"\."event_id" = \$\d+ or \("bike_rentals"\."event_id" is null and exists \(/);
    expect(params).toEqual(expect.arrayContaining(["member-1", "org-1", "event-a"]));
    expect(params).not.toContain("event-b");
    expect(params).not.toContain(2026);
  });

  it("refuses a second active rental in the same scope with CONFLICT and no insert", async () => {
    h.mockRentalFindFirst.mockResolvedValue({ id: "rental-a" });

    const result = await reserveBike("event-a", "type-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("CONFLICT");
    expect(h.mockInsert).not.toHaveBeenCalled();
  });

  it("returns Forbidden for an archived or unpublished event token and reads or writes nothing", async () => {
    h.mockResolveScope.mockRejectedValue(new ForbiddenError("Event is not available"));

    const result = await reserveBike("event-archived", "type-1");

    expect(result).toEqual({ success: false, error: "Event is not available", code: "FORBIDDEN" });
    expect(h.mockTypeFindFirst).not.toHaveBeenCalled();
    expect(h.mockRentalFindFirst).not.toHaveBeenCalled();
    expect(h.mockInsert).not.toHaveBeenCalled();
    expect(h.mockMemberBikes).not.toHaveBeenCalled();
  });

  it("does not accept an unsigned waiver: the rental waits on the waiver with no waiver recorded", async () => {
    h.mockSignatureFindFirst.mockResolvedValue(undefined);

    const result = await reserveBike("event-a", "type-1");

    expect(result.success).toBe(true);
    // The signature lookup was A's: a signature in another event never counts here.
    const signature = toQuery(h.mockSignatureFindFirst.mock.calls[0]?.[0]?.where, "document_signatures");
    expect(signature.sql).toContain('"document_signatures"."event_id" = $');
    expect(signature.params).toEqual(expect.arrayContaining(["waiver-a", "member-1", "event-a"]));
    expect(insertedRow()).toEqual(
      expect.objectContaining({
        status: "pending_waiver",
        waiverSignedAt: null,
        waiverDocumentId: null,
      }),
    );
  });

  it("returns NotFound for a bike type outside the org and inserts nothing", async () => {
    h.mockTypeFindFirst.mockResolvedValue(undefined);

    const result = await reserveBike("event-a", "type-x");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
    expect(h.mockInsert).not.toHaveBeenCalled();
  });

  it("inserts an annual rental with no event and the annual year, not the clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
    h.mockResolveScope.mockResolvedValue({ kind: "annual", year: 2026 });

    const result = await reserveBike("annual:2026", "type-1");

    expect(result.success).toBe(true);
    expect(h.mockResolveScope).toHaveBeenCalledWith(ACTOR, "annual:2026", "mutate_own", {
      ...h.memberOptions,
      access: "write",
    });
    expect(insertedRow()).toEqual(expect.objectContaining({ eventId: null, year: 2026 }));
    const { sql, params } = rentalWhere();
    expect(sql).toContain('("bike_rentals"."event_id" is null and "bike_rentals"."year" = $');
    expect(params).toContain(2026);
    expect(params).not.toContain(2031);
  });
});
