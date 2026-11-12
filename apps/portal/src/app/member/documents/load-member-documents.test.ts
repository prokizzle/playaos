import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";
import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * Member documents loader on the rendered scope (ADR-132, playa-0i3qp.11.2.23). High-risk paths:
 * - event A returns A's documents, reusable A-year documents and legacy A-year required documents,
 *   never event B's or another year's;
 * - the annual path binds the scope's year, never the server clock;
 * - past resources come from `listMemberPastResources` with the scope's year and current event, and
 *   are grouped by year with their event (playa-0i3qp.11.2.68);
 * - on event A, an event-less document is signed only by a signature for A, as event readiness reads
 *   it: a legacy signature asks for a re-sign, and with no application to A the row cannot be signed
 *   (playa-0i3qp.11.49). The annual path and A's own documents match any signature.
 */

type SqlArg = Parameters<PgDialect["sqlToQuery"]>[0];

const h = vi.hoisted(() => ({
  docs: vi.fn(),
  signatures: vi.fn(),
  application: vi.fn(),
  participation: vi.fn(),
  profile: vi.fn(),
  past: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      applications: { findFirst: h.application },
      documents: { findMany: h.docs },
      documentSignatures: { findMany: h.signatures },
      profiles: { findFirst: h.profile },
    },
    // resolveSigningTarget's participation lookup, read when there is no application (playa-0i3qp.11.106).
    select: () => ({ from: () => ({ where: () => ({ limit: h.participation }) }) }),
  },
}));
vi.mock("@playa-os/portal-data/documents/member-past-resources", () => ({ listMemberPastResources: h.past }));

import { getMemberDocumentsData } from "./load-member-documents";

const EVENT_A = eventScopeFixture({ id: "event-a" }, 2026);

const toQuery = (condition: unknown, what: string) => {
  if (!condition) throw new Error(`${what} was never filtered`);
  return new PgDialect().sqlToQuery(condition as SqlArg);
};
const docsWhere = () => toQuery(h.docs.mock.calls[0]?.[0]?.where, "documents");
const signaturesWhere = () => toQuery(h.signatures.mock.calls[0]?.[0]?.where, "document_signatures");

const past = (id: string, name: string, filePath: string | null, eventId: string | null, eventName: string | null) => ({
  id,
  name,
  description: null,
  file_path: filePath,
  external_url: null,
  content: null,
  event_id: eventId,
  event_name: eventName,
});

function docRow(id: string, documentType: string) {
  return { id, name: id, description: null, documentType, deadline: null, filePath: null };
}

beforeEach(() => {
  for (const mock of [h.docs, h.signatures, h.application, h.participation, h.profile, h.past]) mock.mockReset();
  h.application.mockResolvedValue(undefined);
  h.participation.mockResolvedValue([]);
  h.docs.mockResolvedValue([]);
  h.signatures.mockResolvedValue([]);
  h.profile.mockResolvedValue({ name: "Member" });
  h.past.mockResolvedValue([]);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("getMemberDocumentsData", () => {
  it("reads event A's documents and the year's reusable event-less documents, never B's", async () => {
    // Act
    const data = await getMemberDocumentsData("org-1", "member-1", EVENT_A);

    // Assert
    const { sql, params } = docsWhere();
    const text = sql.replace(/\s+/g, " ");
    expect(text).toMatch(
      /\("documents"\."event_id" = \$\d+ or \("documents"\."event_id" is null and "documents"\."year" = \$\d+\)\)/,
    );
    // Reusable for every event of the year (playa-0i3qp.11.101): no document-type split, no provenance join.
    expect(text).not.toContain("document_type");
    expect(text).not.toContain("legacy_camp_year_details");
    expect(text).toContain('"documents"."org_id" = $');
    expect(text).toContain('"documents"."published_at" is not null');
    expect(params).toEqual(expect.arrayContaining(["event-a", "org-1", 2026, true]));
    expect(params).not.toContain("event-b");
    expect(data.year).toBe(2026);
  });

  it("binds the annual scope's year, not the clock, with event-less documents only", async () => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));

    // Act
    const data = await getMemberDocumentsData("org-1", "member-1", { kind: "annual", year: 2026 });

    // Assert
    const { sql, params } = docsWhere();
    expect(sql).toContain('("documents"."event_id" is null and "documents"."year" = $');
    expect(sql).not.toContain("legacy_camp_year_details");
    expect(params).toContain(2026);
    expect(params).not.toContain(2031);
    expect(data.year).toBe(2026);
  });

  it.each<[string, RenderableEventScope, string | null]>([
    ["event", EVENT_A, "event-a"],
    ["annual", { kind: "annual", year: 2026 }, null],
  ])("reads past resources before the scope year, excluding the %s path's own event", async (_kind, scope, current) => {
    // Arrange
    h.past.mockResolvedValue([
      {
        id: "old-1",
        name: "Map",
        description: null,
        filePath: "map.pdf",
        externalUrl: null,
        year: 2024,
        eventId: null,
        eventName: null,
      },
      {
        id: "old-2",
        name: "Guide",
        description: null,
        filePath: "guide.pdf",
        externalUrl: null,
        year: 2024,
        eventId: "ev-2024",
        eventName: "Burn 2024",
      },
      {
        id: "old-3",
        name: "Plan",
        description: null,
        filePath: null,
        externalUrl: null,
        year: 2023,
        eventId: null,
        eventName: null,
      },
    ]);

    // Act
    const data = await getMemberDocumentsData("org-1", "member-1", scope);

    // Assert
    expect(h.past).toHaveBeenCalledWith("org-1", "member-1", { year: 2026, currentEventId: current });
    expect(data.pastYearGroups).toEqual([
      {
        year: 2024,
        documents: [
          past("old-1", "Map", "map.pdf", null, null),
          past("old-2", "Guide", "guide.pdf", "ev-2024", "Burn 2024"),
        ],
      },
      { year: 2023, documents: [past("old-3", "Plan", null, null, null)] },
    ]);
  });

  it("reads signatures by the loaded document ids with their event, not filtered by it", async () => {
    // Arrange
    h.docs.mockResolvedValue([docRow("legacy-required", "required"), docRow("a-waiver", "waiver")]);

    // Act
    await getMemberDocumentsData("org-1", "member-1", EVENT_A);

    // Assert: the event is shaped per row, so a legacy signature can still show as a prior one.
    const { sql, params } = signaturesWhere();
    expect(sql).toMatch(/"document_signatures"\."document_id" in \(\$\d+, \$\d+\)/);
    expect(sql).toContain('"document_signatures"."user_id" = $');
    expect(sql).toContain('"document_signatures"."org_id" = $');
    expect(sql).not.toContain('"document_signatures"."event_id"');
    expect(params).toEqual(expect.arrayContaining(["legacy-required", "a-waiver", "member-1", "org-1"]));
    expect(h.signatures.mock.calls[0]?.[0]?.columns).toEqual({
      id: true,
      documentId: true,
      signedAt: true,
      eventId: true,
      signedPdfPath: true,
    });
  });

  it("counts an embed signature on the member's application to A, and opens that signature", async () => {
    // Arrange: an anonymous embed signed the legacy waiver on the member's application to A, so the
    // sync trigger gave it event A; the member has no signature of their own.
    h.docs.mockResolvedValue([{ ...docRow("legacy-waiver", "waiver"), eventId: null }]);
    h.signatures.mockResolvedValue([
      {
        id: "embed-sig",
        documentId: "legacy-waiver",
        signedAt: "2026-05-01T00:00:00Z",
        eventId: "event-a",
        signedPdfPath: "org-1/embed.pdf",
      },
    ]);
    h.application.mockResolvedValue({ id: "app-a" });

    // Act
    const data = await getMemberDocumentsData("org-1", "member-1", EVENT_A);

    // Assert: the read takes the member's own or their applications' embed signatures.
    const { sql } = signaturesWhere();
    expect(sql).toContain(
      '"document_signatures"."user_id" is null and exists(select 1 from "applications" as member_app where member_app.id = "document_signatures"."application_id"',
    );
    expect(data.requiredDocuments[0]).toMatchObject({
      is_signed: true,
      signature_id: "embed-sig",
      signed_pdf_path: "org-1/embed.pdf",
      prior_signed_at: null,
    });
  });

  it("asks a legacy-signed member to re-sign a legacy document for event A", async () => {
    // Arrange: a legacy event-less waiver signed before A existed; the member applied to A.
    h.docs.mockResolvedValue([{ ...docRow("legacy-waiver", "waiver"), eventId: null }]);
    h.signatures.mockResolvedValue([{ documentId: "legacy-waiver", signedAt: "2025-05-01T00:00:00Z", eventId: null }]);
    h.application.mockResolvedValue({ id: "app-a" });

    // Act
    const data = await getMemberDocumentsData("org-1", "member-1", EVENT_A);

    // Assert: not signed for A (readiness agrees), with the old signature as the prior one.
    expect(data.requiredDocuments[0]).toMatchObject({
      id: "legacy-waiver",
      is_signed: false,
      signed_at: null,
      prior_signed_at: "2025-05-01T00:00:00Z",
      sign_unavailable_reason: null,
    });
    const app = toQuery(h.application.mock.calls[0]?.[0]?.where, "applications");
    expect(app.params).toEqual(["org-1", "event-a", "member-1"]);
  });

  it("reads a legacy document as signed on event A once a signature for A exists", async () => {
    // Arrange: the legacy signature and the re-sign for A.
    h.docs.mockResolvedValue([{ ...docRow("legacy-waiver", "waiver"), eventId: null }]);
    h.signatures.mockResolvedValue([
      { documentId: "legacy-waiver", signedAt: "2025-05-01T00:00:00Z", eventId: null },
      { documentId: "legacy-waiver", signedAt: "2026-07-01T00:00:00Z", eventId: "event-a" },
    ]);
    h.application.mockResolvedValue({ id: "app-a" });

    // Act
    const data = await getMemberDocumentsData("org-1", "member-1", EVENT_A);

    // Assert
    expect(data.requiredDocuments[0]).toMatchObject({
      is_signed: true,
      signed_at: "2026-07-01T00:00:00Z",
      prior_signed_at: null,
    });
  });

  it("offers no sign action on a legacy document of event A when the member has no application to A", async () => {
    // Arrange
    h.docs.mockResolvedValue([{ ...docRow("legacy-waiver", "waiver"), eventId: null }]);
    h.signatures.mockResolvedValue([{ documentId: "legacy-waiver", signedAt: "2025-05-01T00:00:00Z", eventId: null }]);

    // Act
    const data = await getMemberDocumentsData("org-1", "member-1", EVENT_A);

    // Assert
    expect(data.requiredDocuments[0]).toMatchObject({
      is_signed: false,
      sign_unavailable_reason: "Your camp needs to publish a waiver for this event",
    });
  });

  it("offers the sign action on a legacy document of event A to a participant with no application (playa-0i3qp.11.106)", async () => {
    // Arrange
    h.participation.mockResolvedValue([{ id: "ep-a" }]);
    h.docs.mockResolvedValue([{ ...docRow("legacy-waiver", "waiver"), eventId: null }]);
    h.signatures.mockResolvedValue([]);

    // Act
    const data = await getMemberDocumentsData("org-1", "member-1", EVENT_A);

    // Assert
    expect(data.requiredDocuments[0]).toMatchObject({ is_signed: false, sign_unavailable_reason: null });
  });

  it("matches any signature on event A's own documents and skips the application read", async () => {
    // Arrange
    h.docs.mockResolvedValue([{ ...docRow("a-waiver", "waiver"), eventId: "event-a" }]);
    h.signatures.mockResolvedValue([{ documentId: "a-waiver", signedAt: "2026-07-01T00:00:00Z", eventId: "event-a" }]);

    // Act
    const data = await getMemberDocumentsData("org-1", "member-1", EVENT_A);

    // Assert
    expect(data.requiredDocuments[0]).toMatchObject({ is_signed: true, sign_unavailable_reason: null });
    expect(h.application).not.toHaveBeenCalled();
  });

  it("keeps the annual path unchanged: an event-less signature signs an event-less document", async () => {
    // Arrange
    h.docs.mockResolvedValue([{ ...docRow("annual-waiver", "waiver"), eventId: null }]);
    h.signatures.mockResolvedValue([{ documentId: "annual-waiver", signedAt: "2026-05-01T00:00:00Z", eventId: null }]);

    // Act
    const data = await getMemberDocumentsData("org-1", "member-1", { kind: "annual", year: 2026 });

    // Assert
    expect(data.requiredDocuments[0]).toMatchObject({ is_signed: true, prior_signed_at: null });
    expect(h.application).not.toHaveBeenCalled();
  });

  it("skips the signature read when the scope has no current documents", async () => {
    // Act
    const data = await getMemberDocumentsData("org-1", "member-1", EVENT_A);

    // Assert
    expect(h.signatures).not.toHaveBeenCalled();
    expect(data.requiredDocuments).toEqual([]);
    expect(data.resourceDocuments).toEqual([]);
  });

  it("splits resources from signable documents and returns the signer's org-scoped name", async () => {
    // Arrange
    h.docs.mockResolvedValue([docRow("res-1", "resource"), docRow("req-1", "required")]);

    // Act
    const data = await getMemberDocumentsData("org-1", "member-1", EVENT_A);

    // Assert
    expect(data.resourceDocuments.map((d) => d.id)).toEqual(["res-1"]);
    expect(data.requiredDocuments.map((d) => d.id)).toEqual(["req-1"]);
    expect(data.signerName).toBe("Member");
    const profileQuery = toQuery(h.profile.mock.calls[0]?.[0]?.where, "profiles");
    expect(profileQuery.params).toEqual(expect.arrayContaining(["member-1", "org-1"]));
  });

  it("renders each document in its own waiver year: a stamped year, else the event's comparison year", async () => {
    // Arrange: event A compares as 2026; one of its waivers is stamped 2030, one has no year.
    h.docs.mockResolvedValue([
      { ...docRow("stamped", "waiver"), eventId: "event-a", year: 2030 },
      { ...docRow("unstamped", "waiver"), eventId: "event-a", year: null },
    ]);

    // Act
    const data = await getMemberDocumentsData("org-1", "member-1", EVENT_A);

    // Assert: the dialog shows the year its signed PDF will (documentWaiverScope).
    expect(Object.fromEntries(data.requiredDocuments.map((d) => [d.id, d.waiver_year]))).toEqual({
      stamped: 2030,
      unstamped: 2026,
    });
  });
});
