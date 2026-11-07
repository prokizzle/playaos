import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Each check loads the row's `event_id` scoped to the org (and, for a signature, its document's
 * event through an org-scoped join), then hands it to `assertEventWritable`, which owns the
 * archived / not-found rules (portal-data/org/event-writable.test.ts). A missing row resolves to no
 * event, so the action's own not-found handling still decides.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  conditions?: Condition[];
}

interface SelectCall {
  fields: unknown;
  from?: unknown;
  join?: { table: unknown; condition: unknown };
  where?: unknown;
  limit?: number;
}

const h = vi.hoisted(() => ({
  rows: [] as unknown[],
  selects: [] as SelectCall[],
  mockFindFirst: vi.fn(),
  mockAssertEventWritable: vi.fn(),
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
vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  isNotNull: (left: unknown): Condition => ({ type: "isNotNull", left }),
}));
vi.mock("@playa-os/db/client", () => {
  const select = (fields: unknown) => {
    const call: SelectCall = { fields };
    h.selects.push(call);
    const chain = {
      from: (table: unknown) => {
        call.from = table;
        return chain;
      },
      innerJoin: (table: unknown, condition: unknown) => {
        call.join = { table, condition };
        return chain;
      },
      where: (condition: unknown) => {
        call.where = condition;
        return chain;
      },
      limit: async (n: number) => {
        call.limit = n;
        return h.rows;
      },
      // A query awaited without limit() (selectDistinct over a document's signatures).
      // biome-ignore lint/suspicious/noThenProperty: the fake query builder must be awaitable like drizzle's.
      then: (resolve: (rows: unknown[]) => unknown) => resolve(h.rows),
    };
    return chain;
  };
  return { dbAdmin: { select, selectDistinct: select, query: { documents: { findFirst: h.mockFindFirst } } } };
});
vi.mock("@playa-os/portal-data/org/event-writable", () => ({ assertEventWritable: h.mockAssertEventWritable }));

import { dbAdmin } from "@playa-os/db/client";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";

import {
  assertDocumentDeletable,
  assertDocumentWritable,
  assertGivebutterWidgetWritable,
  assertMeetingWritable,
  assertScholarshipWritable,
  assertSignatureWritable,
  assertTaskWritable,
} from "./row-event-writable";

const ORG = "org-1";

/** Every `column = value` pair in a condition tree. */
function eqPairs(condition: unknown, out: [unknown, unknown][] = []): [unknown, unknown][] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and") for (const sub of c.conditions ?? []) eqPairs(sub, out);
  else if (c.type === "eq") out.push([c.left, c.right]);
  return out;
}

beforeEach(() => {
  h.rows = [];
  h.selects.length = 0;
  h.mockFindFirst.mockReset();
  h.mockAssertEventWritable.mockReset();
  h.mockAssertEventWritable.mockResolvedValue(undefined);
});

const SELECT_CASES = [
  ["assertTaskWritable", assertTaskWritable, "tasks"],
  ["assertMeetingWritable", assertMeetingWritable, "meetings"],
  ["assertGivebutterWidgetWritable", assertGivebutterWidgetWritable, "givebutterWidgets"],
  ["assertScholarshipWritable", assertScholarshipWritable, "scholarships"],
] as const;

describe.each(SELECT_CASES)("%s", (_name, check, table) => {
  it("loads the row's event scoped to the id AND the org, then asserts it", async () => {
    h.rows = [{ eventId: "event-a" }];

    await check(ORG, "row-1");

    const [call] = h.selects;
    expect(call?.fields).toEqual({ eventId: `${table}.eventId` });
    expect((call?.from as { __table: string } | undefined)?.__table).toBe(table);
    expect(eqPairs(call?.where)).toEqual(
      expect.arrayContaining([
        [`${table}.id`, "row-1"],
        [`${table}.orgId`, ORG],
      ]),
    );
    expect(call?.limit).toBe(1);
    expect(h.mockAssertEventWritable).toHaveBeenCalledWith(dbAdmin, ORG, "event-a");
  });

  it("propagates the archived refusal", async () => {
    h.rows = [{ eventId: "event-archived" }];
    h.mockAssertEventWritable.mockRejectedValue(new EventReadOnlyError());

    await expect(check(ORG, "row-1")).rejects.toBeInstanceOf(EventReadOnlyError);
  });

  it("passes an annual row (no event) through as null", async () => {
    h.rows = [{ eventId: null }];

    await check(ORG, "row-1");

    expect(h.mockAssertEventWritable).toHaveBeenCalledWith(dbAdmin, ORG, null);
  });

  it("treats a missing or other-org row as no event, leaving not-found to the action", async () => {
    h.rows = [];

    await check(ORG, "row-1");

    expect(h.mockAssertEventWritable).toHaveBeenCalledWith(dbAdmin, ORG, null);
  });
});

describe("assertTaskWritable", () => {
  it("returns the task's event so the assignee check reuses it", async () => {
    h.rows = [{ eventId: "event-a" }];
    await expect(assertTaskWritable(ORG, "task-1")).resolves.toBe("event-a");

    h.rows = [];
    await expect(assertTaskWritable(ORG, "task-1")).resolves.toBeNull();
  });
});

describe("assertDocumentWritable", () => {
  it("loads the document's event scoped to the id AND the org", async () => {
    h.mockFindFirst.mockResolvedValue({ eventId: "event-a" });

    await assertDocumentWritable(ORG, "doc-1");

    const args = h.mockFindFirst.mock.calls[0]?.[0] as { where: unknown; columns: unknown };
    expect(args.columns).toEqual({ eventId: true });
    expect(eqPairs(args.where)).toEqual(
      expect.arrayContaining([
        ["documents.id", "doc-1"],
        ["documents.orgId", ORG],
      ]),
    );
    expect(h.mockAssertEventWritable).toHaveBeenCalledWith(dbAdmin, ORG, "event-a");
  });

  it("passes a missing document through as no event", async () => {
    h.mockFindFirst.mockResolvedValue(undefined);

    await assertDocumentWritable(ORG, "doc-1");

    expect(h.mockAssertEventWritable).toHaveBeenCalledWith(dbAdmin, ORG, null);
  });
});

describe("assertSignatureWritable", () => {
  it("checks the signature's document's event, joined and filtered by the org", async () => {
    h.rows = [{ signatureEventId: null, documentEventId: "event-archived" }];
    h.mockAssertEventWritable.mockRejectedValue(new EventReadOnlyError());

    await expect(assertSignatureWritable(ORG, "sig-1")).rejects.toBeInstanceOf(EventReadOnlyError);

    const [call] = h.selects;
    expect(call?.fields).toEqual({
      signatureEventId: "documentSignatures.eventId",
      documentEventId: "documents.eventId",
    });
    expect((call?.from as { __table: string } | undefined)?.__table).toBe("documentSignatures");
    expect((call?.join?.table as { __table: string } | undefined)?.__table).toBe("documents");
    expect(eqPairs(call?.join?.condition)).toEqual(
      expect.arrayContaining([
        ["documents.id", "documentSignatures.documentId"],
        ["documents.orgId", ORG],
      ]),
    );
    expect(eqPairs(call?.where)).toEqual(
      expect.arrayContaining([
        ["documentSignatures.id", "sig-1"],
        ["documentSignatures.orgId", ORG],
      ]),
    );
    expect(h.mockAssertEventWritable).toHaveBeenCalledWith(dbAdmin, ORG, "event-archived");
  });

  it("refuses a signature on an archived event even when its reusable document has no event", async () => {
    h.rows = [{ signatureEventId: "event-archived", documentEventId: null }];
    h.mockAssertEventWritable.mockRejectedValue(new EventReadOnlyError());

    await expect(assertSignatureWritable(ORG, "sig-1")).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(h.mockAssertEventWritable).toHaveBeenCalledWith(dbAdmin, ORG, "event-archived");
  });

  it("prefers the signature's own event over its document's", async () => {
    h.rows = [{ signatureEventId: "event-sig", documentEventId: "event-doc" }];

    await assertSignatureWritable(ORG, "sig-1");

    expect(h.mockAssertEventWritable).toHaveBeenCalledWith(dbAdmin, ORG, "event-sig");
  });

  it("passes a missing signature through as no event", async () => {
    h.rows = [];

    await assertSignatureWritable(ORG, "sig-1");

    expect(h.mockAssertEventWritable).toHaveBeenCalledWith(dbAdmin, ORG, null);
  });
});

describe("assertDocumentDeletable", () => {
  it("refuses a reusable document holding a signature from an archived event", async () => {
    h.rows = [{ eventId: "event-archived" }];
    h.mockAssertEventWritable.mockImplementation(async (_db: unknown, _org: string, eventId: string | null) => {
      if (eventId === "event-archived") throw new EventReadOnlyError();
    });

    await expect(assertDocumentDeletable(ORG, "doc-1", null)).rejects.toBeInstanceOf(EventReadOnlyError);

    const [call] = h.selects;
    expect((call?.from as { __table: string } | undefined)?.__table).toBe("documentSignatures");
    expect(eqPairs(call?.where)).toEqual(
      expect.arrayContaining([
        ["documentSignatures.documentId", "doc-1"],
        ["documentSignatures.orgId", ORG],
      ]),
    );
  });

  it("checks the document's own event first", async () => {
    h.mockAssertEventWritable.mockRejectedValue(new EventReadOnlyError());

    await expect(assertDocumentDeletable(ORG, "doc-1", "event-archived")).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(h.selects).toHaveLength(0);
  });

  it("allows a document whose signatures are all on writable events", async () => {
    h.rows = [{ eventId: "event-live" }];

    await assertDocumentDeletable(ORG, "doc-1", null);

    expect(h.mockAssertEventWritable).toHaveBeenCalledWith(dbAdmin, ORG, null);
    expect(h.mockAssertEventWritable).toHaveBeenCalledWith(dbAdmin, ORG, "event-live");
  });
});
