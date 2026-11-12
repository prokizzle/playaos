import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

import { memberDocumentScope, memberRequiredDocumentScope } from "./member-document-scope";

/**
 * The member document scope (ADR-132): an event reads its own documents and every event-less
 * (reusable) document of its year, signed per event (playa-0i3qp.11.101); the annual path reads
 * event-less documents of its year; past resources are always event-less.
 */

const dialect = new PgDialect();

describe("memberDocumentScope", () => {
  it("binds event A's own documents and A-year reusable documents, never B", () => {
    // Arrange
    const scope = eventScopeFixture({ id: "event-a" }, 2026);

    // Act
    const { sql, params } = dialect.sqlToQuery(memberDocumentScope(scope));

    // Assert
    expect(sql).toBe('("documents"."event_id" = $1 or ("documents"."event_id" is null and "documents"."year" = $2))');
    expect(params).toEqual(["event-a", 2026]);
    expect(params).not.toContain("event-b");
  });

  it("binds reusable documents to the event's scope year, not another year", () => {
    // Arrange
    const scope = eventScopeFixture({ id: "event-a" }, 2027);

    // Act
    const { params } = dialect.sqlToQuery(memberDocumentScope(scope));

    // Assert
    expect(params).toContain(2027);
    expect(params).not.toContain(2026);
  });

  it("binds event-less documents of the annual year only", () => {
    // Arrange / Act
    const { sql, params } = dialect.sqlToQuery(memberDocumentScope({ kind: "annual", year: 2026 }));

    // Assert
    expect(sql).toBe('("documents"."event_id" is null and "documents"."year" = $1)');
    expect(params).toEqual([2026]);
  });
});

describe("memberRequiredDocumentScope", () => {
  it("binds the rendered event and the member to the application check", () => {
    // Arrange
    const scope = eventScopeFixture({ id: "event-a" }, 2026);

    // Act
    const { sql, params } = dialect.sqlToQuery(memberRequiredDocumentScope("org-1", "member-1", scope));

    // Assert
    expect(sql).toContain(
      '"documents"."event_id" is null and "documents"."year" = $2 and (exists (select 1 from "applications" as gate_app',
    );
    expect(params).toEqual([
      "event-a",
      2026,
      "org-1",
      "event-a",
      "member-1",
      "org-1",
      "event-a",
      "member-1",
      "pending",
      "confirmed",
      "waitlisted",
      "legacy_unknown",
    ]);
  });
});
