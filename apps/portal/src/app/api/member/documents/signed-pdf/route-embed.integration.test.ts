// @vitest-environment node

/**
 * playa-0i3qp.11.49 (#2348 review): an anonymous embed signature on a member's application to event
 * A is that member's signature, on the relational read paths too. The relational query builder
 * re-aliases `where` column objects to the root table, so an `applications.user_id` column object
 * inside `memberOwnsSignature` compiled to the signature's own `user_id` and the embed branch never
 * matched: the dashboard showed the waiver unsigned and the signed-PDF route returned 404. Runs only
 * against an isolated local Supabase database: set REQUIRE_EVENT_QUERY_TESTS=1.
 */
import type { NextRequest } from "next/server";

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
const authUser = vi.hoisted(() => ({ id: "", orgId: "" }));
vi.mock("@playa-os/portal-infra/api/auth", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-infra/api/auth")>()),
  getAuthenticatedUser: async () => ({
    user: { id: authUser.id, orgId: authUser.orgId, role: "member", email: "embed@sign.invalid" },
    error: null,
  }),
}));
const signedUrl = vi.hoisted(() => vi.fn(async (_bucket: string, path: string) => `https://storage.invalid/${path}`));
vi.mock("@playa-os/portal-infra/storage/client", () => ({ getSignedDownloadUrl: signedUrl }));

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_QUERY_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_QUERY_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const LEGACY_YEAR = 2045;
const ids = {
  org: randomUUID(),
  embedded: randomUUID(),
  event: randomUUID(),
  application: randomUUID(),
  legacyWaiver: randomUUID(),
};
const PDF_PATH = `${ids.org}/embed.pdf`;

const { fetchRequiredAndSignedDocs } = await import("@/app/member/dashboard/queries/documents");
const { GET } = await import("./route");

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

describe.skipIf(!client)("embed signatures on the member read paths (playa-0i3qp.11.49)", () => {
  beforeAll(async () => {
    authUser.id = ids.embedded;
    authUser.orgId = ids.org;
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Embed waiver', ${`embed-waiver-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.embedded}, ${ids.org}, ${ids.embedded.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, published_at) VALUES
        (${ids.event}, ${ids.org}, ${`burn-${ids.event}`}, 'Burn', 'published',
          ${`${LEGACY_YEAR + 1}-08-25`}, ${`${LEGACY_YEAR + 1}-09-01`}, 'UTC', now())`;
      // Event A was migrated from the legacy camp year, so its page lists that year's waiver.
      await tx`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
        VALUES (${ids.org}, ${ids.event}, ${LEGACY_YEAR}, 'finalized')`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.org}, ${ids.event}, ${ids.embedded}, 'confirmed')`;
      await tx`INSERT INTO public.applications (id, org_id, event_id, year, user_id, status)
        VALUES (${ids.application}, ${ids.org}, ${ids.event}, ${LEGACY_YEAR + 1}, ${ids.embedded}, 'approved')`;
      await tx`INSERT INTO public.documents
        (id, org_id, name, document_type, year, is_active, published_at, requires_esignature)
        VALUES (${ids.legacyWaiver}, ${ids.org}, 'Camp waiver', 'waiver', ${LEGACY_YEAR}, true, now(), true)`;
      // An anonymous embed signed it on the member's application to A: no user; the sync trigger
      // gives it the application's event.
      await tx`INSERT INTO public.document_signatures
        (org_id, document_id, application_id, signer_name, signed_pdf_path)
        VALUES (${ids.org}, ${ids.legacyWaiver}, ${ids.application}, 'Embedded', ${PDF_PATH})`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.document_signatures WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.documents WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.applications WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("counts the embed signature as signed on the dashboard's relational read", async () => {
    // The request scope's year for a mapped event is its legacy_camp_year_details source year
    // (loadEventComparisonYear), so the year's event-less waiver is the event's reusable document.
    const scope = { kind: "event", event: { id: ids.event }, year: LEGACY_YEAR } as never;

    const { required, signed } = await fetchRequiredAndSignedDocs(ids.embedded, ids.org, scope);

    expect(required.map((doc) => doc.id)).toEqual([ids.legacyWaiver]);
    expect(signed).toEqual([{ documentId: ids.legacyWaiver }]);
  });

  it("serves the embed signature's PDF instead of 404", async () => {
    const url = new URL(`http://localhost/api/member/documents/signed-pdf?docId=${ids.legacyWaiver}`);
    const request = Object.assign(new Request(url), { nextUrl: url }) as unknown as NextRequest;

    const res = await GET(request);

    // The route redirects to a short-lived storage URL for the embed row's PDF.
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`https://storage.invalid/${PDF_PATH}`);
    expect(signedUrl).toHaveBeenCalledWith("signed-pdfs", PDF_PATH, 3600);
  });
});
