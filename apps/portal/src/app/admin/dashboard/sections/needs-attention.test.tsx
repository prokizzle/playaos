import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

const h = vi.hoisted(() => ({
  requireOrgContext: vi.fn(),
  getCampSettingsMap: vi.fn(),
  scopedDues: vi.fn(),
  scopedCrew: vi.fn(),
  queries: [] as { table: string; joins: string[]; wheres: unknown[] }[],
  results: [] as unknown[][],
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: h.requireOrgContext }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/app/member/dashboard/queries/camp-settings", () => ({ getCampSettingsMap: h.getCampSettingsMap }));
vi.mock("../dashboard-queries", () => ({ scopedDues: h.scopedDues, scopedCrew: h.scopedCrew }));
vi.mock("@playaos/ui-kit", () => ({
  AlertTile: function AlertTile() {
    return null;
  },
}));
vi.mock("@playa-os/db/client", () => {
  const name = (table: unknown) => String((table as Record<symbol, string>)[Symbol.for("drizzle:Name")] ?? "");
  function select() {
    const result = h.results.shift() ?? [];
    const query = { table: "", joins: [] as string[], wheres: [] as unknown[] };
    h.queries.push(query);
    const chain = {
      from: (table: unknown) => {
        query.table = name(table);
        return chain;
      },
      innerJoin: (table: unknown, on: unknown) => {
        query.joins.push(name(table));
        query.wheres.push(on);
        return chain;
      },
      where: (where: unknown) => {
        query.wheres.push(where);
        return chain;
      },
      // biome-ignore lint/suspicious/noThenProperty: the Drizzle builder is awaited directly.
      then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve(result).then(resolve),
    };
    return chain;
  }
  return { dbAdmin: { select } };
});

const { NeedsAttention } = await import("./needs-attention");
const { AlertTile } = await import("@playaos/ui-kit");

function compile(where: unknown) {
  const query = new PgDialect().sqlToQuery(where as SQL);
  return { sql: query.sql.replace(/\s+/g, " "), params: query.params };
}

interface Element {
  type?: unknown;
  props?: Record<string, unknown>;
}

function tileTitles(node: unknown, found: string[] = []): string[] {
  if (node == null || typeof node !== "object") return found;
  if (Array.isArray(node)) {
    for (const child of node) tileTitles(child, found);
    return found;
  }
  const el = node as Element;
  if (el.type === AlertTile) found.push(String(el.props?.title));
  tileTitles(el.props?.children, found);
  return found;
}

const EVENT_A = eventScopeFixture({ id: "event-a", name: "Event A" }, 2027);

describe("NeedsAttention event scope (ADR-132)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // 22:00 on 2026-08-24 in Los Angeles; already the 25th in UTC.
    vi.setSystemTime(new Date("2026-08-25T05:00:00Z"));
    h.queries.length = 0;
    h.results = [];
    h.requireOrgContext.mockReset().mockResolvedValue({ orgId: "org-1" });
    h.getCampSettingsMap.mockReset().mockResolvedValue({ timezone: "America/Los_Angeles" });
    h.scopedDues.mockReset().mockResolvedValue({ totalCollected: 0, unpaidMembers: 2 });
    h.scopedCrew.mockReset().mockResolvedValue({ confirmedBuildWeek: 0, strikeCrewCount: 0, attending: 3 });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("expects signatures from the event's attending participants on the event's documents only", async () => {
    // shifts, documents, signatures by attending participants
    h.results = [[{ count: 1 }], [{ count: 2 }], [{ count: 4 }]];

    const tree = await NeedsAttention({ scope: EVENT_A });

    const [shifts, docs, signed] = h.queries;
    expect(compile(shifts?.wheres[0]).sql).toContain('"shifts"."event_id" = $');
    expect(compile(shifts?.wheres[0]).params).toContain("event-a");
    expect(compile(docs?.wheres[0]).sql).toContain('"documents"."event_id" = $');
    expect(compile(docs?.wheres[0]).sql).not.toContain('"documents"."year" =');
    // Signers are the event's confirmed, attending participants, not every active profile.
    expect(signed?.joins).toEqual(["documents", "event_participations"]);
    const participation = compile(signed?.wheres[1]);
    expect(participation.sql).toContain('"event_participations"."event_id" = $');
    expect(participation.params).toEqual(expect.arrayContaining(["event-a", "confirmed", "attending"]));
    expect(h.queries.some((q) => q.table === "profiles")).toBe(false);
    // 2 docs × 3 attending − 4 signed = 2 missing.
    expect(tileTitles(tree)).toEqual(["2 members unpaid", "1 upcoming shift", "2 document signatures missing"]);
    expect(h.scopedDues).toHaveBeenCalledWith("org-1", EVENT_A);
  });

  it("dates upcoming shifts by the camp's day, never the server's UTC date or year", async () => {
    await NeedsAttention({ scope: { kind: "annual", year: 2027 } });

    const shifts = compile(h.queries[0]?.wheres[0]);
    expect(shifts.sql).toContain('"shifts"."year" = $');
    expect(shifts.sql).toContain('"shifts"."event_id" is null');
    expect(shifts.params).toContain(2027);
    expect(shifts.params).toContain("2026-08-24");
    expect(shifts.params).not.toContain(2026);
  });

  it("keeps the annual path's signers as every active profile", async () => {
    // shifts, documents, signatures by active profiles (built first), active profiles
    h.results = [[{ count: 0 }], [{ count: 1 }], [{ count: 5 }], [{ count: 5 }]];
    h.scopedDues.mockResolvedValue({ totalCollected: 0, unpaidMembers: 0 });

    const tree = await NeedsAttention({ scope: { kind: "annual", year: 2027 } });

    expect(h.queries.map((q) => q.table)).toEqual(["shifts", "documents", "document_signatures", "profiles"]);
    expect(h.queries[2]?.joins).toEqual(["documents", "profiles"]);
    expect(tree).toBeNull();
  });
});
