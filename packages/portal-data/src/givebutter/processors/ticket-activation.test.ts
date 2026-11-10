import { afterEach, describe, expect, it, vi } from "vitest";

const schemaMock = vi.hoisted(() => ({
  duesPayments: { userId: "duesPayments.userId" },
  profiles: { id: "profiles.id", orgId: "profiles.orgId", status: "profiles.status" },
  eventMemberDuesStatus: {
    orgId: "emds.orgId",
    eventId: "emds.eventId",
    userId: "emds.userId",
    hasPaidBaseDues: "emds.paid",
  },
  transactionReconciliationSkipped: {
    orgId: "trs.orgId",
    markerKey: "trs.markerKey",
    lastSeenAt: "trs.lastSeenAt",
    resolvedAt: "trs.resolvedAt",
  },
}));
const logger = vi.hoisted(() => ({ logError: vi.fn(), logWarning: vi.fn() }));
const gate = vi.hoisted(() => ({ applyProfileLifecycle: vi.fn() }));

vi.mock("@playa-os/db/schema", () => schemaMock);
vi.mock("@playa-os/portal-infra/errors/logger", () => logger);
// The gate's own rules (lock, active-year ledgers, confirmed participation, paid) are in dues-scope.test.ts.
vi.mock("../../payments/dues-scope", () => gate);

import {
  activateAttendeeIfDuesCovered,
  activateTicketAttendees,
  EVENT_TICKET_NO_PARTICIPATION_REASON,
} from "./ticket-activation";

function txWithDuesStatus(rows: { userId: string }[]) {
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
  afterEach(() => vi.resetAllMocks());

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

  it("does not flag a participant and leaves the promotion to the lifecycle gate", async () => {
    const { tx, markers } = txWithDuesStatus([{ userId: "attendee-1" }]);
    gate.applyProfileLifecycle.mockResolvedValue(false);

    await expect(activateAttendeeIfDuesCovered(tx, scope, attendee, "payment-1")).resolves.toBe(false);

    expect(markers).toEqual([]);
    expect(logger.logError).not.toHaveBeenCalled();
    expect(gate.applyProfileLifecycle).toHaveBeenCalledWith(
      tx,
      "org-1",
      { year: 2026, eventId: "event-1" },
      { action: "givebutterTicketActivation", memberId: "attendee-1", to: "active" },
    );
  });

  it("returns true when the gate promotes the attendee", async () => {
    const { tx } = txWithDuesStatus([{ userId: "attendee-1" }]);
    gate.applyProfileLifecycle.mockResolvedValue(true);

    await expect(activateAttendeeIfDuesCovered(tx, scope, attendee, "payment-1")).resolves.toBe(true);
  });

  // playa-0i3qp.11.28 behaviour change: an annual payment for a year that is not the active camp
  // year reaches the gate with that year's scope, and the gate skips it as `not_current_ledger`.
  it("hands an annual payment to the gate with its own year, not the active one", async () => {
    const { tx, markers } = txWithDuesStatus([]);
    gate.applyProfileLifecycle.mockResolvedValue(false);

    await expect(
      activateAttendeeIfDuesCovered(tx, { ...scope, eventId: null, year: 2024 }, attendee, "payment-1"),
    ).resolves.toBe(false);

    expect(markers).toEqual([]);
    expect(gate.applyProfileLifecycle).toHaveBeenCalledWith(
      tx,
      "org-1",
      { year: 2024 },
      { action: "givebutterTicketActivation", memberId: "attendee-1", to: "active" },
    );
  });

  it("never asks the gate for an attendee without participation", async () => {
    const { tx } = txWithDuesStatus([]);

    await activateAttendeeIfDuesCovered(tx, scope, attendee, "payment-1");

    expect(gate.applyProfileLifecycle).not.toHaveBeenCalled();
  });
});

/**
 * Select results in call order: ticket lines in scope, then per attendee its profile and dues-status
 * rows, then every event-ticket line on the payment and each other-event line's dues-status rows.
 */
function txWithSelects(results: unknown[][]) {
  const queue = [...results];
  const { tx: base, markers, updates } = txWithDuesStatus([]);
  const tx = {
    ...(base as object),
    select: () => ({ from: () => ({ where: () => Promise.resolve(queue.shift() ?? []) }) }),
  };
  return { tx: tx as never, markers, updates };
}

describe("activateTicketAttendees marker (playa-0i3qp.11.69)", () => {
  afterEach(() => vi.resetAllMocks());

  it("closes the payment's ticket-activation marker when every attendee participates", async () => {
    gate.applyProfileLifecycle.mockResolvedValue(true);
    const { tx, markers, updates } = txWithSelects([
      [{ userId: "attendee-1" }, { userId: "attendee-2" }],
      [{ id: "attendee-1", status: "approved" }],
      [{ userId: "attendee-1" }],
      [{ id: "attendee-2", status: "active" }],
      [{ userId: "attendee-2" }],
    ]);

    await activateTicketAttendees(tx, scope, "payment-1");

    expect(markers).toEqual([]);
    expect(updates).toEqual([expect.objectContaining({ resolution: "auto_resolved" })]);
  });

  it("keeps the marker open while any attendee still lacks a participation", async () => {
    gate.applyProfileLifecycle.mockResolvedValue(true);
    const { tx, markers, updates } = txWithSelects([
      [{ userId: "attendee-1" }, { userId: "attendee-2" }],
      [{ id: "attendee-1", status: "approved" }],
      [{ userId: "attendee-1" }],
      [{ id: "attendee-2", status: "approved" }],
      [],
    ]);

    await activateTicketAttendees(tx, scope, "payment-1");

    expect(markers).toHaveLength(1);
    expect(updates.some((u) => u.resolution === "auto_resolved")).toBe(false);
  });

  it("keeps the marker open while another event's ticket attendee lacks a participation", async () => {
    gate.applyProfileLifecycle.mockResolvedValue(true);
    const { tx, markers, updates } = txWithSelects([
      [{ userId: "attendee-1" }],
      [{ id: "attendee-1", status: "approved" }],
      [{ userId: "attendee-1" }],
      // Every event-ticket line on the payment, then the other event's dues status: none.
      [
        { eventId: "event-1", userId: "attendee-1" },
        { eventId: "event-2", userId: "attendee-3" },
      ],
      [],
    ]);

    await activateTicketAttendees(tx, scope, "payment-1");

    // Activation stays in scope: the other event's attendee is neither activated nor flagged here.
    expect(gate.applyProfileLifecycle).toHaveBeenCalledTimes(1);
    expect(markers).toEqual([]);
    expect(updates).toEqual([]);
  });

  it("closes from an annual pass only once every event-ticket line has a participation", async () => {
    const { tx, updates } = txWithSelects([
      [],
      [{ eventId: "event-2", userId: "attendee-3" }],
      [{ userId: "attendee-3" }],
    ]);

    await activateTicketAttendees(tx, { ...scope, eventId: null }, "payment-1");

    expect(updates).toEqual([expect.objectContaining({ resolution: "auto_resolved" })]);
  });

  it("never closes the marker from a single ticket delivery", async () => {
    const { tx, updates } = txWithDuesStatus([{ userId: "attendee-1" }]);
    gate.applyProfileLifecycle.mockResolvedValue(true);

    await activateAttendeeIfDuesCovered(tx, scope, attendee, "payment-1");

    expect(updates).toEqual([]);
  });
});
