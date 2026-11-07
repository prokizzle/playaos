import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

import { EVENT_KEYED_DOCUMENT_TYPES, memberDocumentScope, memberPastResourceScope } from "./member-document-scope";
import type { RenderableEventScope } from "./request-event-scope";

/**
 * The member document scope (ADR-132/128): an event reads its own documents, reusable event-less
 * documents of its year, and legacy event-keyed documents of the camp year it was migrated from
 * (provenance bound to the org and that event); the annual path reads event-less documents of its
 * year; past resources are always event-less.
 */

const dialect = new PgDialect();
const flat = (text: string) => text.replace(/\s+/g, " ");

describe("memberDocumentScope", () => {
  it("binds event A's own documents, A-year reusable documents and A's legacy provenance, never B", () => {
    // Arrange
    const scope = eventScopeFixture({ id: "event-a" }, 2026);

    // Act
    const { sql, params } = dialect.sqlToQuery(memberDocumentScope("org-1", scope));
    const text = flat(sql);

    // Assert
    expect(text).toMatch(/^\("documents"\."event_id" = \$1 or /);
    expect(text).toContain(
      '("documents"."event_id" is null and "documents"."document_type" not in ($2, $3, $4) and "documents"."year" = $5)',
    );
    expect(text).toContain(
      '("documents"."event_id" is null and "documents"."document_type" in ($6, $7, $8) and exists (',
    );
    expect(text).toMatch(/lcy\.org_id = \$9 and lcy\.event_id = \$10 and lcy\.source_year = "documents"\."year"/);
    expect(params).toEqual([
      "event-a",
      ...EVENT_KEYED_DOCUMENT_TYPES,
      2026,
      ...EVENT_KEYED_DOCUMENT_TYPES,
      "org-1",
      "event-a",
    ]);
    expect(params).not.toContain("event-b");
  });

  it("binds reusable documents to the event's scope year, not another year", () => {
    // Arrange
    const scope = eventScopeFixture({ id: "event-a" }, 2027);

    // Act
    const { params } = dialect.sqlToQuery(memberDocumentScope("org-1", scope));

    // Assert
    expect(params).toContain(2027);
    expect(params).not.toContain(2026);
  });

  it("carries the caller's org into the provenance lookup", () => {
    // Arrange
    const scope = eventScopeFixture({ id: "event-a", orgId: "org-2" });

    // Act
    const { params } = dialect.sqlToQuery(memberDocumentScope("org-2", scope));

    // Assert
    expect(params).toContain("org-2");
    expect(params).not.toContain("org-1");
  });

  it("binds event-less documents of the annual year only", () => {
    // Arrange / Act
    const { sql, params } = dialect.sqlToQuery(memberDocumentScope("org-1", { kind: "annual", year: 2026 }));

    // Assert
    expect(sql).toBe('("documents"."event_id" is null and "documents"."year" = $1)');
    expect(params).toEqual([2026]);
  });
});

describe("memberPastResourceScope", () => {
  it.each<[string, RenderableEventScope]>([
    ["event", eventScopeFixture({ id: "event-a" }, 2026)],
    ["annual", { kind: "annual", year: 2026 }],
  ])("on the %s path reads only event-less resources from before the scope year", (_kind, scope) => {
    // Act
    const { sql, params } = dialect.sqlToQuery(memberPastResourceScope(scope));

    // Assert
    expect(sql).toBe(
      '("documents"."document_type" = $1 and "documents"."event_id" is null and "documents"."year" < $2)',
    );
    expect(params).toEqual(["resource", 2026]);
  });
});
