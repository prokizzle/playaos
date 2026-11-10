import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { EVENT_KEYED_DOCUMENT_TYPES, memberDocumentScope } from "./member-document-scope";

/**
 * The shared member document scope (ADR-132/128) that the portal pages, the bootstrap and the
 * mobile dashboard all read: one rule, so a legacy waiver counts the same everywhere.
 */

const dialect = new PgDialect();
const flat = (text: string) => text.replace(/\s+/g, " ");

describe("memberDocumentScope", () => {
  it("binds the event's own documents, its year's reusable documents and its legacy provenance", () => {
    // Act
    const { sql, params } = dialect.sqlToQuery(
      memberDocumentScope("org-1", { kind: "event", eventId: "event-a", year: 2026 }),
    );

    // Assert
    expect(flat(sql)).toMatch(/^\("documents"\."event_id" = \$1 or /);
    expect(flat(sql)).toMatch(/lcy\.org_id = \$9 and lcy\.event_id = \$10 and lcy\.source_year = "documents"\."year"/);
    expect(params).toEqual([
      "event-a",
      ...EVENT_KEYED_DOCUMENT_TYPES,
      2026,
      ...EVENT_KEYED_DOCUMENT_TYPES,
      "org-1",
      "event-a",
    ]);
  });

  it("binds event-less documents of the annual year only", () => {
    // Act
    const { sql, params } = dialect.sqlToQuery(memberDocumentScope("org-1", { kind: "annual", year: 2026 }));

    // Assert
    expect(sql).toBe('("documents"."event_id" is null and "documents"."year" = $1)');
    expect(params).toEqual([2026]);
  });
});
