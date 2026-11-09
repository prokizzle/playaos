import * as schema from "@playa-os/db/schema";
import { documentSignatures } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Which event a member's signature is for (playa-0i3qp.11.49, ADR-132). An event document signs for
 * its own event. An event-less (legacy or reusable) document signed on event A's page signs for A
 * through the member's application to A, because sync_document_signature_event_id derives the
 * signature's event from its document or application and rejects any other event.
 */

type SqlArg = Parameters<PgDialect["sqlToQuery"]>[0];

const h = vi.hoisted(() => ({ application: vi.fn() }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { applications: { findFirst: h.application } } },
}));

const { existingSignatureWhere, memberOwnsSignature, resolveSigningTarget } = await import("./event-signature");

const toQuery = (condition: unknown) => new PgDialect().sqlToQuery(condition as SqlArg);

beforeEach(() => {
  h.application.mockReset();
  h.application.mockResolvedValue(undefined);
});

describe("resolveSigningTarget", () => {
  it("signs an event document for its own event, with no application lookup", async () => {
    const target = await resolveSigningTarget("org-1", "member-1", "event-a", "event-a");

    expect(target).toEqual({ kind: "event_document", eventId: "event-a" });
    expect(h.application).not.toHaveBeenCalled();
  });

  it("signs an event-less document on the annual path with no event", async () => {
    const target = await resolveSigningTarget("org-1", "member-1", null, null);

    expect(target).toEqual({ kind: "annual" });
    expect(h.application).not.toHaveBeenCalled();
  });

  it("signs an event-less document on event A through the member's application to A", async () => {
    h.application.mockResolvedValue({ id: "app-a" });

    const target = await resolveSigningTarget("org-1", "member-1", null, "event-a");

    expect(target).toEqual({ kind: "event_application", eventId: "event-a", applicationId: "app-a" });
    const { sql, params } = toQuery(h.application.mock.calls[0]?.[0]?.where);
    expect(sql).toContain('"applications"."org_id" = $');
    expect(sql).toContain('"applications"."event_id" = $');
    expect(sql).toContain('"applications"."user_id" = $');
    expect(params).toEqual(["org-1", "event-a", "member-1"]);
  });

  it("refuses an event-less document on event A when the member has no application to A", async () => {
    const target = await resolveSigningTarget("org-1", "member-1", null, "event-a");

    expect(target).toEqual({ kind: "needs_event_waiver" });
  });
});

describe("existingSignatureWhere", () => {
  it("matches the member's or the application's signature for event A on the event-application path", () => {
    const { sql, params } = toQuery(
      existingSignatureWhere("org-1", "member-1", "doc-1", {
        kind: "event_application",
        eventId: "event-a",
        applicationId: "app-a",
      }),
    );

    expect(sql).toContain('"document_signatures"."event_id" = $');
    expect(sql).toContain('("document_signatures"."user_id" = $4 or "document_signatures"."application_id" = $5)');
    expect(params).toEqual(["doc-1", "org-1", "event-a", "member-1", "app-a"]);
  });

  it.each([
    ["an event document", { kind: "event_document", eventId: "event-a" } as const],
    ["the annual path", { kind: "annual" } as const],
  ])("matches any signature on the document for %s, as before", (_label, target) => {
    const { sql, params } = toQuery(existingSignatureWhere("org-1", "member-1", "doc-1", target));

    expect(sql).not.toContain("event_id");
    expect(params).toEqual(["doc-1", "member-1", "org-1"]);
  });
});

describe("memberOwnsSignature", () => {
  it("matches the member's own signature or an embed signature on one of their applications", () => {
    const { sql, params } = toQuery(memberOwnsSignature("org-1", "member-1"));

    expect(sql).toBe(
      '("document_signatures"."user_id" = $1 or ("document_signatures"."user_id" is null and exists(select 1 from "applications" as member_app where member_app.id = "document_signatures"."application_id" and member_app.org_id = $2 and member_app.user_id = $3)))',
    );
    expect(params).toEqual(["member-1", "org-1", "member-1"]);
  });

  it("keeps the applications subquery unaliased inside a relational findMany (#2348 review)", () => {
    // The relational builder re-aliases column objects in `where` to the root table: an
    // `applications.user_id` column object became the signature's own user_id, so the embed branch
    // compiled to `user_id is null and user_id = $` and never matched.
    const db = drizzle.mock({ schema });
    const { sql } = db.query.documentSignatures
      .findMany({
        columns: { id: true },
        where: and(eq(documentSignatures.orgId, "org-1"), memberOwnsSignature("org-1", "member-1")),
      })
      .toSQL();

    expect(sql).toContain('"applications" as member_app');
    expect(sql).toContain('member_app.id = "documentSignatures"."application_id"');
    expect(sql).toContain("member_app.user_id = $");
    expect(sql).not.toMatch(/"documentSignatures"\."user_id" is null and "documentSignatures"\."user_id" =/);
  });
});
