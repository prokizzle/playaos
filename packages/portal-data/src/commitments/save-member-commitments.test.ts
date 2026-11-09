import { EventReadOnlyError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * saveMemberCommitmentValues (playa-0i3qp.11.50): the event path takes the lattice locks before
 * any read or write, a refusal writes nothing, and every value is validated against the effective
 * definitions in one batch. The real-database run (lock waits, the participant states, an archive
 * racing a save) is save-member-commitments.integration.test.ts.
 */

const h = vi.hoisted(() => ({
  log: [] as string[],
  defRows: [] as Record<string, unknown>[],
  profileRows: [{ id: "member-1" }] as { id: string }[],
  inserts: [] as Record<string, unknown>[],
  conflicts: [] as Record<string, unknown>[],
  defWhere: vi.fn(),
  lockOrg: vi.fn(),
  assertWritable: vi.fn(),
  lockParticipation: vi.fn(),
  transaction: vi.fn(),
}));

const PROFILES = { __table: "profiles", id: "profiles.id", orgId: "profiles.orgId" };
const COMMITMENTS = {
  __table: "commitments",
  id: "c.id",
  orgId: "c.orgId",
  name: "c.name",
  eventId: "c.eventId",
  year: "c.year",
  dataType: "c.dataType",
  minValue: "c.minValue",
  maxValue: "c.maxValue",
  isActive: "c.isActive",
};
const MEMBER_COMMITMENTS = {
  __table: "member_commitments",
  orgId: "mc.orgId",
  eventId: "mc.eventId",
  memberId: "mc.memberId",
  commitmentId: "mc.commitmentId",
  year: "mc.year",
};

vi.mock("@playa-os/db/schema", () => ({
  profiles: PROFILES,
  commitments: COMMITMENTS,
  memberCommitments: MEMBER_COMMITMENTS,
}));
vi.mock("drizzle-orm", () => ({
  and: (...conds: unknown[]) => ({ __and: conds }),
  eq: (col: unknown, val: unknown) => ({ __eq: [col, val] }),
  isNull: (col: unknown) => ({ __isNull: col }),
  isNotNull: (col: unknown) => ({ __isNotNull: col }),
  or: (...conds: unknown[]) => ({ __or: conds }),
}));
vi.mock("../participation/org-lock", () => ({
  lockOrgKeyShare: (...args: unknown[]) => {
    h.log.push("org");
    return h.lockOrg(...args);
  },
}));
vi.mock("../org/event-writable", () => ({
  assertEventWritable: (...args: unknown[]) => {
    h.log.push("event");
    return h.assertWritable(...args);
  },
}));
vi.mock("../participation/active-participation-lock", () => ({
  lockActiveParticipation: (...args: unknown[]) => {
    h.log.push("participation");
    return h.lockParticipation(...args);
  },
}));
vi.mock("@playa-os/db/client", () => {
  const tx = {
    select: () => ({
      from: (table: { __table: string }) => ({
        where: (where: unknown) => {
          if (table.__table === "profiles") {
            return {
              limit: () => ({
                for: (mode: string) => {
                  h.log.push(`profile:${mode}`);
                  return Promise.resolve(h.profileRows);
                },
              }),
            };
          }
          h.log.push("definitions");
          h.defWhere(where);
          return Promise.resolve(h.defRows);
        },
      }),
    }),
    insert: () => ({
      values: (row: Record<string, unknown>) => {
        h.log.push("insert");
        h.inserts.push(row);
        return {
          onConflictDoUpdate: (conflict: Record<string, unknown>) => {
            h.conflicts.push(conflict);
            return Promise.resolve();
          },
        };
      },
    }),
  };
  return {
    dbAdmin: {
      transaction: (fn: (inner: typeof tx) => Promise<unknown>) => {
        h.transaction();
        return fn(tx);
      },
    },
  };
});

const { NOT_TAKING_PART, saveMemberCommitmentValues } = await import("./save-member-commitments");

function integerDef(id: string, opts: { min?: number; max?: number; name?: string; eventId?: string | null } = {}) {
  return {
    id,
    name: opts.name ?? id,
    eventId: opts.eventId ?? null,
    dataType: "integer",
    minValue: opts.min ?? null,
    maxValue: opts.max ?? null,
  };
}
const booleanDef = (id: string) => ({
  id,
  name: id,
  eventId: null,
  dataType: "boolean",
  minValue: null,
  maxValue: null,
});

const EVENT_SCOPE = { year: 2027, eventId: "event-1" };
const ANNUAL_SCOPE = { year: 2026 };

beforeEach(() => {
  h.log.length = 0;
  h.inserts.length = 0;
  h.conflicts.length = 0;
  h.defRows = [];
  h.profileRows = [{ id: "member-1" }];
  for (const mock of [h.defWhere, h.lockOrg, h.assertWritable, h.lockParticipation, h.transaction]) mock.mockReset();
});

describe("saveMemberCommitmentValues — event path (playa-0i3qp.11.50)", () => {
  it("locks org, profile, event, then participation before reading definitions or writing", async () => {
    h.defRows = [integerDef("c-int", { min: 0, max: 10 })];

    await saveMemberCommitmentValues("org-1", "member-1", EVENT_SCOPE, { "c-int": 5 });

    expect(h.log).toEqual(["org", "profile:key share", "event", "participation", "definitions", "insert"]);
    expect(h.lockOrg).toHaveBeenCalledWith(expect.anything(), "org-1");
    expect(h.assertWritable).toHaveBeenCalledWith(expect.anything(), "org-1", "event-1");
    expect(h.lockParticipation).toHaveBeenCalledWith(
      expect.anything(),
      "org-1",
      "event-1",
      "member-1",
      NOT_TAKING_PART,
    );
    expect(h.inserts[0]).toMatchObject({ orgId: "org-1", memberId: "member-1", eventId: "event-1", year: null });
    // member_commitments_event_key is partial (WHERE event_id IS NOT NULL); ON CONFLICT must name it.
    expect(h.conflicts[0]).toMatchObject({ targetWhere: { __isNotNull: "mc.eventId" } });
  });

  it("refuses a member who does not take part, writing nothing", async () => {
    h.lockParticipation.mockRejectedValue(new ValidationError(NOT_TAKING_PART));
    h.defRows = [integerDef("c-int")];

    await expect(saveMemberCommitmentValues("org-1", "member-1", EVENT_SCOPE, { "c-int": 5 })).rejects.toThrow(
      NOT_TAKING_PART,
    );
    expect(h.log).not.toContain("definitions");
    expect(h.inserts).toHaveLength(0);
  });

  it("refuses an archived event before the participation check, writing nothing", async () => {
    h.assertWritable.mockRejectedValue(new EventReadOnlyError("event-1"));

    await expect(saveMemberCommitmentValues("org-1", "member-1", EVENT_SCOPE, { "c-int": 5 })).rejects.toBeInstanceOf(
      EventReadOnlyError,
    );
    expect(h.lockParticipation).not.toHaveBeenCalled();
    expect(h.inserts).toHaveLength(0);
  });

  it("refuses a profile missing from the org", async () => {
    h.profileRows = [];

    await expect(saveMemberCommitmentValues("org-1", "member-1", EVENT_SCOPE, { "c-int": 5 })).rejects.toThrow(
      /Profile/,
    );
    expect(h.assertWritable).not.toHaveBeenCalled();
  });

  it("scopes definitions to the event's own and reusable ones, not the year", async () => {
    h.defRows = [integerDef("c-int")];

    await saveMemberCommitmentValues("org-1", "member-1", EVENT_SCOPE, { "c-int": 5 });

    type Cond = { __eq?: [unknown, unknown]; __and?: Cond[]; __or?: Cond[]; __isNull?: unknown };
    const where = h.defWhere.mock.calls[0]?.[0] as { __and: Cond[] };
    const eventScope = where.__and.find((c) => c.__or)?.__or ?? [];
    expect(eventScope[0]?.__eq?.[1]).toBe("event-1");
    expect(eventScope[1]?.__and?.filter((c) => "__isNull" in c)).toHaveLength(2);
  });

  it("rejects a reusable definition shadowed by an event-owned one with the same name", async () => {
    h.defRows = [
      integerDef("reusable-shifts", { name: "shifts", eventId: null }),
      integerDef("event-shifts", { name: "shifts", eventId: "event-1" }),
    ];

    await expect(
      saveMemberCommitmentValues("org-1", "member-1", EVENT_SCOPE, { "reusable-shifts": 2 }),
    ).rejects.toThrow("Unknown commitment: reusable-shifts");
    expect(h.inserts).toHaveLength(0);

    await saveMemberCommitmentValues("org-1", "member-1", EVENT_SCOPE, { "event-shifts": 2 });
    expect(h.inserts[0]).toMatchObject({ commitmentId: "event-shifts" });
  });
});

describe("saveMemberCommitmentValues — annual path", () => {
  it("takes no event lock and writes the configured year's rows", async () => {
    h.defRows = [integerDef("c-int", { min: 0, max: 10 }), booleanDef("c-bool")];

    await saveMemberCommitmentValues("org-1", "member-1", ANNUAL_SCOPE, { "c-int": 5, "c-bool": true });

    expect(h.log).toEqual(["definitions", "insert", "insert"]);
    expect(h.inserts).toEqual([
      expect.objectContaining({ commitmentId: "c-int", value: 5, year: 2026, eventId: undefined }),
      expect.objectContaining({ commitmentId: "c-bool", value: true, year: 2026 }),
    ]);
    expect(h.conflicts[0]).toMatchObject({
      target: ["mc.orgId", "mc.memberId", "mc.commitmentId", "mc.year"],
      targetWhere: { __isNull: "mc.eventId" },
    });

    type Cond = { __eq?: [unknown, unknown]; __and?: Cond[]; __isNull?: unknown };
    const where = h.defWhere.mock.calls[0]?.[0] as { __and: Cond[] };
    const annualScope = where.__and.find((c) => c.__and)?.__and ?? [];
    expect(annualScope.map((c) => c.__eq?.[1])).toContain(2026);
    expect(annualScope.some((c) => "__isNull" in c)).toBe(true);
  });

  it("writes nothing and opens no transaction for an empty batch", async () => {
    await saveMemberCommitmentValues("org-1", "member-1", EVENT_SCOPE, {});

    expect(h.transaction).not.toHaveBeenCalled();
    expect(h.log).toEqual([]);
  });

  it.each([
    ["an unknown commitment", [], { ghost: 3 }, "Unknown commitment: ghost"],
    ["a non-integer", [integerDef("c-int")], { "c-int": true }, "must be an integer"],
    ["a value below min", [integerDef("c-int", { min: 1, max: 5 })], { "c-int": 0 }, ">= 1"],
    ["a value above max", [integerDef("c-int", { min: 1, max: 5 })], { "c-int": 99 }, "<= 5"],
    ["a non-boolean", [booleanDef("c-bool")], { "c-bool": 1 }, "must be a boolean"],
    [
      "an unsupported data type",
      [{ ...integerDef("c-text"), dataType: "text" }],
      { "c-text": 1 },
      "Unsupported data type for commitment: c-text",
    ],
  ])("rejects %s and writes nothing", async (_label, defs, values, message) => {
    h.defRows = defs as Record<string, unknown>[];

    const save = saveMemberCommitmentValues("org-1", "member-1", ANNUAL_SCOPE, values as Record<string, number>);
    await expect(save).rejects.toBeInstanceOf(ValidationError);
    await expect(save).rejects.toThrow(message);
    expect(h.inserts).toHaveLength(0);
  });

  it("aborts the whole batch when a later value is invalid", async () => {
    h.defRows = [integerDef("c-ok"), integerDef("c-bad", { max: 1 })];

    await expect(
      saveMemberCommitmentValues("org-1", "member-1", ANNUAL_SCOPE, { "c-ok": 1, "c-bad": 9 }),
    ).rejects.toThrow("<= 1");
    expect(h.inserts).toHaveLength(0);
  });
});
