import { scholarships } from "@playa-os/db/schema";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

import { reverseRefundedScholarships, scholarshipScopeOfLine } from "./refund-scholarships";

const dialect = new PgDialect();

function render(line: Parameters<typeof scholarshipScopeOfLine>[0]) {
  const scope = scholarshipScopeOfLine(line);
  return scope ? dialect.sqlToQuery(scope) : undefined;
}

function updateRecorder() {
  const calls: { table: unknown; values: unknown; where: unknown }[] = [];
  const tx = {
    update: vi.fn((table: unknown) => ({
      set: (values: unknown) => ({
        where: (where: unknown) => {
          calls.push({ table, values, where });
          return Promise.resolve();
        },
      }),
    })),
  };
  return { tx: tx as never, calls };
}

describe("scholarshipScopeOfLine", () => {
  it("scopes an event line to that event's scholarship, not its year", () => {
    const query = render({ userId: "member", eventId: "event-1", year: 2027 });
    expect(query?.params).toEqual(["member", "event-1"]);
    expect(query?.sql).toContain('"scholarships"."event_id" = ');
  });

  it("scopes an annual line to the annual scholarship of its year", () => {
    const query = render({ userId: "member", eventId: null, year: 2027 });
    expect(query?.params).toEqual(["member", 2027]);
    expect(query?.sql).toContain('"scholarships"."event_id" is null');
  });

  it.each([
    { userId: null, eventId: "event-1", year: 2027 },
    { userId: "member", eventId: null, year: null },
  ])("names no scholarship for a line without a recipient or a ledger (%o)", (line) => {
    expect(scholarshipScopeOfLine(line)).toBeUndefined();
  });
});

describe("reverseRefundedScholarships", () => {
  it("resets the used scholarships of every line in one org-scoped update", async () => {
    const { tx, calls } = updateRecorder();
    await reverseRefundedScholarships(tx, "org", [
      { userId: "member", eventId: "event-1", year: 2027 },
      { userId: "member", eventId: "event-1", year: 2027 },
      { userId: "friend", eventId: null, year: 2027 },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.table).toBe(scholarships);
    expect(calls[0]?.values).toEqual({ status: "assigned", usedAt: null });
    const { params } = dialect.sqlToQuery(calls[0]?.where as never);
    expect(params).toEqual(["org", "used", "member", "event-1", "friend", 2027]);
  });

  it("writes nothing when no line names a scholarship", async () => {
    const { tx, calls } = updateRecorder();
    await reverseRefundedScholarships(tx, "org", [{ userId: "member", eventId: null, year: null }]);
    expect(calls).toHaveLength(0);
  });
});
