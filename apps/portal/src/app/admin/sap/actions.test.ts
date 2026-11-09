import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * SAP admin actions (ADR-132, playa-0i3qp.11.2.12). Capacity, lock order and the participant
 * check live in the shared SAP queries (`@playa-os/portal-data/queries/sap`, tested there); these
 * tests pin what the actions add: the operations gate, the rendered scope passed to every shared
 * writer, and the local, scoped day delete.
 */

const h = vi.hoisted(() => ({
  requireOperationsScope: vi.fn(),
  invalidateAdminSap: vi.fn(),
  insertSapDayAllocation: vi.fn(),
  updateSapDayAllocation: vi.fn(),
  updateSapAllocation: vi.fn(),
  createSapAssignment: vi.fn(),
  updateSapAssignment: vi.fn(),
  deleteSapAssignment: vi.fn(),
  /** Rows each successive tx select resolves to, in call order. */
  txRows: [] as unknown[][],
  txWheres: [] as unknown[],
  txExecute: vi.fn(),
  txDeleteReturning: vi.fn(),
  assertEventWritable: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/operations-event-scope", () => ({ requireOperationsScope: h.requireOperationsScope }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminSap: h.invalidateAdminSap } }));
vi.mock("@playa-os/portal-data/queries/sap", () => ({
  insertSapDayAllocation: h.insertSapDayAllocation,
  updateSapDayAllocation: h.updateSapDayAllocation,
  updateSapAllocation: h.updateSapAllocation,
  createSapAssignment: h.createSapAssignment,
  updateSapAssignment: h.updateSapAssignment,
  deleteSapAssignment: h.deleteSapAssignment,
}));

function txSelectChain() {
  const rows = h.txRows.shift() ?? [];
  const chain: Record<string, unknown> = {};
  chain.from = () => chain;
  chain.where = (condition: unknown) => {
    h.txWheres.push(condition);
    return chain;
  };
  chain.for = () => chain;
  chain.limit = () => Promise.resolve(rows);
  // biome-ignore lint/suspicious/noThenProperty: thenable Drizzle chain mock
  chain.then = (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows).then(resolve);
  return chain;
}

vi.mock("@playa-os/portal-data/org/event-writable", () => ({ assertEventWritable: h.assertEventWritable }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        select: () => txSelectChain(),
        execute: h.txExecute,
        delete: () => ({
          where: (condition: unknown) => {
            h.txWheres.push(condition);
            return { returning: h.txDeleteReturning };
          },
        }),
      }),
  },
}));

import {
  addDayAllocation,
  createAssignment,
  deleteAssignment,
  deleteDayAllocation,
  updateAllocation,
  updateAssignment,
  updateDayAllocation,
} from "./actions";

const EVENT_A = "0b7c6a8e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const DAY_ID = "22222222-2222-4222-8222-222222222222";
const ASSIGNMENT_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_ID = "11111111-1111-4111-8111-111111111111";
const ANNUAL = { orgId: "org-1", profileId: "admin-1", scope: { kind: "annual", year: 2026 } };
const EVENT_A_SCOPE = {
  orgId: "org-1",
  profileId: "admin-1",
  scope: { kind: "event", year: 2026, event: { id: EVENT_A, status: "published" } },
};

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const dayForm = () => form({ accessDate: "2026-08-25", slotsAvailable: "20", notes: "Gate opens" });
const assignForm = () =>
  form({
    userId: MEMBER_ID,
    sapNumber: "SAP-001",
    vehicleDescription: "Blue RV",
    licensePlate: "ABC123",
    arrivalDate: "2026-08-25",
    notes: "Early arrival",
  });

beforeEach(() => {
  vi.clearAllMocks();
  h.assertEventWritable.mockReset().mockResolvedValue(undefined);
  h.txRows.length = 0;
  h.txWheres.length = 0;
  h.requireOperationsScope.mockReset().mockResolvedValue(ANNUAL);
  h.insertSapDayAllocation.mockReset().mockResolvedValue({ id: DAY_ID });
  h.txDeleteReturning.mockReset().mockResolvedValue([{ id: DAY_ID }]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("SAP actions gate", () => {
  it("re-authorizes the rendered token and writes nothing when the gate refuses", async () => {
    h.requireOperationsScope.mockRejectedValue(new Error("Operations role required"));

    const result = await createAssignment(EVENT_A, assignForm());

    expect(result.success).toBe(false);
    expect(h.requireOperationsScope).toHaveBeenCalledWith(EVENT_A);
    expect(h.createSapAssignment).not.toHaveBeenCalled();
  });
});

describe("SAP actions pass the rendered scope to the shared writers", () => {
  it("allocates with event A's token as event A: the shared writer stamps its event_id", async () => {
    h.requireOperationsScope.mockResolvedValue(EVENT_A_SCOPE);

    const result = await updateAllocation(EVENT_A, form({ totalAllocated: "100", notes: "cap" }));

    expect(result.success).toBe(true);
    expect(h.updateSapAllocation).toHaveBeenCalledWith("org-1", {
      year: 2026,
      eventId: EVENT_A,
      totalAllocated: 100,
      notes: "cap",
    });
    expect(h.invalidateAdminSap).toHaveBeenCalled();
  });

  it("adds an event day and assignment in event A's scope", async () => {
    h.requireOperationsScope.mockResolvedValue(EVENT_A_SCOPE);

    await addDayAllocation(EVENT_A, dayForm());
    await createAssignment(EVENT_A, assignForm());

    expect(h.insertSapDayAllocation).toHaveBeenCalledWith(
      "org-1",
      expect.objectContaining({ eventId: EVENT_A, year: 2026, accessDate: "2026-08-25", slotsAvailable: 20 }),
    );
    expect(h.createSapAssignment).toHaveBeenCalledWith(
      "org-1",
      expect.objectContaining({ eventId: EVENT_A, year: 2026, userId: MEMBER_ID }),
    );
  });

  it("adds through the insert-only writer and reports its conflict, never an upsert", async () => {
    // The writer refuses an existing day under the day lock (a concurrent add included).
    h.insertSapDayAllocation.mockRejectedValue(new Error("Day allocation for this date already exists"));

    const result = await addDayAllocation("annual:2026", dayForm());

    expect(result).toMatchObject({ success: false });
    expect(h.insertSapDayAllocation).toHaveBeenCalledWith(
      "org-1",
      expect.objectContaining({ year: 2026, accessDate: "2026-08-25" }),
    );
  });

  it("writes the annual scope's year, not the clock's, in next January", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2027-01-15T12:00:00Z"));

    await updateAllocation("annual:2026", form({ totalAllocated: "10" }));

    expect(h.updateSapAllocation).toHaveBeenCalledWith("org-1", expect.objectContaining({ year: 2026 }));
    expect(h.updateSapAllocation.mock.calls[0][1]).not.toHaveProperty("eventId");
  });

  it("scopes day and assignment updates and deletes to the rendered scope", async () => {
    h.requireOperationsScope.mockResolvedValue(EVENT_A_SCOPE);

    await updateDayAllocation(EVENT_A, form({ allocationId: DAY_ID, slotsAvailable: "5" }));
    await updateAssignment(EVENT_A, form({ assignmentId: ASSIGNMENT_ID, sapNumber: "SAP-2" }));
    await deleteAssignment(EVENT_A, form({ assignmentId: ASSIGNMENT_ID }));

    expect(h.updateSapDayAllocation).toHaveBeenCalledWith(
      "org-1",
      DAY_ID,
      expect.objectContaining({ eventId: EVENT_A, slotsAvailable: 5 }),
    );
    // The form posts every field, so an omitted one is cleared rather than kept.
    expect(h.updateSapAssignment).toHaveBeenCalledWith("org-1", ASSIGNMENT_ID, {
      year: 2026,
      eventId: EVENT_A,
      sapNumber: "SAP-2",
      vehicleDescription: null,
      licensePlate: null,
      arrivalDate: null,
      notes: null,
    });
    expect(h.deleteSapAssignment).toHaveBeenCalledWith("org-1", ASSIGNMENT_ID, { year: 2026, eventId: EVENT_A });
  });

  it("validates input before calling a writer", async () => {
    const result = await createAssignment("annual:2026", form({ userId: "not-a-uuid" }));

    expect(result.success).toBe(false);
    expect(h.createSapAssignment).not.toHaveBeenCalled();
  });
});

describe("deleteDayAllocation (local, scoped)", () => {
  const sqlOf = (condition: unknown) => new PgDialect().sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]);

  it("locks event A's day key and refuses while assignments still reference the day", async () => {
    h.requireOperationsScope.mockResolvedValue(EVENT_A_SCOPE);
    h.txRows.push([{ id: DAY_ID, accessDate: "2026-08-25" }], [{ id: DAY_ID }], [{ assigned: 2 }]);

    const result = await deleteDayAllocation(EVENT_A, form({ allocationId: DAY_ID }));

    expect(result).toMatchObject({ success: false, error: expect.stringContaining("2 SAP assignments") });
    const lock = sqlOf(h.txExecute.mock.calls[0][0]);
    expect(lock.params).toContain(`sap_day:org-1:event:${EVENT_A}:2026-08-25`);
    for (const where of h.txWheres) {
      const q = sqlOf(where);
      expect(q.sql).toContain('"event_id" = $');
      expect(q.params).toContain(EVENT_A);
    }
    expect(h.txDeleteReturning).not.toHaveBeenCalled();
  });

  it("deletes an annual day under the scope year's key", async () => {
    h.txRows.push([{ id: DAY_ID, accessDate: "2026-08-25" }], [{ id: DAY_ID }], [{ assigned: 0 }]);

    const result = await deleteDayAllocation("annual:2026", form({ allocationId: DAY_ID }));

    expect(result.success).toBe(true);
    expect(sqlOf(h.txExecute.mock.calls[0][0]).params).toContain("sap_day:org-1:2026:2026-08-25");
    const deleteWhere = sqlOf(h.txWheres.at(-1));
    expect(deleteWhere.sql).toContain('"event_id" is null');
    expect(deleteWhere.params).toContain(2026);
    expect(h.invalidateAdminSap).toHaveBeenCalled();
  });

  it("checks event A inside the transaction, after the day key and before the delete (ADR-132)", async () => {
    h.requireOperationsScope.mockResolvedValue(EVENT_A_SCOPE);
    h.txRows.push([{ id: DAY_ID, accessDate: "2026-08-25" }], [{ id: DAY_ID }], [{ assigned: 0 }]);

    const result = await deleteDayAllocation(EVENT_A, form({ allocationId: DAY_ID }));

    expect(result.success).toBe(true);
    expect(h.assertEventWritable).toHaveBeenCalledWith(expect.anything(), "org-1", EVENT_A);
    expect(h.txExecute.mock.invocationCallOrder[0]).toBeLessThan(h.assertEventWritable.mock.invocationCallOrder[0]);
    expect(h.assertEventWritable.mock.invocationCallOrder[0]).toBeLessThan(
      h.txDeleteReturning.mock.invocationCallOrder[0],
    );
  });

  it("refuses an archived event's day without deleting", async () => {
    h.requireOperationsScope.mockResolvedValue(EVENT_A_SCOPE);
    h.txRows.push([{ id: DAY_ID, accessDate: "2026-08-25" }]);
    h.assertEventWritable.mockRejectedValueOnce(new Error("read only"));

    const result = await deleteDayAllocation(EVENT_A, form({ allocationId: DAY_ID }));

    expect(result.success).toBe(false);
    expect(h.txDeleteReturning).not.toHaveBeenCalled();
  });

  it("checks an annual day's null event, which passes", async () => {
    h.txRows.push([{ id: DAY_ID, accessDate: "2026-08-25" }], [{ id: DAY_ID }], [{ assigned: 0 }]);

    await deleteDayAllocation("annual:2026", form({ allocationId: DAY_ID }));

    expect(h.assertEventWritable).toHaveBeenCalledWith(expect.anything(), "org-1", null);
  });

  it("reports another scope's day as not found, without locking", async () => {
    h.requireOperationsScope.mockResolvedValue(EVENT_A_SCOPE);
    h.txRows.push([]);

    const result = await deleteDayAllocation(EVENT_A, form({ allocationId: DAY_ID }));

    expect(result.success).toBe(false);
    expect(h.txExecute).not.toHaveBeenCalled();
  });
});
