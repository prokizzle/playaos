import type { NextRequest } from "next/server";

import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The member signed-PDF route opens the signature the documents list shows (playa-0i3qp.11.49):
 * after a re-sign for event A the member holds a legacy signature and A's on one document, so the
 * lookup is constrained to the requested signature id, still within the member's own signatures
 * (theirs, or an embed signature on their application) and their org.
 */

type SqlArg = Parameters<PgDialect["sqlToQuery"]>[0];

const h = vi.hoisted(() => ({ auth: vi.fn(), findFirst: vi.fn(), signedUrl: vi.fn() }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { documentSignatures: { findFirst: h.findFirst } } },
}));
vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: h.auth,
  apiError: (error: string, status: number) => Response.json({ error }, { status }),
}));
vi.mock("@playa-os/portal-infra/storage/client", () => ({ getSignedDownloadUrl: h.signedUrl }));

const { GET } = await import("./route");

const SIG_A = "11111111-1111-4111-8111-111111111111";

function get(query: string) {
  const url = new URL(`http://localhost/api/member/documents/signed-pdf?${query}`);
  return GET({ nextUrl: url } as unknown as NextRequest);
}

const lookup = () => new PgDialect().sqlToQuery(h.findFirst.mock.calls[0]?.[0]?.where as SqlArg);

beforeEach(() => {
  h.auth.mockReset().mockResolvedValue({ user: { id: "member-1", orgId: "org-1" }, error: null });
  h.findFirst.mockReset().mockResolvedValue({ signedPdfPath: "org-1/doc-1/for-a.pdf" });
  h.signedUrl.mockReset().mockResolvedValue("https://storage.example/for-a.pdf");
});

describe("GET /api/member/documents/signed-pdf", () => {
  it("opens the requested signature, within the member's signatures and org", async () => {
    const response = await get(`docId=doc-1&signatureId=${SIG_A}`);

    expect(response.status).toBe(302);
    expect(h.signedUrl).toHaveBeenCalledWith("signed-pdfs", "org-1/doc-1/for-a.pdf", 3600);
    const { sql, params } = lookup();
    expect(sql).toContain('"document_signatures"."id" = $');
    expect(sql).toContain('"document_signatures"."user_id" = $');
    expect(sql).toContain('"document_signatures"."org_id" = $');
    expect(params).toEqual(["doc-1", "member-1", "org-1", "member-1", "org-1", SIG_A]);
  });

  it("returns 404 when the signature id is not one of the member's signatures on the document", async () => {
    h.findFirst.mockResolvedValue(undefined);

    const response = await get(`docId=doc-1&signatureId=${SIG_A}`);

    expect(response.status).toBe(404);
    expect(h.signedUrl).not.toHaveBeenCalled();
  });

  it("returns 202 while the selected signature's PDF is generating, even when another has one", async () => {
    h.findFirst.mockResolvedValue({ signedPdfPath: null });

    expect((await get(`docId=doc-1&signatureId=${SIG_A}`)).status).toBe(202);
  });

  it("refuses a malformed signature id with 400 before any lookup", async () => {
    expect((await get("docId=doc-1&signatureId=not-a-uuid")).status).toBe(400);
    expect(h.findFirst).not.toHaveBeenCalled();
  });

  it("keeps the docId-only lookup for callers that send no signature id", async () => {
    expect((await get("docId=doc-1")).status).toBe(302);

    expect(lookup().sql).not.toContain('"document_signatures"."id" = $');
  });
});
