import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const testDb = vi.hoisted(() => {
  const state: {
    event: Record<string, unknown> | undefined;
    participation: { profileId: string; status?: string } | undefined;
  } = {
    event: undefined,
    participation: undefined,
  };
  const mockGetEventById = vi.fn();
  const mockWhere = vi.fn();
  const mockLimit = vi.fn();
  const whereParams: unknown[] = [];
  const query: Record<string, unknown> = {};
  Object.assign(query, {
    from: () => query,
    where: (...args: unknown[]) => {
      mockWhere(...args);
      return query;
    },
    limit: (...args: unknown[]) => {
      mockLimit(...args);
      const row = state.participation;
      const admitted = row && whereParams.includes(row.status ?? "confirmed");
      return Promise.resolve(admitted ? [row] : []);
    },
  });
  return { state, mockGetEventById, mockWhere, mockLimit, whereParams, query };
});

vi.mock("@playa-os/db", () => ({ getEventById: testDb.mockGetEventById }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: () => testDb.query } }));

import { PgDialect as Dialect } from "drizzle-orm/pg-core";

import { resolveEventContextAccess, resolveEventContextSelection } from "./event-context";

testDb.mockWhere.mockImplementation((condition: SQL) => {
  testDb.whereParams.splice(0, testDb.whereParams.length, ...new Dialect().sqlToQuery(condition).params);
});

const member = { orgId: "00000000-0000-4000-8000-000000000001", profileId: "profile-1", role: "member" };
const eventId = "00000000-0000-4000-8000-000000000002";

describe("resolveEventContextSelection", () => {
  beforeEach(() => {
    testDb.state.event = { id: eventId, orgId: member.orgId, status: "published" };
    testDb.state.participation = undefined;
    testDb.mockGetEventById.mockReset().mockImplementation(async (orgId: string, id: string) => {
      const event = testDb.state.event;
      return event?.orgId === orgId && event.id === id ? event : undefined;
    });
    testDb.mockWhere.mockClear();
    testDb.mockLimit.mockClear();
    testDb.whereParams.length = 0;
  });

  it.each(["pending", "confirmed", "waitlisted", "legacy_unknown"])(
    "resolves an event for a %s participation",
    async (status) => {
      testDb.state.participation = { profileId: member.profileId, status };

      await expect(
        resolveEventContextSelection(member, { eventId, source: "url" }, "read_member_event"),
      ).resolves.toEqual(testDb.state.event);
    },
  );

  it.each(["declined", "cancelled"])("treats a %s participation as not found", async (status) => {
    testDb.state.participation = { profileId: member.profileId, status };

    await expect(
      resolveEventContextSelection(member, { eventId, source: "url" }, "read_member_event"),
    ).resolves.toBeUndefined();
    await expect(
      resolveEventContextSelection(member, { eventId, source: "preference" }, "read_member_event"),
    ).resolves.toBeUndefined();
  });

  it("resolves a published event only through the current org and participant scope", async () => {
    const result = await resolveEventContextSelection(member, { eventId, source: "url" }, "read_description");

    expect(result).toEqual(testDb.state.event);
    expect(testDb.mockGetEventById).toHaveBeenCalledWith(member.orgId, eventId);
    expect(testDb.mockWhere).toHaveBeenCalledOnce();
    const query = new PgDialect().sqlToQuery(testDb.mockWhere.mock.calls[0]?.[0] as SQL);
    expect(query.sql).toContain('"event_participations"."org_id"');
    expect(query.sql).toContain('"event_participations"."event_id"');
    expect(query.sql).toContain('"event_participations"."profile_id"');
    expect(query.sql).toContain('"event_participations"."status" in');
    expect(query.params).toEqual([member.orgId, eventId, member.profileId, ...MEMBER_VISIBLE_PARTICIPATION_STATUSES]);
    expect(testDb.mockLimit).toHaveBeenCalledWith(1);
  });

  it("requires participation even when the actor has an org admin role for member navigation", async () => {
    await expect(
      resolveEventContextSelection({ ...member, role: "admin" }, { eventId, source: "url" }, "read_member_event"),
    ).resolves.toBeUndefined();

    testDb.state.participation = { profileId: member.profileId };
    await expect(
      resolveEventContextSelection({ ...member, role: "admin" }, { eventId, source: "url" }, "read_member_event"),
    ).resolves.toEqual(testDb.state.event);
  });

  it("does not resolve a same-year or cross-org event unless its exact org-owned ID matches", async () => {
    testDb.state.event = { id: eventId, orgId: "00000000-0000-4000-8000-000000000003", status: "published" };

    await expect(
      resolveEventContextSelection(member, { eventId, source: "url" }, "read_description"),
    ).resolves.toBeUndefined();
    expect(testDb.mockGetEventById).toHaveBeenCalledWith(member.orgId, eventId);
  });

  it("allows admins to select draft and archived events but hides drafts from members", async () => {
    testDb.state.event = { id: eventId, orgId: member.orgId, status: "draft" };

    await expect(
      resolveEventContextSelection(member, { eventId, source: "url" }, "read_description"),
    ).resolves.toBeUndefined();
    await expect(
      resolveEventContextSelection({ ...member, role: "admin" }, { eventId, source: "url" }, "manage"),
    ).resolves.toEqual(testDb.state.event);

    testDb.state.event = { id: eventId, orgId: member.orgId, status: "archived" };
    testDb.state.participation = { profileId: member.profileId };
    await expect(resolveEventContextSelection(member, { eventId, source: "url" }, "read_description")).resolves.toEqual(
      testDb.state.event,
    );
  });

  it("rejects malformed event IDs before querying and does not guess from the source", async () => {
    await expect(
      resolveEventContextSelection(member, { eventId: "2026", source: "preference" }, "read_description"),
    ).resolves.toBeUndefined();
    expect(testDb.mockGetEventById).not.toHaveBeenCalled();
  });
});

describe("resolveEventContextAccess", () => {
  beforeEach(() => {
    testDb.state.participation = { profileId: member.profileId, status: "confirmed" };
    testDb.mockGetEventById.mockReset().mockImplementation(async (orgId: string, id: string) => {
      const event = testDb.state.event;
      return event?.orgId === orgId && event.id === id ? event : undefined;
    });
  });

  it("reports a malformed, unknown or foreign event as missing", async () => {
    testDb.state.event = { id: eventId, orgId: "00000000-0000-4000-8000-000000000009", status: "published" };

    await expect(
      resolveEventContextAccess(member, { eventId: "not-a-uuid", source: "url" }, "mutate_own"),
    ).resolves.toEqual({ status: "missing" });
    await expect(resolveEventContextAccess(member, { eventId, source: "url" }, "mutate_own")).resolves.toEqual({
      status: "missing",
    });
  });

  it.each(["draft", "archived"] as const)("reports a refused %s event with its status", async (status) => {
    testDb.state.event = { id: eventId, orgId: member.orgId, status };

    await expect(resolveEventContextAccess(member, { eventId, source: "url" }, "mutate_own")).resolves.toEqual({
      status: "denied",
      eventStatus: status,
    });
  });

  it("returns the event when the operation is allowed, archived reads included", async () => {
    testDb.state.event = { id: eventId, orgId: member.orgId, status: "archived" };

    await expect(resolveEventContextAccess(member, { eventId, source: "url" }, "read_own")).resolves.toEqual({
      status: "allowed",
      event: testDb.state.event,
    });
  });
});
