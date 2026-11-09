import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

const h = vi.hoisted(() => ({ assertEventWritable: vi.fn(), checkPlanLimit: vi.fn() }));
vi.mock("../org/event-writable", () => ({
  assertEventWritable: (...a: unknown[]) => h.assertEventWritable(...a),
}));
vi.mock("@playa-os/portal-data/gates/plan-limits", () => {
  class PlanLimitError extends Error {}
  return { checkPlanLimit: (...a: unknown[]) => h.checkPlanLimit(...a), PlanLimitError };
});

import { transitionApplicationForOrg } from "./transition";

const ORG_ID = "0b7c5d1e-3f4a-4b6c-8d9e-0f1a2b3c4d5e";
const APPLICATION_ID = "1c8d6e2f-4a5b-4c7d-9e0f-1a2b3c4d5e6f";
const EVENT_ID = "2d9e7f3a-5b6c-4d8e-8f1a-2b3c4d5e6f7a";
const ACTOR_ID = "3e0f8a4b-6c7d-4e9f-9a2b-3c4d5e6f7a8b";

/** One application row (bound to EVENT_ID) and a recorder for every write the transition makes. */
function makeTx(application: Record<string, unknown>) {
  const writes: string[] = [];
  let selectCall = 0;
  const tx = {
    /** Every lock and write in call order; the event check records "event" (see beforeEach). */
    writes,
    select: () => ({
      from: () => ({
        where: () => {
          selectCall += 1;
          if (selectCall === 1) return Promise.resolve([application]);
          if (selectCall === 2) return Promise.resolve([{ status: application.status }]);
          return Promise.resolve([{ name: "Applicant", email: "applicant@example.test" }]);
        },
      }),
    }),
    update: () => {
      writes.push("update");
      return {
        set: () => ({
          where: () => {
            const result = Promise.resolve() as Promise<void> & { returning: () => Promise<Array<{ id: string }>> };
            result.returning = () => Promise.resolve([{ id: APPLICATION_ID }]);
            return result;
          },
        }),
      };
    },
    insert: () => {
      writes.push("insert");
      return {
        values: () => ({ onConflictDoUpdate: () => Promise.resolve(), onConflictDoNothing: () => Promise.resolve() }),
      };
    },
    execute: () => {
      writes.push("execute");
      return Promise.resolve([]);
    },
  };
  return { tx, writes, db: { transaction: async (cb: (t: unknown) => unknown) => cb(tx) } };
}

const interviewed = {
  userId: "applicant-1",
  status: "interviewed",
  agreesToPrinciples: true,
  assignedInterviewerId: null,
  commitmentValues: {},
  year: 2026,
  eventId: EVENT_ID,
};

const base = { orgId: ORG_ID, applicationId: APPLICATION_ID, actorProfileId: ACTOR_ID } as const;

beforeEach(() => {
  h.assertEventWritable.mockReset().mockImplementation(async (tx: { writes: string[] }) => {
    tx.writes.push("event");
  });
  h.checkPlanLimit.mockReset().mockResolvedValue(undefined);
});

describe("transitionApplicationForOrg on an archived event (ADR-128/132)", () => {
  it("returns event_read_only before the member-year and audit writes", async () => {
    // Arrange
    h.assertEventWritable.mockImplementation(async (tx: { writes: string[] }) => {
      tx.writes.push("event");
      throw new EventReadOnlyError(EVENT_ID);
    });
    const { tx, writes, db } = makeTx(interviewed);

    // Act
    const result = await transitionApplicationForOrg({ db: db as never, ...base, to: "approved" });

    // Assert: the two status updates before the check roll back with the transaction.
    expect(result).toEqual({ ok: false, code: "event_read_only", error: EventReadOnlyError.MESSAGE });
    expect(h.assertEventWritable).toHaveBeenCalledWith(tx, ORG_ID, EVENT_ID);
    expect(writes).toEqual(["execute", "update", "update", "event"]);
  });

  it.each([
    ["an approval", "approved", "interviewed"],
    ["a waitlisting", "waitlisted", "interviewed"],
  ] as const)("locks org, then profile, then event, then participation on %s", async (_label, to, from) => {
    // Arrange
    const { writes, db } = makeTx({ ...interviewed, status: from });

    // Act
    const result = await transitionApplicationForOrg({ db: db as never, ...base, to });

    // Assert: org lock (FOR UPDATE or KEY SHARE), application, profile, event, then inserts.
    expect(result.ok).toBe(true);
    expect(writes.slice(0, 4)).toEqual(["execute", "update", "update", "event"]);
    expect(writes.slice(4).every((write) => write === "insert")).toBe(true);
  });

  it("still approves an application on a published event", async () => {
    // Arrange
    const { writes, db } = makeTx(interviewed);

    // Act
    const result = await transitionApplicationForOrg({ db: db as never, ...base, to: "approved" });

    // Assert
    expect(result).toMatchObject({ ok: true, value: { applicationId: APPLICATION_ID, status: "approved" } });
    expect(writes).toContain("update");
  });

  it("passes a null event for an annual application, which is always writable", async () => {
    // Arrange
    const { tx, db } = makeTx({ ...interviewed, eventId: null });

    // Act
    const result = await transitionApplicationForOrg({ db: db as never, ...base, to: "approved" });

    // Assert
    expect(result.ok).toBe(true);
    expect(h.assertEventWritable).toHaveBeenCalledWith(tx, ORG_ID, null);
  });
});
