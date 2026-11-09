import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * `reserveBike` on the rendered scope (ADR-132, playa-0i3qp.11.2.22). The token is re-authorized
 * with `mutate_own` and the member options (never the cookie), the waiver lookup is bound to that
 * scope, and the write goes to `reserveEventBike` with the scope (playa-0i3qp.11.2.49). The writer's
 * locks, duplicate check, participation rule and insert are pinned in
 * packages/portal-data/src/bikes/writers.test.ts. A member's archived or unpublished event token
 * surfaces as Forbidden and writes nothing.
 */

type SqlArg = Parameters<PgDialect["sqlToQuery"]>[0];

const h = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockResolveScope: vi.fn(),
  mockDocFindFirst: vi.fn(),
  mockSignatureFindFirst: vi.fn(),
  mockReserveEventBike: vi.fn(),
  mockMemberBikes: vi.fn(),
  mockTrack: vi.fn(),
  memberOptions: { allowEvent: () => true },
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      documents: { findFirst: h.mockDocFindFirst },
      documentSignatures: { findFirst: h.mockSignatureFindFirst },
    },
  },
}));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
  requireOrgContext: h.mockRequireOrgContext,
}));
vi.mock("@playa-os/portal-data/bikes/writers", () => ({ reserveEventBike: h.mockReserveEventBike }));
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

import {
  ConflictError,
  EventReadOnlyError,
  ForbiddenError,
  ValidationError,
} from "@playa-os/portal-infra/errors/errors";

import { reserveBike } from "./actions";

const ACTOR = { orgId: "org-1", profileId: "member-1", role: "member" };
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2026);
const TYPE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function toQuery(condition: unknown, what: string) {
  if (!condition) throw new Error(`${what} was never filtered`);
  return new PgDialect().sqlToQuery(condition as SqlArg);
}

beforeEach(() => {
  for (const mock of [
    h.mockRequireOrgContext,
    h.mockRequireAdminContext,
    h.mockResolveScope,
    h.mockDocFindFirst,
    h.mockSignatureFindFirst,
    h.mockReserveEventBike,
    h.mockMemberBikes,
    h.mockTrack,
  ]) {
    mock.mockReset();
  }
  h.mockRequireOrgContext.mockResolvedValue(ACTOR);
  h.mockResolveScope.mockResolvedValue(EVENT_A);
  h.mockDocFindFirst.mockResolvedValue({ id: "waiver-a" });
  h.mockSignatureFindFirst.mockResolvedValue({ id: "sig-1" });
  h.mockReserveEventBike.mockResolvedValue(undefined);
  h.mockTrack.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("reserveBike", () => {
  it("re-authorizes exactly the rendered token with mutate_own and the member options", async () => {
    const result = await reserveBike("event-a", TYPE);

    expect(result.success).toBe(true);
    expect(h.mockResolveScope).toHaveBeenCalledTimes(1);
    expect(h.mockResolveScope).toHaveBeenCalledWith(ACTOR, "event-a", "mutate_own", {
      ...h.memberOptions,
      access: "write",
    });
  });

  it("reserves through the writer with event A's scope and A's signed waiver, then invalidates", async () => {
    const result = await reserveBike("event-a", TYPE);

    expect(result.success).toBe(true);
    expect(h.mockReserveEventBike).toHaveBeenCalledWith("org-1", EVENT_A, "member-1", TYPE, {
      documentId: "waiver-a",
      signed: true,
    });
    expect(h.mockMemberBikes).toHaveBeenCalledOnce();
    expect(h.mockTrack).toHaveBeenCalledWith("member-1", "BIKE_RESERVED", { bikeTypeId: TYPE });
  });

  it("reads the waiver signature in A only and passes an unsigned waiver on", async () => {
    h.mockSignatureFindFirst.mockResolvedValue(undefined);

    const result = await reserveBike("event-a", TYPE);

    expect(result.success).toBe(true);
    // The signature lookup was A's: a signature in another event never counts here.
    const signature = toQuery(h.mockSignatureFindFirst.mock.calls[0]?.[0]?.where, "document_signatures");
    expect(signature.sql).toContain('"document_signatures"."event_id" = $');
    expect(signature.params).toEqual(expect.arrayContaining(["waiver-a", "member-1", "event-a"]));
    expect(h.mockReserveEventBike.mock.calls[0]?.[4]).toEqual({ documentId: "waiver-a", signed: false });
  });

  it.each([
    [new ConflictError("You already have an active bike reservation"), "CONFLICT"],
    [new ValidationError("You are not taking part in this event"), "VALIDATION"],
    [new EventReadOnlyError("event-a"), "EVENT_READ_ONLY"],
  ])("returns the writer's refusal (%s) without invalidating", async (err, code) => {
    h.mockReserveEventBike.mockRejectedValueOnce(err);

    const result = await reserveBike("event-a", TYPE);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe(code);
      expect(result.error).toBe(err.message);
    }
    expect(h.mockMemberBikes).not.toHaveBeenCalled();
  });

  it("rejects a malformed bike type id before the waiver read or the writer", async () => {
    const result = await reserveBike("event-a", "type-1");

    expect(result.success).toBe(false);
    expect(h.mockDocFindFirst).not.toHaveBeenCalled();
    expect(h.mockReserveEventBike).not.toHaveBeenCalled();
  });

  it("returns Forbidden for an archived or unpublished event token and reads or writes nothing", async () => {
    h.mockResolveScope.mockRejectedValue(new ForbiddenError("Event is not available"));

    const result = await reserveBike("event-archived", TYPE);

    expect(result).toEqual({ success: false, error: "Event is not available", code: "FORBIDDEN" });
    expect(h.mockDocFindFirst).not.toHaveBeenCalled();
    expect(h.mockReserveEventBike).not.toHaveBeenCalled();
    expect(h.mockMemberBikes).not.toHaveBeenCalled();
  });

  it("reserves on the annual scope with the annual year, not the clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
    const annual = { kind: "annual", year: 2026 };
    h.mockResolveScope.mockResolvedValue(annual);

    const result = await reserveBike("annual:2026", TYPE);

    expect(result.success).toBe(true);
    expect(h.mockReserveEventBike.mock.calls[0]?.[1]).toEqual(annual);
    const doc = toQuery(h.mockDocFindFirst.mock.calls[0]?.[0]?.where, "documents");
    expect(doc.params).toContain(2026);
    expect(doc.params).not.toContain(2031);
  });
});
