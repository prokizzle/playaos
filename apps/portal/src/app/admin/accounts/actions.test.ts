import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Tier 1 coverage (PLA-211): getAccountCounts feeds the accounts tabs (duplicate
 * merge is destructive) and reads on `dbAdmin` (RLS bypassed). Every branch must
 * carry the session org — the where conditions and the RPC parameter are
 * inspected, not assumed. The group/fuzzy dedupe is the part worth pinning.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  values?: unknown[];
  strings?: readonly string[];
  conditions?: Condition[];
}

const h = vi.hoisted(() => {
  const state = {
    /** FIFO: dismissed pairs, profile rows, attention count, orphan count. */
    selectRows: [] as unknown[][],
    selectWheres: [] as unknown[],
    executeArgs: [] as unknown[],
    executeRows: [] as unknown[],
  };

  function selectChain(rows: unknown[]) {
    const chain: Record<string, unknown> = {};
    chain.from = () => chain;
    chain.where = (cond: unknown) => {
      state.selectWheres.push(cond);
      return chain;
    };
    // biome-ignore lint/suspicious/noThenProperty: intentional thenable stub
    chain.then = (onfulfilled: unknown, onrejected: unknown) =>
      Promise.resolve(rows).then(onfulfilled as never, onrejected as never);
    return chain;
  }

  return {
    state,
    mockSelect: vi.fn(() => selectChain(state.selectRows.shift() ?? [])),
    mockExecute: vi.fn((arg: unknown) => {
      state.executeArgs.push(arg);
      return Promise.resolve(state.executeRows.shift() ?? []);
    }),
    mockRequireAdminContext: vi.fn(),
  };
});

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  or: (...conditions: Condition[]): Condition => ({ type: "or", conditions }),
  inArray: (left: unknown, values: unknown[]): Condition => ({ type: "inArray", left, values }),
  count: (): Condition => ({ type: "count" }),
  sql: Object.assign(
    (strings: readonly string[], ...values: unknown[]): Condition => ({ type: "sql", strings, values }),
    { raw: (value: string) => value },
  ),
}));

const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string | symbol) => {
        if (typeof prop !== "string" || prop === "__esModule") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy(
            { __table: prop },
            { get: (_t, col: string | symbol) => (col === "__table" ? prop : `${prop}.${String(col)}`) },
          );
        }
        return target[prop];
      },
      has: () => true,
    }),
);

vi.mock("@playa-os/db/schema", () => schema);

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: h.mockSelect, execute: h.mockExecute },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { getAccountCounts } from "./actions";

/** Every bound value in a condition tree (eq right, inArray values, sql params). */
function boundValues(condition: unknown, out: unknown[] = []): unknown[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and" || c.type === "or") for (const sub of c.conditions ?? []) boundValues(sub, out);
  else if (c.type === "eq") out.push(c.right);
  else if (c.type === "inArray") out.push(...(c.values ?? []));
  else if (c.type === "sql") out.push(...(c.values ?? []));
  return out;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.state.selectRows.length = 0;
  h.state.selectWheres.length = 0;
  h.state.executeArgs.length = 0;
  h.state.executeRows.length = 0;
  h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
});

describe("getAccountCounts", () => {
  it("returns zero counts when there are no duplicates, attention rows or orphans", async () => {
    h.state.selectRows.push([], [], [{ value: 0 }], [{ value: 0 }]);
    h.state.executeRows.push([]);

    const result = await getAccountCounts();

    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual({ duplicateCount: 0, attentionCount: 0, orphanCount: 0 });
  });

  it("counts one exact-name group with an undismissed pair", async () => {
    h.state.selectRows.push(
      [],
      [
        { id: "a", normalizedName: "ada lovelace" },
        { id: "b", normalizedName: "ada lovelace" },
      ],
      [{ value: 4 }],
      [{ value: 2 }],
    );
    h.state.executeRows.push([]);

    const result = await getAccountCounts();

    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual({ duplicateCount: 1, attentionCount: 4, orphanCount: 2 });
  });

  it("does not count a group whose only pair is dismissed", async () => {
    h.state.selectRows.push(
      [{ a: "a", b: "b" }],
      [
        { id: "a", normalizedName: "ada lovelace" },
        { id: "b", normalizedName: "ada lovelace" },
      ],
      [{ value: 0 }],
      [{ value: 0 }],
    );
    h.state.executeRows.push([]);

    const result = await getAccountCounts();

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.duplicateCount).toBe(0);
  });

  it("counts a fuzzy pair (distance 1–2) as its own group", async () => {
    h.state.selectRows.push([], [], [{ value: 0 }], [{ value: 0 }]);
    h.state.executeRows.push([{ profile_id_a: "x", profile_id_b: "y", distance: 1 }]);

    const result = await getAccountCounts();

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.duplicateCount).toBe(1);
  });

  it("counts a pair returned by BOTH the exact and fuzzy sources once", async () => {
    h.state.selectRows.push(
      [],
      [
        { id: "a", normalizedName: "ada lovelace" },
        { id: "b", normalizedName: "ada lovelace" },
      ],
      [{ value: 0 }],
      [{ value: 0 }],
    );
    // The RPC also reports the same a:b pair — the exactPairKeys exclusion must
    // keep it from being double-counted.
    h.state.executeRows.push([{ profile_id_a: "a", profile_id_b: "b", distance: 1 }]);

    const result = await getAccountCounts();

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.duplicateCount).toBe(1);
  });

  it("scopes every branch to the session org, including the RPC parameter", async () => {
    h.state.selectRows.push([], [], [{ value: 0 }], [{ value: 0 }]);
    h.state.executeRows.push([]);

    await getAccountCounts();

    // Dismissed pairs, profile rows, attention, orphan — all four selects.
    expect(h.state.selectWheres).toHaveLength(4);
    for (const where of h.state.selectWheres) {
      expect(boundValues(where)).toContain("org-1");
    }
    // The find_potential_member_duplicates RPC receives the org id.
    expect(boundValues(h.state.executeArgs[0])).toContain("org-1");
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());

    const result = await getAccountCounts();

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("FORBIDDEN");
    expect(h.mockSelect).not.toHaveBeenCalled();
  });
});
