import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// --- mocks ---
const auth = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedSubmissionRequest: (...a: unknown[]) => auth.fn(...a),
}));

const dbMock = vi.hoisted(() => ({
  query: {
    documents: { findFirst: vi.fn() },
    applications: { findFirst: vi.fn() },
    documentSignatures: { findFirst: vi.fn() },
  },
  insert: vi.fn(),
  update: vi.fn(),
  transaction: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
vi.mock("@playa-os/db/schema", () => ({
  documents: {},
  documentSignatures: {},
  applications: {},
}));

vi.mock("@playa-os/portal-data/documents/signed-pdf", () => ({ buildSignedPdf: vi.fn() }));
vi.mock("@playa-os/portal-infra/storage/client", () => ({
  uploadFile: vi.fn(),
  getSignedDownloadUrl: vi.fn(),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
const writable = vi.hoisted(() => ({ assert: vi.fn() }));
vi.mock("@playa-os/portal-data/org/event-writable", () => ({
  assertEventWritable: (...a: unknown[]) => writable.assert(...a),
}));

import { EventReadOnlyError } from "@playa-os/portal-infra/errors";

import { resetWaiverSigningTokenWarningForTests, signWaiverSigningToken } from "../../../lib/waiver-signing-token";
import { embedWaivers } from "../waivers";

function req(path: string, init?: RequestInit) {
  return embedWaivers.request(path, init);
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.fn.mockResolvedValue({ orgId: "org-1", profileId: null, ip: "1.2.3.4", error: null });
});

describe("GET /:orgId/active", () => {
  it("returns the active waiver for the org", async () => {
    dbMock.query.documents.findFirst.mockResolvedValue({
      id: "w1",
      version: 2,
      name: "Liability Waiver",
      year: new Date().getFullYear(),
      content: { title: "t", sections: [] },
    });

    const res = await req("/org-1/active");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: "w1", version: 2 });
  });

  it("404s when there is no active waiver", async () => {
    dbMock.query.documents.findFirst.mockResolvedValue(undefined);
    const res = await req("/org-1/active");
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("no_active_waiver");
  });

  it("401s when the camp key resolves to a different org", async () => {
    const res = await req("/org-2/active");
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("org_mismatch");
  });

  it("propagates auth errors", async () => {
    auth.fn.mockResolvedValue({ orgId: null, profileId: null, ip: null, error: "Invalid camp key", status: 401 });
    const res = await req("/org-1/active");
    expect(res.status).toBe(401);
  });
});

describe("POST /sign", () => {
  const body = {
    waiverId: "11111111-1111-1111-1111-111111111111",
    applicationId: "22222222-2222-2222-2222-222222222222",
    signerName: "Jane Doe",
    signatureImageData: "data:image/png;base64,iVBORw0KGgo=",
  };

  const OTHER_APPLICATION = "33333333-3333-3333-3333-333333333333";

  function signReq(payload: unknown = { ...body, signingToken: signWaiverSigningToken("org-1", body.applicationId) }) {
    return req("/sign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  }

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.stubEnv("EMBED_SIGNING_SECRET", "test-only-embed-signing-secret");
    resetWaiverSigningTokenWarningForTests();
    dbMock.query.documents.findFirst.mockResolvedValue({
      id: body.waiverId,
      orgId: "org-1",
      source: "generated",
      filePath: null,
      content: { title: "t", sections: [] },
    });
    dbMock.query.applications.findFirst.mockResolvedValue({ id: body.applicationId, userId: "member-1" });
    dbMock.insert.mockReturnValue({
      values: () => ({ returning: () => Promise.resolve([{ id: "sig-1" }]) }),
    });
    dbMock.update.mockReturnValue({ set: () => ({ where: () => Promise.resolve() }) });
    dbMock.transaction.mockImplementation((run: (tx: typeof dbMock) => unknown) => run(dbMock));
    writable.assert.mockResolvedValue(undefined);
  });

  it("checks the waiver's event inside the signing transaction", async () => {
    dbMock.query.documents.findFirst.mockResolvedValue({ id: body.waiverId, orgId: "org-1", eventId: "event-a" });
    dbMock.query.applications.findFirst.mockResolvedValue({ id: body.applicationId, eventId: "event-b" });

    const res = await signReq();

    expect(res.status).toBe(201);
    expect(writable.assert).toHaveBeenCalledWith(dbMock, "org-1", "event-a");
  });

  it("checks the application's event for an event-less waiver, as the signature trigger stamps it", async () => {
    dbMock.query.documents.findFirst.mockResolvedValue({ id: body.waiverId, orgId: "org-1", eventId: null });
    dbMock.query.applications.findFirst.mockResolvedValue({ id: body.applicationId, eventId: "event-b" });

    await signReq();

    expect(writable.assert).toHaveBeenCalledWith(dbMock, "org-1", "event-b");
  });

  it("403s event_read_only for an archived event and records no signature", async () => {
    dbMock.query.documents.findFirst.mockResolvedValue({ id: body.waiverId, orgId: "org-1", eventId: "event-a" });
    writable.assert.mockRejectedValue(new EventReadOnlyError("event-a"));

    const res = await signReq();

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "event_read_only" });
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("records the signature and returns 201", async () => {
    const { uploadFile } = await import("@playa-os/portal-infra/storage/client");
    vi.mocked(uploadFile).mockResolvedValue({ path: "org-1/sig-1.png" } as never);
    const { buildSignedPdf } = await import("@playa-os/portal-data/documents/signed-pdf");
    vi.mocked(buildSignedPdf).mockResolvedValue({ pdfPath: "org-1/w/sig-1.pdf" } as never);

    const res = await signReq();
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ signatureId: "sig-1" });
  });

  it("loads and forwards the waiver's event and year, so a scoped generated waiver gets its PDF", async () => {
    dbMock.query.documents.findFirst.mockResolvedValue({
      id: body.waiverId,
      orgId: "org-1",
      source: "generated",
      filePath: null,
      content: { title: "t", sections: [] },
      eventId: "event-1",
      year: 2030,
    });
    const { buildSignedPdf } = await import("@playa-os/portal-data/documents/signed-pdf");
    vi.mocked(buildSignedPdf).mockResolvedValue({ pdfPath: "org-1/w/sig-1.pdf" } as never);

    const res = await signReq();

    expect(res.status).toBe(201);
    const [lookup] = dbMock.query.documents.findFirst.mock.calls.at(0) as [{ columns: Record<string, boolean> }];
    expect(lookup.columns).toMatchObject({ eventId: true, year: true });
    expect(buildSignedPdf).toHaveBeenCalledWith(
      expect.objectContaining({ document: expect.objectContaining({ eventId: "event-1", year: 2030 }) }),
    );
  });

  it("400s on invalid body", async () => {
    const res = await signReq({ waiverId: "not-a-uuid" });
    expect(res.status).toBe(400);
  });

  it("404s when the waiver is missing", async () => {
    dbMock.query.documents.findFirst.mockResolvedValue(undefined);
    const res = await signReq();
    expect(res.status).toBe(404);
  });

  it("409s on duplicate signature", async () => {
    dbMock.insert.mockReturnValue({
      values: () => ({
        returning: () => Promise.reject(Object.assign(new Error("dup"), { code: "23505" })),
      }),
    });
    const res = await signReq();
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("already_signed");
  });

  it("still returns 201 when PDF generation fails (non-fatal)", async () => {
    const { uploadFile } = await import("@playa-os/portal-infra/storage/client");
    vi.mocked(uploadFile).mockResolvedValue({ path: "org-1/sig-1.png" } as never);
    const { buildSignedPdf } = await import("@playa-os/portal-data/documents/signed-pdf");
    vi.mocked(buildSignedPdf).mockRejectedValue(new Error("pdf boom"));

    const res = await signReq();
    expect(res.status).toBe(201);
  });

  it("propagates auth errors", async () => {
    auth.fn.mockResolvedValue({ orgId: null, profileId: null, ip: null, error: "Invalid camp key", status: 401 });
    const res = await signReq();
    expect(res.status).toBe(401);
  });

  describe("proof of the application (playa-0i3qp.11.74)", () => {
    async function expectRefused(res: Response, status: number, code: string) {
      expect(res.status).toBe(status);
      expect((await res.json()).code).toBe(code);
      expect(dbMock.insert).not.toHaveBeenCalled();
      expect(dbMock.transaction).not.toHaveBeenCalled();
    }

    it("201s a member signing their own application", async () => {
      auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "member-1", ip: "1.2.3.4", error: null });
      const res = await signReq(body);
      expect(res.status).toBe(201);
    });

    it("403s a member signing another member's application, with no write", async () => {
      auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "member-2", ip: "1.2.3.4", error: null });
      await expectRefused(await signReq(body), 403, "forbidden");
    });

    it("201s an anonymous caller with the signing token for that application", async () => {
      const res = await signReq();
      expect(res.status).toBe(201);
    });

    it("401s an anonymous caller with no signing token, before any lookup", async () => {
      await expectRefused(await signReq(body), 401, "signing_token_required");
      expect(dbMock.query.applications.findFirst).not.toHaveBeenCalled();
    });

    it("401s an anonymous caller whose token names another application", async () => {
      const token = signWaiverSigningToken("org-1", OTHER_APPLICATION);
      await expectRefused(await signReq({ ...body, signingToken: token }), 401, "signing_token_required");
    });

    it("401s an anonymous caller whose token has expired", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date("2026-11-10T00:00:00Z"));
      const token = signWaiverSigningToken("org-1", body.applicationId);
      vi.setSystemTime(new Date("2026-11-11T00:00:01Z"));
      await expectRefused(await signReq({ ...body, signingToken: token }), 401, "signing_token_required");
    });

    it("401s an anonymous caller when EMBED_SIGNING_SECRET is unset, even with a once-valid token", async () => {
      const token = signWaiverSigningToken("org-1", body.applicationId);
      vi.stubEnv("EMBED_SIGNING_SECRET", "");
      await expectRefused(await signReq({ ...body, signingToken: token }), 401, "signing_token_required");
    });
  });
});

describe("GET /:orgId/status", () => {
  beforeEach(() => {
    dbMock.query.documents.findFirst.mockResolvedValue({ id: "w1", version: 3 });
  });

  it("reports signed=true with signedAt when a matching signature exists", async () => {
    dbMock.query.documentSignatures.findFirst.mockResolvedValue({ id: "sig-1", signedAt: "2026-06-01T00:00:00Z" });
    const res = await req("/org-1/status?applicationId=app-1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      waiverId: "w1",
      version: 3,
      signed: true,
      signedAt: "2026-06-01T00:00:00Z",
      signatureId: "sig-1",
    });
  });

  it("reports signed=false when no signature exists", async () => {
    dbMock.query.documentSignatures.findFirst.mockResolvedValue(undefined);
    const res = await req("/org-1/status?applicationId=app-1");
    expect(await res.json()).toMatchObject({ signed: false, signatureId: null, signedAt: null });
  });

  it("400s when no anchor (applicationId or Bearer) is provided", async () => {
    const res = await req("/org-1/status");
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("missing_anchor");
  });

  it("404s when there is no active waiver", async () => {
    dbMock.query.documents.findFirst.mockResolvedValue(undefined);
    const res = await req("/org-1/status?applicationId=app-1");
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("no_active_waiver");
  });
});

describe("GET /:orgId/signatures/:signatureId/pdf", () => {
  it("returns a signed url when the applicationId anchor matches", async () => {
    dbMock.query.documentSignatures.findFirst.mockResolvedValue({
      id: "sig-1",
      userId: null,
      applicationId: "app-1",
      signedPdfPath: "org-1/w/sig-1.pdf",
    });
    const { getSignedDownloadUrl } = await import("@playa-os/portal-infra/storage/client");
    vi.mocked(getSignedDownloadUrl).mockResolvedValue("https://signed.example/url");

    const res = await req("/org-1/signatures/sig-1/pdf?applicationId=app-1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://signed.example/url" });
  });

  it("404s (no enumeration) when the anchor does not match", async () => {
    dbMock.query.documentSignatures.findFirst.mockResolvedValue({
      id: "sig-1",
      userId: null,
      applicationId: "someone-else",
      signedPdfPath: "org-1/w/sig-1.pdf",
    });
    const res = await req("/org-1/signatures/sig-1/pdf?applicationId=app-1");
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("not_found");
  });

  it("404s with pdf_not_ready when no PDF path is stored", async () => {
    dbMock.query.documentSignatures.findFirst.mockResolvedValue({
      id: "sig-1",
      userId: null,
      applicationId: "app-1",
      signedPdfPath: null,
    });
    const res = await req("/org-1/signatures/sig-1/pdf?applicationId=app-1");
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("pdf_not_ready");
  });

  it("400s when no anchor is provided", async () => {
    const res = await req("/org-1/signatures/sig-1/pdf");
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("missing_anchor");
  });
});
