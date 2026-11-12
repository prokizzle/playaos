import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { memberDocumentScope, memberRequiredDocumentScope } from "./member-document-scope";

/**
 * The shared member document scope (ADR-132) that the portal pages, the bootstrap and the mobile
 * dashboard all read: one rule, so a reusable waiver counts the same everywhere.
 */

const dialect = new PgDialect();

describe("memberDocumentScope", () => {
  it("binds the event's own documents and every event-less document of its year (playa-0i3qp.11.101)", () => {
    // Act
    const { sql, params } = dialect.sqlToQuery(memberDocumentScope({ kind: "event", eventId: "event-a", year: 2026 }));

    // Assert
    expect(sql).toBe('("documents"."event_id" = $1 or ("documents"."event_id" is null and "documents"."year" = $2))');
    expect(params).toEqual(["event-a", 2026]);
  });

  it("binds event-less documents of the annual year only", () => {
    // Act
    const { sql, params } = dialect.sqlToQuery(memberDocumentScope({ kind: "annual", year: 2026 }));

    // Assert
    expect(sql).toBe('("documents"."event_id" is null and "documents"."year" = $1)');
    expect(params).toEqual([2026]);
  });
});

describe("memberRequiredDocumentScope", () => {
  it("requires the year's event-less documents only from an applicant or a member-visible participant (playa-0i3qp.11.106)", () => {
    // Act
    const { sql, params } = dialect.sqlToQuery(
      memberRequiredDocumentScope("org-1", "member-1", { kind: "event", eventId: "event-a", year: 2026 }),
    );

    // Assert
    expect(sql).toBe(
      '("documents"."event_id" = $1 or ("documents"."event_id" is null and "documents"."year" = $2 and (exists (select 1 from "applications" as gate_app where gate_app.org_id = $3 and gate_app.event_id = $4 and gate_app.user_id = $5) or exists (select 1 from "event_participations" as gate_part where gate_part.org_id = $6 and gate_part.event_id = $7 and gate_part.profile_id = $8 and gate_part.status in ($9, $10, $11, $12)))))',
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

  it("keeps the annual rule: the year's event-less documents, for every member", () => {
    // Act
    const { sql, params } = dialect.sqlToQuery(
      memberRequiredDocumentScope("org-1", "member-1", { kind: "annual", year: 2026 }),
    );

    // Assert
    expect(sql).toBe('("documents"."event_id" is null and "documents"."year" = $1)');
    expect(params).toEqual([2026]);
  });
});
