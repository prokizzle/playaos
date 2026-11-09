import { getTableName, type SQL, type Table } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  log: [] as string[],
  rows: {} as Record<string, unknown[]>,
  where: {} as Record<string, SQL[]>,
  writes: [] as { kind: string; table: string; values: unknown }[],
  assertEventWritable: vi.fn(),
}));

vi.mock("../participation/org-lock", () => ({
  lockOrgKeyShare: async (_tx: unknown, orgId: string) => {
    m.log.push(`org ${orgId} key share`);
  },
}));
vi.mock("../org/event-writable", () => ({
  assertEventWritable: (...args: unknown[]) => {
    m.log.push(`event ${args[2]}`);
    return m.assertEventWritable(...args);
  },
}));

/** One select chain. It resolves to the rows configured for its table and logs a `.for()` lock. */
function selectChain() {
  let table = "";
  const chain = {
    from(t: Table) {
      table = getTableName(t);
      return chain;
    },
    innerJoin() {
      return chain;
    },
    where(condition: SQL) {
      m.where[table] = [...(m.where[table] ?? []), condition];
      return chain;
    },
    limit() {
      return chain;
    },
    for(strength: string) {
      m.log.push(`${table} ${strength}`);
      return chain;
    },
    // biome-ignore lint/suspicious/noThenProperty: a drizzle query builder is awaited directly.
    then(resolve: (rows: unknown[]) => unknown, reject: (error: unknown) => unknown) {
      return Promise.resolve(m.rows[table] ?? []).then(resolve, reject);
    },
  };
  return chain;
}

const tx = {
  select: () => selectChain(),
  insert: (t: Table) => ({
    values: (values: unknown) => ({
      onConflictDoUpdate: async (config: unknown) => {
        m.log.push(`insert ${getTableName(t)}`);
        m.writes.push({ kind: "upsert", table: getTableName(t), values: { values, config } });
      },
    }),
  }),
  update: (t: Table) => ({
    set: (values: unknown) => ({
      where: async () => {
        m.log.push(`update ${getTableName(t)}`);
        m.writes.push({ kind: "update", table: getTableName(t), values });
      },
    }),
  }),
};

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { transaction: (fn: (t: typeof tx) => unknown) => fn(tx) },
}));

import { EventReadOnlyError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";

import { NOT_TAKING_PART, selectMemberDuesTier } from "./select-member-tier";

const ORG = "00000000-0000-4000-8000-000000000001";
const PROFILE = "00000000-0000-4000-8000-000000000002";
const EVENT = "00000000-0000-4000-8000-000000000003";
const YEAR = 2031;
const TIER = {
  id: "tier-1",
  name: "base_dues",
  displayName: "Base",
  amount: "300.00",
  eligibilityRules: [],
};

const params = (table: string) => (m.where[table] ?? []).map((condition) => new PgDialect().sqlToQuery(condition));

beforeEach(() => {
  m.log.length = 0;
  m.writes.length = 0;
  m.rows = { profiles: [{ id: PROFILE }], fee_tiers: [TIER], event_participations: [{ id: "participation-1" }] };
  m.where = {};
  m.assertEventWritable.mockReset();
  m.assertEventWritable.mockResolvedValue(undefined);
});

describe("selectMemberDuesTier — event scope", () => {
  const scope = { year: YEAR, eventId: EVENT };

  it("locks the org, the profile, then the event, and records the event's tier choice", async () => {
    await expect(selectMemberDuesTier(ORG, PROFILE, scope, "base")).resolves.toEqual({
      feeTierId: "tier-1",
      name: "base_dues",
      displayName: "Base",
      amount: 300,
    });
    expect(m.log.slice(0, 4)).toEqual([
      `org ${ORG} key share`,
      "profiles key share",
      `event ${EVENT}`,
      "event_participations share",
    ]);
    expect(m.log.at(-1)).toBe("insert event_dues_preferences");
    expect(m.writes).toEqual([
      expect.objectContaining({
        table: "event_dues_preferences",
        values: expect.objectContaining({
          values: { orgId: ORG, eventId: EVENT, profileId: PROFILE, feeTierId: "tier-1" },
        }),
      }),
    ]);
    // Never the annual profile column.
    expect(m.writes.some((w) => w.table === "profiles")).toBe(false);
  });

  it("looks the tier up by the event, not by year", async () => {
    await selectMemberDuesTier(ORG, PROFILE, scope, "base");
    const [tierLookup] = params("fee_tiers");
    expect(tierLookup.sql).toContain('"fee_tiers"."event_id" = $');
    expect(tierLookup.sql).not.toContain('"fee_tiers"."year"');
    expect(tierLookup.params).toEqual(expect.arrayContaining(["base_dues", ORG, EVENT]));
  });

  it("reads the member's commitments and add-ons by the event", async () => {
    await selectMemberDuesTier(ORG, PROFILE, scope, "base");
    for (const table of ["member_commitments", "member_add_ons"]) {
      const [lookup] = params(table);
      expect(lookup.sql).toContain(`"${table}"."event_id" = $`);
      expect(lookup.params).toContain(EVENT);
    }
  });

  it("refuses a member with no participation in the event and writes nothing", async () => {
    m.rows.event_participations = [];
    await expect(selectMemberDuesTier(ORG, PROFILE, scope, "base")).rejects.toMatchObject({
      message: NOT_TAKING_PART,
    });
    expect(m.writes).toEqual([]);
  });

  it("refuses an archived event and writes nothing", async () => {
    m.assertEventWritable.mockRejectedValue(new EventReadOnlyError(EVENT));
    await expect(selectMemberDuesTier(ORG, PROFILE, scope, "base")).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(m.writes).toEqual([]);
  });
});

describe("selectMemberDuesTier — annual scope", () => {
  const scope = { year: YEAR };

  it("locks the org, then the profile FOR UPDATE, and writes selected_dues_tier", async () => {
    await selectMemberDuesTier(ORG, PROFILE, scope, "base");
    expect(m.log[0]).toBe(`org ${ORG} key share`);
    expect(m.log[1]).toBe("profiles update");
    expect(m.log.some((line) => line.startsWith("event "))).toBe(false);
    expect(m.writes).toEqual([{ kind: "update", table: "profiles", values: { selectedDuesTier: "base" } }]);
  });

  it("looks the tier up in the scope's year among event-less tiers, never the clock", async () => {
    vi.useFakeTimers({ now: new Date("2099-06-01T00:00:00Z") });
    try {
      await selectMemberDuesTier(ORG, PROFILE, scope, "base");
    } finally {
      vi.useRealTimers();
    }
    const [tierLookup] = params("fee_tiers");
    expect(tierLookup.sql).toContain('"fee_tiers"."event_id" is null');
    expect(tierLookup.params).toEqual(expect.arrayContaining(["base_dues", ORG, YEAR]));
    expect(tierLookup.params).not.toContain(2099);
  });

  it("reads the member's annual rows without event-owned ones", async () => {
    await selectMemberDuesTier(ORG, PROFILE, scope, "base");
    for (const table of ["member_commitments", "member_add_ons"]) {
      const [lookup] = params(table);
      expect(lookup.sql).toContain(`"${table}"."event_id" is null`);
      expect(lookup.params).toContain(YEAR);
    }
  });
});

describe("selectMemberDuesTier — refusals", () => {
  it("is NotFoundError for a missing profile, before any event lock or write", async () => {
    m.rows.profiles = [];
    await expect(selectMemberDuesTier(ORG, PROFILE, { year: YEAR, eventId: EVENT }, "base")).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(m.assertEventWritable).not.toHaveBeenCalled();
    expect(m.writes).toEqual([]);
  });

  it("is ValidationError for an unknown tier", async () => {
    m.rows.fee_tiers = [];
    await expect(selectMemberDuesTier(ORG, PROFILE, { year: YEAR }, "gold")).rejects.toMatchObject({
      message: "Invalid tier",
    });
    expect(m.writes).toEqual([]);
  });

  it("is ValidationError naming the blocking rule when the member is not eligible", async () => {
    m.rows.fee_tiers = [
      {
        ...TIER,
        eligibilityRules: [{ source: "add_on", addOnId: "00000000-0000-4000-8000-0000000000aa", op: "purchased" }],
      },
    ];
    const error = await selectMemberDuesTier(ORG, PROFILE, { year: YEAR }, "base").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect(m.writes).toEqual([]);
  });
});
