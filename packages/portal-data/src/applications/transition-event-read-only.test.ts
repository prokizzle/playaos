import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

// The profile and application locks (profile-write-lock.ts) run against real rows; here they echo
// the fixture the test bound to `tx.lockFixture`, or the applicant id the transition passed first.
const lockMock = vi.hoisted(() => ({
  lockApplicationProfiles: vi.fn(
    async (
      tx: { writes?: string[]; lockFixture?: { userId?: string; eventId?: string | null } },
      _orgId: string,
      _applicationId: string,
      ids: readonly (string | null | undefined)[],
    ) => {
      tx.writes?.push("lock");
      const present = ids.filter((id): id is string => typeof id === "string");
      return {
        userId: tx.lockFixture?.userId ?? present[0],
        eventId: tx.lockFixture?.eventId ?? null,
        profiles: new Set(present),
      };
    },
  ),
}));
vi.mock("./profile-write-lock", () => lockMock);
// The participation write has its own tests (approval-participation.test.ts and its integration test).
vi.mock("../participation/event-seats", () => ({
  seatEventOf: async () => null,
  assertEventSeats: async () => undefined,
}));
vi.mock("./approval-participation", () => ({
  writeApprovalParticipation: vi.fn(async () => ({ annualYear: null, event: { status: "skipped" } })),
}));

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
    lockFixture: application as { userId?: string; eventId?: string | null },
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

    // Assert: the refusal comes after the profile and application locks, before any write.
    expect(result).toEqual({ ok: false, code: "event_read_only", error: EventReadOnlyError.MESSAGE });
    expect(h.assertEventWritable).toHaveBeenCalledWith(tx, ORG_ID, EVENT_ID, { lock: "update" });
    expect(writes).toEqual(["execute", "lock", "event"]);
  });

  it.each([
    ["an approval", "approved", "interviewed"],
    ["a waitlisting", "waitlisted", "interviewed"],
  ] as const)("locks org, then profiles and application, then event, then writes on %s", async (_label, to, from) => {
    // Arrange
    const { writes, db } = makeTx({ ...interviewed, status: from });

    // Act
    const result = await transitionApplicationForOrg({ db: db as never, ...base, to });

    // Assert: org lock (FOR UPDATE or KEY SHARE), profiles then application, event, the two status
    // updates, then inserts.
    expect(result.ok).toBe(true);
    expect(writes.slice(0, 5)).toEqual(["execute", "lock", "event", "update", "update"]);
    expect(writes.slice(5).every((write) => write === "insert")).toBe(true);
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
    expect(h.assertEventWritable).toHaveBeenCalledWith(tx, ORG_ID, null, { lock: "update" });
  });
});

describe("transitionApplicationForOrg lock set and re-check (playa-0i3qp.11.2.33)", () => {
  it("locks the applicant, the actor and the interviewer it sets, before the event check", async () => {
    // Arrange
    const { tx, db } = makeTx({ ...interviewed, assignedInterviewerId: "interviewer-1" });

    // Act
    const result = await transitionApplicationForOrg({ db: db as never, ...base, to: "approved" });

    // Assert
    expect(result.ok).toBe(true);
    const [, orgId, applicationId, ids] = lockMock.lockApplicationProfiles.mock.calls.at(-1) ?? [];
    expect([orgId, applicationId]).toEqual([ORG_ID, APPLICATION_ID]);
    expect(ids).toEqual(expect.arrayContaining(["applicant-1", ACTOR_ID]));
    expect(tx.writes.indexOf("lock")).toBeLessThan(tx.writes.indexOf("event"));
  });

  it.each([
    ["the applicant", { userId: "someone-else" }],
    ["the event", { eventId: "4f1a9b5c-7d8e-4f0a-8b3c-4d5e6f7a8b9c" }],
  ])("returns conflict, with no write, when %s changed before the lock", async (_label, changed) => {
    // Arrange
    const { tx, writes, db } = makeTx(interviewed);
    tx.lockFixture = { ...interviewed, ...changed };

    // Act
    const result = await transitionApplicationForOrg({ db: db as never, ...base, to: "approved" });

    // Assert: no retry inside the transaction; the caller decides.
    expect(result).toMatchObject({ ok: false, code: "conflict" });
    expect(writes).not.toContain("update");
    expect(writes).not.toContain("insert");
    expect(h.assertEventWritable).not.toHaveBeenCalled();
  });
});
