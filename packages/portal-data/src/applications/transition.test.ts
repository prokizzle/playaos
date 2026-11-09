import { applicationAuditLogs, memberCampYears, memberCommitments, profiles } from "@playa-os/db/schema";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, describe, expect, it, vi } from "vitest";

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
// playa-0i3qp.11.2.41: the interviewer pick is a query (next-interviewer.ts, its own tests).
type SelectNextInterviewerArgs = Parameters<typeof import("./next-interviewer").selectNextInterviewer>;
const nextInterviewer = vi.hoisted(() => ({
  select: vi.fn(async (..._args: SelectNextInterviewerArgs): Promise<string | null> => "int-1"),
}));
vi.mock("./next-interviewer", () => ({
  selectNextInterviewer: (...a: SelectNextInterviewerArgs) => nextInterviewer.select(...a),
}));

const planLimit = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock("@playa-os/portal-data/gates/plan-limits", () => {
  class PlanLimitError extends Error {}
  return { checkPlanLimit: (...a: unknown[]) => planLimit.check(...a), PlanLimitError };
});

import { PlanLimitError } from "@playa-os/portal-data/gates/plan-limits";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { transitionApplicationForOrg } from "./transition";

// tx.select().from().where() resolves to queued rows in call order:
//   selectCall 1 → application row
//   selectCall 2 → profile status row (loaded AFTER the per-target guards)
//   selectCall 3 → profile name/email for the notify return
// tx.execute() is called for:
//   - approved path: SELECT ... FOR UPDATE (returns harmless array)
//   - the org lock: FOR UPDATE (approved) or FOR KEY SHARE (other targets)
// It returns [{ interviewer_id: "int-1" }], which no caller reads. The auto-assigned interviewer
// comes from the mocked selectNextInterviewer.
function makeTx(opts: {
  application?: Record<string, unknown>;
  profileStatus?: string | null;
  profileNameEmail?: { name: string | null; email: string } | null;
  /** Rows the compare-and-swap application UPDATE ... RETURNING resolves to. `[]` = lost race. */
  appUpdateRows?: Array<{ id: string }>;
}) {
  let selectCall = 0;
  return {
    select: () => ({
      from: () => ({
        where: () => {
          selectCall += 1;
          if (selectCall === 1) return Promise.resolve(opts.application ? [opts.application] : []);
          if (selectCall === 2) return Promise.resolve([{ status: opts.profileStatus ?? null }]);
          return Promise.resolve([opts.profileNameEmail ?? { name: "X", email: "x@e.com" }]);
        },
      }),
    }),
    update: () => ({
      set: () => ({
        // The application UPDATE chains `.returning()`; the profile UPDATE just
        // awaits. Return a thenable that ALSO carries `.returning()` so both work.
        where: () => {
          const result = Promise.resolve() as Promise<void> & {
            returning: () => Promise<Array<{ id: string }>>;
          };
          result.returning = () => Promise.resolve(opts.appUpdateRows ?? [{ id: "app-1" }]);
          return result;
        },
      }),
    }),
    insert: () => ({
      values: () => ({
        onConflictDoNothing: () => Promise.resolve(),
        onConflictDoUpdate: () => Promise.resolve(),
      }),
    }),
    execute: () => Promise.resolve([{ interviewer_id: "int-1" }]),
  };
}

function makeDb(tx: unknown) {
  return { transaction: async (cb: (tx: unknown) => unknown) => cb(tx) };
}

const base = { orgId: "org-1", applicationId: "app-1", actorProfileId: "admin-1" } as const;

describe("transitionApplicationForOrg", () => {
  it("returns ok for a valid transition (interviewed → approved)", async () => {
    planLimit.check.mockResolvedValue(undefined);
    const tx = makeTx({
      application: { userId: "u1", status: "interviewed", agreesToPrinciples: true, assignedInterviewerId: "int-1" },
      profileStatus: "interviewed",
    });
    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });
    expect(res).toEqual({
      ok: true,
      value: {
        applicationId: "app-1",
        status: "approved",
        previousStatus: "interviewed",
        userId: "u1",
        profileName: "X",
        profileEmail: "x@e.com",
        assignedInterviewerId: "int-1",
      },
    });
  });

  it("returns not_found when the application is missing in the org", async () => {
    const tx = makeTx({ application: undefined });
    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });

  it("returns not_found, not internal, when the application is deleted before the lock", async () => {
    planLimit.check.mockResolvedValue(undefined);
    const tx = makeTx({
      application: { userId: "u1", status: "interviewed", agreesToPrinciples: true, assignedInterviewerId: "int-1" },
      profileStatus: "interviewed",
    });
    vi.mocked(logError).mockClear();
    lockMock.lockApplicationProfiles.mockRejectedValueOnce(new NotFoundError("Application"));

    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });

    expect(res).toEqual({ ok: false, code: "not_found", error: "Application not found" });
    expect(vi.mocked(logError)).not.toHaveBeenCalled();
  });

  it("returns invalid_transition for an illegal state change", async () => {
    const tx = makeTx({
      application: { userId: "u1", status: "approved", agreesToPrinciples: true, assignedInterviewerId: null },
      profileStatus: "approved",
    });
    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "invite_sent" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("invalid_transition");
  });

  it("auto-assigns an interviewer from the application's own scope on invite", async () => {
    nextInterviewer.select.mockResolvedValueOnce("int-auto");
    const tx = makeTx({
      application: {
        userId: "u1",
        status: "pending",
        agreesToPrinciples: true,
        assignedInterviewerId: null,
        eventId: null,
        year: 2031,
      },
      profileStatus: "pending",
    });
    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "invite_sent" });
    expect(res).toMatchObject({ ok: true });
    expect(nextInterviewer.select).toHaveBeenCalledWith(tx, base.orgId, { eventId: null, year: 2031 });
    expect(lockMock.lockApplicationProfiles.mock.calls.at(-1)?.[3]).toContain("int-auto");
  });

  it("refuses an invite when the org has no admin to assign", async () => {
    nextInterviewer.select.mockResolvedValueOnce(null);
    const tx = makeTx({
      application: { userId: "u1", status: "pending", agreesToPrinciples: true, assignedInterviewerId: null },
      profileStatus: "pending",
    });
    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "invite_sent" });
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining("No active interviewers available") });
  });

  it("returns invalid_transition when approving without agreesToPrinciples", async () => {
    planLimit.check.mockResolvedValue(undefined);
    const tx = makeTx({
      application: { userId: "u1", status: "interviewed", agreesToPrinciples: false, assignedInterviewerId: null },
      profileStatus: "interviewed",
    });
    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("invalid_transition");
  });

  it("returns capacity when the members plan limit is hit on approve", async () => {
    planLimit.check.mockRejectedValue(new PlanLimitError("Camp is full"));
    const tx = makeTx({
      application: { userId: "u1", status: "interviewed", agreesToPrinciples: true, assignedInterviewerId: null },
      profileStatus: "interviewed",
    });
    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("capacity");
  });

  it("returns invalid_transition when the compare-and-swap loses a concurrent race (0 rows updated)", async () => {
    planLimit.check.mockResolvedValue(undefined);
    // Snapshot reads `interviewed`, but the status-guarded UPDATE matches no rows
    // because a concurrent writer already moved the application off `interviewed`.
    const tx = makeTx({
      application: { userId: "u1", status: "interviewed", agreesToPrinciples: true, assignedInterviewerId: "int-1" },
      profileStatus: "interviewed",
      appUpdateRows: [],
    });
    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("invalid_transition");
  });
});

// Records every insert and the order of select/execute calls, so the tests below
// can assert WHAT was written and — for the capacity gate — that the org row lock
// was taken before the approved-application count ran.
function makeRecordingTx(opts: {
  application: Record<string, unknown>;
  /** Rows for the CAMP_CAPACITY count select; omit when CAMP_CAPACITY is unset. */
  approvedCount?: number;
}) {
  const inserts: Array<{ table: unknown; values: Record<string, unknown> }> = [];
  const order: string[] = [];
  let selectCall = 0;
  const countsCapacity = opts.approvedCount !== undefined;
  const tx = {
    select: () => ({
      from: (table: unknown) => ({
        where: () => {
          selectCall += 1;
          order.push(`select:${selectCall}`);
          if (selectCall === 1) return Promise.resolve([opts.application]);
          if (countsCapacity && selectCall === 2) return Promise.resolve([{ count: opts.approvedCount }]);
          const profileStatusCall = countsCapacity ? 3 : 2;
          if (selectCall === profileStatusCall) return Promise.resolve([{ status: opts.application.status }]);
          void table;
          return Promise.resolve([{ name: "X", email: "x@e.com" }]);
        },
      }),
    }),
    update: () => ({
      set: () => ({
        where: () => {
          const result = Promise.resolve() as Promise<void> & {
            returning: () => Promise<Array<{ id: string }>>;
          };
          result.returning = () => Promise.resolve([{ id: "app-1" }]);
          return result;
        },
      }),
    }),
    insert: (table: unknown) => ({
      // The audit-log insert awaits `.values()` directly while the camp-year and
      // commitment inserts chain `.onConflict*()`. Return a promise carrying both
      // so either shape works.
      values: (values: Record<string, unknown>) => {
        inserts.push({ table, values });
        const result = Promise.resolve() as Promise<void> & {
          onConflictDoNothing: () => Promise<void>;
          onConflictDoUpdate: () => Promise<void>;
        };
        result.onConflictDoNothing = () => Promise.resolve();
        result.onConflictDoUpdate = () => Promise.resolve();
        return result;
      },
    }),
    execute: () => {
      order.push("execute");
      return Promise.resolve([{ interviewer_id: "int-1" }]);
    },
  };
  return { tx, inserts, order, selectCount: () => selectCall };
}

describe("transitionApplicationForOrg — approval side effects (PLA-1003 review)", () => {
  const approvedApp = {
    userId: "u1",
    status: "interviewed",
    agreesToPrinciples: true,
    assignedInterviewerId: "int-1",
    commitmentValues: {},
    year: 2019,
  };

  it("derives the camp year from the application row, not the server clock", async () => {
    planLimit.check.mockResolvedValue(undefined);
    const { tx, inserts } = makeRecordingTx({ application: approvedApp });

    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });

    expect(res.ok).toBe(true);
    const campYearInsert = inserts.find((i) => i.table === memberCampYears);
    expect(campYearInsert?.values).toMatchObject({ userId: "u1", year: 2019, orgId: "org-1" });
    expect(campYearInsert?.values.year).not.toBe(new Date().getFullYear());
  });

  it("records payment_link in the approval audit log", async () => {
    planLimit.check.mockResolvedValue(undefined);
    const { tx, inserts } = makeRecordingTx({ application: approvedApp });

    await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });

    const audit = inserts.find((i) => i.table === applicationAuditLogs);
    expect(audit?.values).toMatchObject({ action: "approved" });
    expect(audit?.values.details).toHaveProperty("payment_link");
  });

  it("skips non-UUID commitment keys instead of passing them to inArray", async () => {
    planLimit.check.mockResolvedValue(undefined);
    const { tx, inserts, selectCount } = makeRecordingTx({
      application: { ...approvedApp, commitmentValues: { "not-a-uuid": 3, legacy_key: true } },
    });

    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });

    expect(res.ok).toBe(true);
    // 1 = application, 2 = profile status, 3 = profile name/email. A 4th select
    // would mean the commitment-definition lookup ran with non-UUID ids, which is
    // what throws `invalid input syntax for type uuid` in Postgres.
    expect(selectCount()).toBe(3);
    expect(inserts.find((i) => i.table === memberCommitments)).toBeUndefined();
  });
});

describe("transitionApplicationForOrg — CAMP_CAPACITY gate (PLA-1003 review)", () => {
  const originalCapacity = process.env.CAMP_CAPACITY;
  afterEach(() => {
    if (originalCapacity === undefined) delete process.env.CAMP_CAPACITY;
    else process.env.CAMP_CAPACITY = originalCapacity;
  });

  const app = {
    userId: "u1",
    status: "interviewed",
    agreesToPrinciples: true,
    assignedInterviewerId: "int-1",
    commitmentValues: {},
    year: 2019,
  };

  it("returns capacity when the approved count has reached CAMP_CAPACITY", async () => {
    process.env.CAMP_CAPACITY = "10";
    planLimit.check.mockResolvedValue(undefined);
    const { tx } = makeRecordingTx({ application: app, approvedCount: 10 });

    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("capacity");
      expect(res.error).toContain("10/10");
    }
  });

  it("counts approved applications only after taking the org row lock", async () => {
    process.env.CAMP_CAPACITY = "10";
    planLimit.check.mockResolvedValue(undefined);
    const { tx, order } = makeRecordingTx({ application: app, approvedCount: 3 });

    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });

    expect(res.ok).toBe(true);
    // The SELECT ... FOR UPDATE must precede the count; counting outside the lock
    // is what let concurrent approvals both read the same total and exceed the cap.
    expect(order.indexOf("execute")).toBeLessThan(order.indexOf("select:2"));
  });

  it("skips the count entirely when CAMP_CAPACITY is unset", async () => {
    delete process.env.CAMP_CAPACITY;
    planLimit.check.mockResolvedValue(undefined);
    const { tx, selectCount } = makeRecordingTx({ application: app });

    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });

    expect(res.ok).toBe(true);
    expect(selectCount()).toBe(3);
  });
});

describe("approval compatibility", () => {
  it.each([false, true])(
    "activation opt-in %s preserves ordinary approval default",
    async (activateMemberOnApproval) => {
      const tx = makeTx({
        application: { userId: "member", status: "interviewed", agreesToPrinciples: true, year: 2027 },
        profileStatus: "interviewed",
      });
      const writes: Array<{ table: unknown; fields: unknown }> = [];
      const original = tx.update;
      Object.assign(tx, {
        update: (table: unknown) => ({
          set: (fields: unknown) => {
            writes.push({ table, fields });
            return original().set();
          },
        }),
      });
      const result = await transitionApplicationForOrg({
        db: makeDb(tx) as never,
        ...base,
        to: "approved",
        activateMemberOnApproval,
      });
      expect(result.ok).toBe(true);
      expect(writes.find((write) => write.table === profiles)?.fields).toEqual({
        status: activateMemberOnApproval ? "active" : "approved",
        role: "member",
      });
    },
  );
  it("copies application answers when creating its camp-year", async () => {
    const { tx, inserts } = makeRecordingTx({
      application: {
        userId: "member",
        status: "interviewed",
        agreesToPrinciples: true,
        year: 2027,
        ticketStatus: "looking",
        buildAvailable: false,
        strikeAvailable: true,
      },
    });
    const result = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });
    expect(result.ok).toBe(true);
    expect(inserts.find((insert) => insert.table === memberCampYears)?.values).toMatchObject({
      year: 2027,
      ticketStatus: "need_ticket",
      isBuildWeek: false,
      isStrike: true,
    });
  });
  it("rejects activation on unrelated transitions", async () => {
    const result = await transitionApplicationForOrg({
      db: makeDb({}) as never,
      ...base,
      to: "rejected",
      activateMemberOnApproval: true,
    });
    expect(result).toMatchObject({ ok: false, code: "invalid_transition" });
  });
});

it("approval backfill preserves existing non-null ticket/build/strike values", async () => {
  const { tx } = makeRecordingTx({
    application: {
      userId: "member",
      status: "interviewed",
      agreesToPrinciples: true,
      year: 2027,
      ticketStatus: "looking",
      buildAvailable: true,
      strikeAvailable: false,
    },
  });
  const original = tx.insert;
  const conflicts: Array<Record<string, unknown>> = [];
  tx.insert = (table) => ({
    values: (values) => {
      const result = original(table).values(values);
      if (table === memberCampYears) {
        Object.assign(result, {
          onConflictDoUpdate: (conflict: { set: Record<string, unknown> }) => {
            conflicts.push(conflict.set);
            return Promise.resolve();
          },
        });
      }
      return result;
    },
  });
  await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });
  for (const column of ["ticketStatus", "isBuildWeek", "isStrike"]) {
    const fragment = conflicts[0][column] as Parameters<PgDialect["sqlToQuery"]>[0];
    expect(new PgDialect().sqlToQuery(fragment).sql).toMatch(/^coalesce\(/);
  }
});
