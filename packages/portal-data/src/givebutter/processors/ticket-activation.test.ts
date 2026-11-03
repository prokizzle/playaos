import { afterEach, describe, expect, it, vi } from "vitest";

const schemaMock = vi.hoisted(() => ({
  duesPayments: { userId: "duesPayments.userId" },
  profiles: { id: "profiles.id", orgId: "profiles.orgId", status: "profiles.status" },
  memberDuesStatus: { userId: "mds.userId", orgId: "mds.orgId", year: "mds.year", hasPaidBaseDues: "mds.paid" },
  eventMemberDuesStatus: {
    orgId: "emds.orgId",
    eventId: "emds.eventId",
    userId: "emds.userId",
    hasPaidBaseDues: "emds.paid",
  },
  transactionReconciliationSkipped: { orgId: "trs.orgId", markerKey: "trs.markerKey", lastSeenAt: "trs.lastSeenAt" },
}));
const logger = vi.hoisted(() => ({ logError: vi.fn(), logWarning: vi.fn() }));

vi.mock("@playa-os/db/schema", () => schemaMock);
vi.mock("@playa-os/portal-infra/errors/logger", () => logger);

import { activateAttendeeIfDuesCovered, EVENT_TICKET_NO_PARTICIPATION_REASON } from "./ticket-activation";

function txWithDuesStatus(rows: { hasPaidBaseDues: boolean }[]) {
  const markers: { values: Record<string, unknown>; conflict: Record<string, unknown> }[] = [];
  const updates: Record<string, unknown>[] = [];
  const tx = {
    select: () => ({ from: () => ({ where: () => Promise.resolve(rows) }) }),
    insert: () => ({
      values: (values: Record<string, unknown>) => ({
        onConflictDoUpdate: (conflict: Record<string, unknown>) => {
          markers.push({ values, conflict });
          return Promise.resolve();
        },
      }),
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => ({
        where: () => {
          updates.push(values);
          return Promise.resolve();
        },
      }),
    }),
  };
  return { tx: tx as never, markers, updates };
}

const scope = { orgId: "org-1", eventId: "event-1", year: 2026 };
const attendee = { id: "attendee-1", status: "approved" };

describe("activateAttendeeIfDuesCovered (ADR-129)", () => {
  afterEach(() => vi.clearAllMocks());

  it("flags a paid event ticket whose attendee has no participation instead of skipping silently", async () => {
    const { tx, markers, updates } = txWithDuesStatus([]);

    await expect(activateAttendeeIfDuesCovered(tx, scope, attendee, "payment-1")).resolves.toBe(false);

    expect(updates).toEqual([]);
    expect(markers).toHaveLength(1);
    expect(markers[0]?.values).toEqual({
      orgId: "org-1",
      markerKey: "ticket-activation:payment-1",
      reason: EVENT_TICKET_NO_PARTICIPATION_REASON,
    });
    expect(markers[0]?.conflict).toMatchObject({
      target: [
        schemaMock.transactionReconciliationSkipped.orgId,
        schemaMock.transactionReconciliationSkipped.markerKey,
      ],
    });
    const extra = { orgId: "org-1", eventId: "event-1", profileId: "attendee-1", paymentId: "payment-1" };
    expect(logger.logWarning).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ extra: expect.objectContaining(extra) }),
    );
    expect(logger.logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ extra: expect.objectContaining(extra) }),
    );
  });

  it.each(["invite_sent", "active"])(
    "flags a %s attendee without participation too, without activating",
    async (status) => {
      const { tx, markers, updates } = txWithDuesStatus([]);

      await expect(activateAttendeeIfDuesCovered(tx, scope, { id: "attendee-1", status }, "payment-1")).resolves.toBe(
        false,
      );

      expect(markers).toHaveLength(1);
      expect(updates).toEqual([]);
      expect(logger.logWarning).toHaveBeenCalledTimes(1);
    },
  );

  it("skips the annual lookup and flags nothing for a non-approved attendee", async () => {
    const { tx, markers, updates } = txWithDuesStatus([]);

    await expect(
      activateAttendeeIfDuesCovered(
        tx,
        { ...scope, eventId: null },
        { id: "attendee-1", status: "invite_sent" },
        "p-1",
      ),
    ).resolves.toBe(false);

    expect(markers).toEqual([]);
    expect(updates).toEqual([]);
  });

  it("does not flag a participant whose event dues are not yet paid", async () => {
    const { tx, markers, updates } = txWithDuesStatus([{ hasPaidBaseDues: false }]);

    await expect(activateAttendeeIfDuesCovered(tx, scope, attendee, "payment-1")).resolves.toBe(false);

    expect(markers).toEqual([]);
    expect(updates).toEqual([]);
    expect(logger.logError).not.toHaveBeenCalled();
  });
});
