import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ lockOrg: vi.fn(), lockProfile: vi.fn(), execute: vi.fn() }));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: m.lockOrg }));
vi.mock("./dues-scope", () => ({ lockProfileForLifecycle: m.lockProfile }));

const { lockMemberRefund, lockRefundProfiles } = await import("./refund-locks");

const dialect = new PgDialect();
const tx = { execute: m.execute } as unknown as Parameters<typeof lockMemberRefund>[0];

function ledgerQuery() {
  const query = m.execute.mock.calls[0]?.[0] as SQL;
  return dialect.sqlToQuery(query);
}

beforeEach(() => {
  vi.resetAllMocks();
  m.execute.mockResolvedValue([]);
  m.lockProfile.mockResolvedValue("active");
});

describe("lockMemberRefund (playa-0i3qp.11.28)", () => {
  // Payment before profile is a Givebutter replay's order (payment row, then the gate's profile
  // lock); a refund that took the profile first deadlocked with one.
  it("locks the organization, then the ledger rows, then the profile", async () => {
    await expect(lockMemberRefund(tx, "org-1", "member-1", { year: 2026 })).resolves.toBe("active");

    expect(m.lockOrg).toHaveBeenCalledWith(tx, "org-1");
    expect(m.lockProfile).toHaveBeenCalledWith(tx, "org-1", "member-1");
    const org = m.lockOrg.mock.invocationCallOrder[0] ?? Infinity;
    const ledger = m.execute.mock.invocationCallOrder[0] ?? Infinity;
    const profile = m.lockProfile.mock.invocationCallOrder[0] ?? -Infinity;
    expect(org).toBeLessThan(ledger);
    expect(ledger).toBeLessThan(profile);
  });

  it("locks the annual ledger's rows in id order", async () => {
    await lockMemberRefund(tx, "org-1", "member-1", { year: 2026 });

    const { sql, params } = ledgerQuery();
    expect(sql).toMatch(/dp\.year = \$\d+::int AND dp\.event_id IS NULL/);
    expect(sql).toMatch(/ORDER BY pay\.id, dp\.id\s+FOR UPDATE/);
    expect(params).toEqual(expect.arrayContaining(["member-1", 2026, "org-1"]));
  });

  it("locks the event ledger's rows when the scope names an event", async () => {
    await lockMemberRefund(tx, "org-1", "member-1", { year: 2026, eventId: "event-1" });

    const { sql, params } = ledgerQuery();
    expect(sql).toMatch(/dp\.event_id = \$\d+::uuid/);
    expect(sql).not.toMatch(/dp\.year/);
    expect(params).toContain("event-1");
  });

  it("returns undefined when the member is not in the org", async () => {
    m.lockProfile.mockResolvedValue(undefined);
    await expect(lockMemberRefund(tx, "org-1", "member-1", { year: 2026 })).resolves.toBeUndefined();
  });

  describe("lockRefundProfiles (playa-0i3qp.11.78)", () => {
    // A manual payment locks payer and recipient FOR UPDATE in id order; a void must take the
    // member and payer in the same order or the two deadlock.
    it("locks the profiles one at a time in id order, the member for its lifecycle", async () => {
      const order: string[] = [];
      m.lockProfile.mockImplementation(async (_tx: unknown, _org: string, id: string) => {
        order.push(`member:${id}`);
        return "active";
      });
      m.execute.mockImplementation(async (query: SQL) => {
        order.push(`key-share:${dialect.sqlToQuery(query).params[0]}`);
        return [];
      });

      await expect(lockRefundProfiles(tx, "org-1", "b-member", ["a-payer"])).resolves.toBe("active");

      expect(order).toEqual(["key-share:a-payer", "member:b-member"]);
      expect(dialect.sqlToQuery(m.execute.mock.calls[0]?.[0] as SQL).sql).toMatch(/FOR KEY SHARE/);
    });

    it("locks only the member when the payer is the member", async () => {
      await expect(lockRefundProfiles(tx, "org-1", "member-1", ["member-1"])).resolves.toBe("active");
      expect(m.execute).not.toHaveBeenCalled();
      expect(m.lockProfile).toHaveBeenCalledTimes(1);
    });
  });
});
