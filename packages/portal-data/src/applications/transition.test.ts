import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

const planLimit = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock("@playa-os/portal-data/gates/plan-limits", () => {
  class PlanLimitError extends Error {}
  return { checkPlanLimit: (...a: unknown[]) => planLimit.check(...a), PlanLimitError };
});

import { PlanLimitError } from "@playa-os/portal-data/gates/plan-limits";

import { transitionApplicationForOrg } from "./transition";

// tx.select().from().where() resolves to queued rows in call order:
//   selectCall 1 → application row
//   selectCall 2 → profile status row (loaded AFTER the per-target guards)
//   selectCall 3 → profile name/email for the notify return
// tx.execute() is called for:
//   - approved path: SELECT ... FOR UPDATE (returns harmless array)
//   - invite_sent path (no pre-assigned interviewer): get_next_interviewer()
// Both execute calls return [{ interviewer_id: "int-1" }] — harmless for the
// FOR UPDATE case and correct for the auto-assign case.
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
    expect(res).toEqual({ ok: true, value: { applicationId: "app-1", status: "approved" } });
  });

  it("returns not_found when the application is missing in the org", async () => {
    const tx = makeTx({ application: undefined });
    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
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
