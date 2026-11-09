import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  apiError: vi.fn(
    (msg: string, status: number) =>
      new Response(JSON.stringify({ error: msg }), { status, headers: { "content-type": "application/json" } }),
  ),
  apiSuccess: vi.fn(
    (body: unknown, status: number) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  ),
  getAuthenticatedUser: vi.fn(),
}));

const findFirstDocument = vi.fn();
const findFirstSignature = vi.fn();
const insertReturning = vi.fn();
const insertValues = vi.fn(() => ({ returning: insertReturning }));
const insert = vi.fn(() => ({ values: insertValues }));
const updateWhere = vi.fn();
const updateSet = vi.fn(() => ({ where: updateWhere }));
const update = vi.fn(() => ({ set: updateSet }));

const assertEventWritable = vi.fn();
vi.mock("@playa-os/portal-data/org/event-writable", () => ({
  assertEventWritable: (...a: unknown[]) => assertEventWritable(...a),
}));

const tx = { insert: (...a: unknown[]) => insert(...a) };
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: (run: (t: typeof tx) => unknown) => run(tx),
    query: {
      documents: { findFirst: (...a: unknown[]) => findFirstDocument(...a) },
      documentSignatures: { findFirst: (...a: unknown[]) => findFirstSignature(...a) },
    },
    insert: (...a: unknown[]) => insert(...a),
    update: (...a: unknown[]) => update(...a),
  },
}));

vi.mock("@playa-os/portal-data/documents/signed-pdf", () => ({
  buildSignedPdf: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import type { NextRequest } from "next/server";

import { buildSignedPdf } from "@playa-os/portal-data/documents/signed-pdf";
import { getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { POST } from "./route";

function makeRequest(body: unknown = { documentId: "doc-1" }) {
  return new Request("https://test.playaos.app/api/member/documents/sign", {
    method: "POST",
    headers: { authorization: "Bearer good", "content-type": "application/json", "x-forwarded-for": "1.2.3.4" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

beforeEach(() => {
  vi.clearAllMocks();
  // mockReset clears leftover mockResolvedValueOnce queues from prior tests.
  // clearAllMocks alone does not — under --sequence.shuffle a previous test that
  // only consumed the first Once (e.g. 409) leaves the full-document Once at the
  // head of the queue, so the next test's first findFirst returns a row without
  // isActive and the route 400s as "inactive" (PLA-1201).
  findFirstDocument.mockReset();
  findFirstSignature.mockReset();
  insert.mockReset().mockImplementation(() => ({ values: insertValues }));
  insertValues.mockReset().mockImplementation(() => ({ returning: insertReturning }));
  insertReturning.mockReset();
  update.mockReset().mockImplementation(() => ({ set: updateSet }));
  updateSet.mockReset().mockImplementation(() => ({ where: updateWhere }));
  updateWhere.mockReset();
  assertEventWritable.mockReset().mockResolvedValue(undefined);

  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: { id: "user-1", orgId: "org-1", role: "member", email: "a@example.com" } as never,
    error: null,
  });
  // Duplicate-check loads id/type/isActive only
  findFirstDocument.mockResolvedValueOnce({ id: "doc-1", documentType: "waiver", isActive: true });
  // Full-document load (after insert) returns the source/filePath/content needed by buildSignedPdf
  findFirstDocument.mockResolvedValueOnce({
    id: "doc-1",
    orgId: "org-1",
    source: "uploaded",
    filePath: "org-1/doc-1.pdf",
    content: null,
  });
  findFirstSignature.mockResolvedValue(null);
  insertReturning.mockResolvedValue([{ id: "sig-1", signedAt: "2026-05-19T12:00:00Z" }]);
  updateWhere.mockResolvedValue(undefined);
  vi.mocked(buildSignedPdf).mockResolvedValue({ pdfPath: "org-1/doc-1/sig-1.pdf" });
});

describe("POST /api/member/documents/sign", () => {
  it("checks the document's event inside the signing transaction", async () => {
    findFirstDocument.mockReset();
    findFirstDocument.mockResolvedValueOnce({
      id: "doc-1",
      documentType: "waiver",
      isActive: true,
      eventId: "event-a",
    });
    findFirstDocument.mockResolvedValueOnce(null);

    const res = await POST(makeRequest());

    expect(res.status).toBe(201);
    expect(assertEventWritable).toHaveBeenCalledWith(tx, "org-1", "event-a");
  });

  it("403s an archived event's document and records no signature", async () => {
    findFirstDocument.mockReset();
    findFirstDocument.mockResolvedValueOnce({
      id: "doc-1",
      documentType: "waiver",
      isActive: true,
      eventId: "event-a",
    });
    assertEventWritable.mockRejectedValue(new EventReadOnlyError("event-a"));

    const res = await POST(makeRequest());

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: EventReadOnlyError.MESSAGE, code: "EVENT_READ_ONLY" });
    expect(insert).not.toHaveBeenCalled();
  });

  it("inserts signature, calls buildSignedPdf, UPDATEs signed_pdf_path", async () => {
    const res = await POST(makeRequest());

    expect(res.status).toBe(201);
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ documentId: "doc-1", userId: "user-1", orgId: "org-1", ipAddress: "1.2.3.4" }),
    );
    expect(buildSignedPdf).toHaveBeenCalledWith(
      expect.objectContaining({
        document: expect.objectContaining({ id: "doc-1", source: "uploaded", filePath: "org-1/doc-1.pdf" }),
        signature: expect.objectContaining({ id: "sig-1", signerName: "a@example.com", signatureType: "checkbox" }),
      }),
    );
    expect(updateSet).toHaveBeenCalledWith({ signedPdfPath: "org-1/doc-1/sig-1.pdf" });

    const body = await res.json();
    expect(body).toEqual({ success: true, signatureId: "sig-1" });
  });

  it("forwards an event document's event, so a waiver without a stamped year renders its PDF", async () => {
    findFirstDocument.mockReset();
    findFirstDocument.mockResolvedValueOnce({ id: "doc-1", documentType: "waiver", isActive: true });
    findFirstDocument.mockResolvedValueOnce({
      id: "doc-1",
      orgId: "org-1",
      source: "generated",
      filePath: null,
      content: { title: "Waiver", sections: [] },
      eventId: "event-1",
      year: null,
    });

    const res = await POST(makeRequest());

    expect(res.status).toBe(201);
    const [, fullLoad] = findFirstDocument.mock.calls as [unknown, [{ columns: Record<string, boolean> }]];
    expect(fullLoad[0].columns).toMatchObject({ eventId: true, year: true });
    expect(buildSignedPdf).toHaveBeenCalledWith(
      expect.objectContaining({ document: expect.objectContaining({ eventId: "event-1", year: null }) }),
    );
    expect(updateSet).toHaveBeenCalledWith({ signedPdfPath: "org-1/doc-1/sig-1.pdf" });
  });

  it("still returns 201 when buildSignedPdf throws (signature inserted, error logged, no UPDATE)", async () => {
    vi.mocked(buildSignedPdf).mockRejectedValueOnce(new Error("PDF render failed"));

    const res = await POST(makeRequest());

    expect(res.status).toBe(201);
    expect(insertValues).toHaveBeenCalled();
    expect(updateSet).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        action: "member/documents/sign/buildSignedPdf",
        extra: expect.objectContaining({ signatureId: "sig-1" }),
      }),
    );
  });

  it("returns 409 when signature already exists (no insert, no PDF call)", async () => {
    findFirstSignature.mockReset().mockResolvedValueOnce({ id: "existing" });

    const res = await POST(makeRequest());

    expect(res.status).toBe(409);
    expect(insertValues).not.toHaveBeenCalled();
    expect(buildSignedPdf).not.toHaveBeenCalled();
  });

  it("returns 404 when document not found (no insert, no PDF call)", async () => {
    findFirstDocument.mockReset().mockResolvedValueOnce(null);

    const res = await POST(makeRequest());

    expect(res.status).toBe(404);
    expect(insertValues).not.toHaveBeenCalled();
    expect(buildSignedPdf).not.toHaveBeenCalled();
  });

  it("returns 400 when document is inactive", async () => {
    findFirstDocument.mockReset().mockResolvedValueOnce({ id: "doc-1", documentType: "waiver", isActive: false });

    const res = await POST(makeRequest());

    expect(res.status).toBe(400);
    expect(insertValues).not.toHaveBeenCalled();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValueOnce({ user: null, error: "Unauthorized" } as never);

    const res = await POST(makeRequest());

    expect(res.status).toBe(401);
    expect(findFirstDocument).not.toHaveBeenCalled();
  });

  it("uses 'Member' as signer name when user has no email", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValueOnce({
      user: { id: "user-1", orgId: "org-1", role: "member", email: null } as never,
      error: null,
    });

    await POST(makeRequest());

    expect(buildSignedPdf).toHaveBeenCalledWith(
      expect.objectContaining({ signature: expect.objectContaining({ signerName: "Member" }) }),
    );
  });
});
