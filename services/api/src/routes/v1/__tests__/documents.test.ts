import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock validateApiKey + the documents query helpers before importing the
// router so the apiKeyAuth middleware and route handlers use our stubs
// instead of hitting the real DB.
const validateApiKeyMock = vi.fn();
const listDocumentsMock = vi.fn();
const createDocumentMock = vi.fn();
const updateDocumentMock = vi.fn();
const deleteDocumentMock = vi.fn();
const publishDocumentMock = vi.fn();
const listPublishedDocumentsMock = vi.fn();
const getPublishedDocumentByIdMock = vi.fn();
const getDocumentByIdMock = vi.fn();
const countDocumentSignaturesMock = vi.fn();
const listDocumentSignaturesMock = vi.fn();
const management = vi.hoisted(() => ({
  source: vi.fn(),
  signature: vi.fn(),
  sections: vi.fn(),
  save: vi.fn(),
  page: vi.fn(),
  upload: vi.fn(),
}));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listDocuments: listDocumentsMock,
    getDocumentById: getDocumentByIdMock,
    countDocumentSignatures: countDocumentSignaturesMock,
    listDocumentSignatures: listDocumentSignaturesMock,
    createDocument: createDocumentMock,
    updateDocument: updateDocumentMock,
    deleteDocument: deleteDocumentMock,
    publishDocument: publishDocumentMock,
    listPublishedDocuments: listPublishedDocumentsMock,
    getPublishedDocumentById: getPublishedDocumentByIdMock,
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
  };
});

vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const signMemberDocumentMock = vi.fn();
const getMemberDocumentDownloadUrlMock = vi.fn();
vi.mock("@playa-os/portal-data/documents/member-signing", () => ({
  signMemberDocument: (...args: unknown[]) => signMemberDocumentMock(...args),
  getMemberDocumentDownloadUrl: (...args: unknown[]) => getMemberDocumentDownloadUrlMock(...args),
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveCampYear: vi.fn().mockResolvedValue(2026) }));
vi.mock("@playa-os/portal-data/documents/admin", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/portal-data/documents/admin")>(
    "@playa-os/portal-data/documents/admin",
  )),
  sourceDocumentDownloadUrl: management.source,
  signatureDownloadUrl: management.signature,
  getContractSections: management.sections,
  saveContractSections: management.save,
  memberDocumentPage: management.page,
  createDocumentUploadUrl: management.upload,
  deleteDocumentWithStorage: (orgId: string, id: string) => deleteDocumentMock(id, orgId),
}));
const { documentsRouter } = await import("../documents");
const { v1Router } = await import("../index");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, MEMBER_HEADER } = await import("./member-token-helpers");

documentsRouter.onError(errorHandler);
v1Router.onError(errorHandler);

const ORG_ID = "11111111-1111-1111-1111-111111111111";
const DOC_ID = "33333333-3333-4333-8333-333333333333";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test", "Content-Type": "application/json" };

function makeDoc(overrides: Record<string, unknown> = {}) {
  return {
    id: DOC_ID,
    orgId: ORG_ID,
    name: "Waiver 2026",
    description: null,
    documentType: "waiver",
    content: { blocks: [] },
    filePath: null,
    deadline: null,
    isActive: true,
    requiresEsignature: false,
    year: 2026,
    publishedAt: null,
    createdAt: "2026-06-10T00:00:00.000Z",
    updatedAt: "2026-06-10T00:00:00.000Z",
    ...overrides,
  };
}

beforeEach(() => {
  asAdmin();
  vi.clearAllMocks();
  getDocumentByIdMock.mockResolvedValue(makeDoc());
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["documents:read", "documents:write"],
    plan: "free",
  });
});

describe("GET /documents (admin list)", () => {
  it("returns the org's documents", async () => {
    listDocumentsMock.mockResolvedValue([makeDoc()]);
    countDocumentSignaturesMock.mockResolvedValue([{ documentId: DOC_ID, count: 2 }]);
    const res = await documentsRouter.request("/documents", { headers: { ...AUTH_HEADER, ...MEMBER_HEADER } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveLength(1);
    expect(body[0].id).toBe(DOC_ID);
    expect(body[0].signatureCount).toBe(2);
    // org-scoping: the handler passes the key's orgId to the query helper.
    expect(listDocumentsMock).toHaveBeenCalledWith(ORG_ID, { documentType: undefined, year: undefined });
  });

  it("forwards type + year filters to the query helper", async () => {
    listDocumentsMock.mockResolvedValue([]);
    const res = await documentsRouter.request("/documents?type=policy&year=2026", {
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
    });
    expect(res.status).toBe(200);
    expect(listDocumentsMock).toHaveBeenCalledWith(ORG_ID, { documentType: "policy", year: 2026 });
  });

  it("rejects a key without documents:read scope (403)", async () => {
    validateApiKeyMock.mockResolvedValueOnce({
      orgId: ORG_ID,
      keyId: "22222222-2222-2222-2222-222222222222",
      scopes: ["members:read"],
      plan: "free",
    });
    const res = await documentsRouter.request("/documents", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });

  it("rejects a non-admin member token", async () => {
    asMember("member");
    const res = await documentsRouter.request("/documents", { headers: { ...AUTH_HEADER, ...MEMBER_HEADER } });
    expect(res.status).toBe(403);
  });
});

describe("GET /documents/{id} (admin detail)", () => {
  it("returns unpublished document metadata and signature count to admins", async () => {
    getDocumentByIdMock.mockResolvedValue(makeDoc({ filePath: "documents/waiver.pdf", deadline: "2026-07-01" }));
    countDocumentSignaturesMock.mockResolvedValue([{ documentId: DOC_ID, count: 4 }]);
    const res = await documentsRouter.request(`/documents/${DOC_ID}`, {
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ filePath: "documents/waiver.pdf", signatureCount: 4 });
    expect(getDocumentByIdMock).toHaveBeenCalledWith(DOC_ID, ORG_ID);
  });

  it("rejects non-admin member tokens", async () => {
    asMember("member");
    const res = await documentsRouter.request(`/documents/${DOC_ID}`, {
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
    });
    expect(res.status).toBe(403);
    expect(getDocumentByIdMock).not.toHaveBeenCalled();
  });
});

describe("GET /documents/signatures", () => {
  it("returns a paginated org-scoped signature list", async () => {
    listDocumentSignaturesMock.mockResolvedValue([
      {
        id: "sig-1",
        documentId: DOC_ID,
        signedAt: null,
        signedPdfPath: null,
        signatureImagePath: "signatures/sig-1.png",
        signerName: "Sam",
        profile: null,
      },
    ]);
    const res = await documentsRouter.request(`/documents/signatures?documentId=${DOC_ID}&limit=10`, {
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].signatureImagePath).toBe("signatures/sig-1.png");
    expect(body.nextCursor).toBeNull();
    expect(listDocumentSignaturesMock).toHaveBeenCalledWith(ORG_ID, { documentId: DOC_ID, limit: 11, offset: 0 });
  });
});

describe("POST /documents (create)", () => {
  it("creates a document from title/type/body and returns 201", async () => {
    createDocumentMock.mockResolvedValue(makeDoc({ name: "Code of Conduct", documentType: "policy" }));
    const res = await documentsRouter.request("/documents", {
      method: "POST",
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
      body: JSON.stringify({ title: "Code of Conduct", type: "policy", body: { blocks: [] }, requiresSignature: true }),
    });
    expect(res.status).toBe(201);
    expect(createDocumentMock).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: ORG_ID,
        name: "Code of Conduct",
        documentType: "policy",
        requiresEsignature: true,
      }),
    );
  });

  it("rejects an invalid document type (400)", async () => {
    const res = await documentsRouter.request("/documents", {
      method: "POST",
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
      body: JSON.stringify({ title: "X", type: "not-a-type" }),
    });
    expect(res.status).toBe(400);
    expect(createDocumentMock).not.toHaveBeenCalled();
  });

  it("rejects a key without documents:write scope (403)", async () => {
    validateApiKeyMock.mockResolvedValueOnce({
      orgId: ORG_ID,
      keyId: "22222222-2222-2222-2222-222222222222",
      scopes: ["documents:read"],
      plan: "free",
    });
    const res = await documentsRouter.request("/documents", {
      method: "POST",
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
      body: JSON.stringify({ title: "X", type: "waiver" }),
    });
    expect(res.status).toBe(403);
  });
});

describe("PATCH /documents/:id (update)", () => {
  it("updates and returns the document", async () => {
    updateDocumentMock.mockResolvedValue(makeDoc({ name: "Renamed" }));
    const res = await documentsRouter.request(`/documents/${DOC_ID}`, {
      method: "PATCH",
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
      body: JSON.stringify({ title: "Renamed" }),
    });
    expect(res.status).toBe(200);
    expect(updateDocumentMock).toHaveBeenCalledWith(DOC_ID, ORG_ID, expect.objectContaining({ name: "Renamed" }));
  });

  it("returns 404 when no document matches in this org", async () => {
    updateDocumentMock.mockResolvedValue(null);
    const res = await documentsRouter.request(`/documents/${DOC_ID}`, {
      method: "PATCH",
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
      body: JSON.stringify({ title: "Renamed" }),
    });
    expect(res.status).toBe(404);
  });

  it("rejects an empty body with 400 (refine: at least one field)", async () => {
    const res = await documentsRouter.request(`/documents/${DOC_ID}`, {
      method: "PATCH",
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    expect(updateDocumentMock).not.toHaveBeenCalled();
  });
});

describe("DELETE /documents/:id", () => {
  it("deletes the document", async () => {
    deleteDocumentMock.mockResolvedValue(true);
    const res = await documentsRouter.request(`/documents/${DOC_ID}`, {
      method: "DELETE",
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ id: DOC_ID, deleted: true });
    expect(deleteDocumentMock).toHaveBeenCalledWith(DOC_ID, ORG_ID);
  });

  it("returns 404 when the document does not exist in this org", async () => {
    deleteDocumentMock.mockResolvedValue(false);
    const res = await documentsRouter.request(`/documents/${DOC_ID}`, {
      method: "DELETE",
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
    });
    expect(res.status).toBe(404);
  });
});

describe("POST /documents/:id/publish", () => {
  it("publishes the document and returns it with publishedAt set", async () => {
    publishDocumentMock.mockResolvedValue(makeDoc({ publishedAt: "2026-06-10T12:00:00.000Z" }));
    const res = await documentsRouter.request(`/documents/${DOC_ID}/publish`, {
      method: "POST",
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.publishedAt).toBe("2026-06-10T12:00:00.000Z");
    expect(publishDocumentMock).toHaveBeenCalledWith(DOC_ID, ORG_ID);
  });

  it("returns 404 when the document is missing", async () => {
    publishDocumentMock.mockResolvedValue(null);
    const res = await documentsRouter.request(`/documents/${DOC_ID}/publish`, {
      method: "POST",
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
    });
    expect(res.status).toBe(404);
  });
});

describe("GET /members/documents (member-visible list)", () => {
  it("returns only published documents for the caller's org", async () => {
    listPublishedDocumentsMock.mockResolvedValue([makeDoc({ publishedAt: "2026-06-10T12:00:00.000Z" })]);
    const res = await documentsRouter.request("/members/documents", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveLength(1);
    expect(body[0].publishedAt).toBe("2026-06-10T12:00:00.000Z");
    expect(listPublishedDocumentsMock).toHaveBeenCalledWith(ORG_ID);
  });

  it("is accessible with only the read scope", async () => {
    validateApiKeyMock.mockResolvedValueOnce({
      orgId: ORG_ID,
      keyId: "22222222-2222-2222-2222-222222222222",
      scopes: ["documents:read"],
      plan: "free",
    });
    listPublishedDocumentsMock.mockResolvedValue([]);
    const res = await documentsRouter.request("/members/documents", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
  });
});

describe("GET /members/documents/:id (single member-visible)", () => {
  it("returns a published document", async () => {
    getPublishedDocumentByIdMock.mockResolvedValue(makeDoc({ publishedAt: "2026-06-10T12:00:00.000Z" }));
    const res = await documentsRouter.request(`/members/documents/${DOC_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(getPublishedDocumentByIdMock).toHaveBeenCalledWith(DOC_ID, ORG_ID);
  });

  it("returns 404 for an unpublished/missing document", async () => {
    getPublishedDocumentByIdMock.mockResolvedValue(undefined);
    const res = await documentsRouter.request(`/members/documents/${DOC_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});

// Regression guard: on the FULL mounted v1 app, `/members/documents` must hit
// the documents router's published-list handler — not the members router's
// `/members/{id}` route (which would treat "documents" as a uuid param and
// 400). documentsRouter is mounted before membersRouter in index.ts so the
// literal path wins.
describe("GET /members/documents on the mounted v1 app (route precedence)", () => {
  it("runs the published-documents handler, not /members/{id}", async () => {
    listPublishedDocumentsMock.mockResolvedValue([makeDoc({ publishedAt: "2026-06-10T12:00:00.000Z" })]);
    const res = await v1Router.request("/members/documents", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveLength(1);
    expect(body[0].id).toBe(DOC_ID);
    expect(listPublishedDocumentsMock).toHaveBeenCalledWith(ORG_ID);
  });

  it("runs the single published-document handler for /members/documents/:id", async () => {
    getPublishedDocumentByIdMock.mockResolvedValue(makeDoc({ publishedAt: "2026-06-10T12:00:00.000Z" }));
    const res = await v1Router.request(`/members/documents/${DOC_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(getPublishedDocumentByIdMock).toHaveBeenCalledWith(DOC_ID, ORG_ID);
  });
});

const { asMember } = await import("./member-token-helpers");

describe("member document signing (PLA-1258)", () => {
  it("POST /members/documents/{id}/sign signs and returns the signature", async () => {
    signMemberDocumentMock.mockResolvedValue({
      ok: true,
      value: { id: "sig-1", signedAt: "2026-01-01T00:00:00.000Z", signedPdfPath: "org-1/doc-1/sig-1.pdf" },
    });
    const res = await documentsRouter.request(`/members/documents/${DOC_ID}/sign`, {
      method: "POST",
      headers: { ...AUTH_HEADER, ...asMember() },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    expect(signMemberDocumentMock).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG_ID, documentId: DOC_ID }));
  });

  it("returns 404 when the signing helper says not_found", async () => {
    signMemberDocumentMock.mockResolvedValue({ ok: false, code: "not_found", error: "Document not found" });
    const res = await documentsRouter.request(`/members/documents/${DOC_ID}/sign`, {
      method: "POST",
      headers: { ...AUTH_HEADER, ...asMember() },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(404);
  });

  it("returns 409 when already signed", async () => {
    signMemberDocumentMock.mockResolvedValue({ ok: false, code: "conflict", error: "Document is already signed" });
    const res = await documentsRouter.request(`/members/documents/${DOC_ID}/sign`, {
      method: "POST",
      headers: { ...AUTH_HEADER, ...asMember() },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(409);
  });

  it("returns 401 without a member token", async () => {
    const res = await documentsRouter.request(`/members/documents/${DOC_ID}/sign`, {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(401);
  });

  it("GET /members/documents/{id}/download-url returns a URL", async () => {
    getMemberDocumentDownloadUrlMock.mockResolvedValue({ ok: true, value: { url: "https://signed", signed: true } });
    const res = await documentsRouter.request(`/members/documents/${DOC_ID}/download-url`, {
      headers: { ...AUTH_HEADER, ...asMember() },
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { signed: boolean }).signed).toBe(true);
  });

  it("returns 404 when the download helper says not_found", async () => {
    getMemberDocumentDownloadUrlMock.mockResolvedValue({ ok: false, code: "not_found", error: "Document not found" });
    const res = await documentsRouter.request(`/members/documents/${DOC_ID}/download-url`, {
      headers: { ...AUTH_HEADER, ...asMember() },
    });
    expect(res.status).toBe(404);
  });
});

describe("document management authorization", () => {
  it("forbids members and key-only writes", async () => {
    asMember("member");
    for (const path of ["/documents/upload-url", `/documents/${DOC_ID}/sections`]) {
      const method = path.endsWith("sections") ? "PUT" : "POST";
      const payload =
        method === "PUT"
          ? { sections: [{ title: "Terms", bodyHtml: "<p>Terms</p>", sortOrder: 0 }] }
          : { fileName: "x.pdf", contentType: "application/pdf" };
      const res = await documentsRouter.request(path, {
        method,
        headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
        body: JSON.stringify(payload),
      });
      expect(res.status).toBe(403);
    }
    expect(management.save).not.toHaveBeenCalled();
    expect(management.upload).not.toHaveBeenCalled();
  });
  it("preserves member ownership and attachment preference for storage downloads", async () => {
    asMember("member");
    management.source.mockResolvedValue({ url: "signed" });
    management.signature.mockResolvedValue({ url: "signed", fileName: "file.pdf" });
    expect(
      (
        await documentsRouter.request("/documents/source-download-url", {
          method: "POST",
          headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
          body: JSON.stringify({ filePath: "file.pdf", download: true }),
        })
      ).status,
    ).toBe(200);
    expect(management.source).toHaveBeenCalledWith({
      orgId: ORG_ID,
      filePath: "file.pdf",
      download: true,
      admin: false,
    });
    expect(
      (
        await documentsRouter.request(`/documents/signatures/${DOC_ID}/download-url`, {
          headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
        })
      ).status,
    ).toBe(200);
    expect(management.signature).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID, profileId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", admin: false }),
    );
  });
  it("routes member page before document-id matching and scopes own signatures", async () => {
    asMember("member");
    management.page.mockResolvedValue({ defaultLegalName: "Name", documents: [], pastYearGroups: [] });
    const res = await documentsRouter.request("/members/documents/page?year=2027", {
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
    });
    expect(res.status).toBe(200);
    expect(management.page).toHaveBeenCalledWith(ORG_ID, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", 2027);
  });
  it("rejects foreign storage paths before create", async () => {
    const res = await documentsRouter.request("/documents", {
      method: "POST",
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
      body: JSON.stringify({ title: "File", type: "resource", filePath: "other-org/private.pdf" }),
    });
    expect(res.status).toBe(400);
    expect(createDocumentMock).not.toHaveBeenCalled();
  });
});

it("resolves admin active-year lists and rejects conflicting explicit years", async () => {
  listDocumentsMock.mockResolvedValue([]);
  const res = await documentsRouter.request("/documents?activeYear=true", {
    headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
  });
  expect(res.status).toBe(200);
  expect(listDocumentsMock).toHaveBeenCalledWith(ORG_ID, { year: 2026, documentType: undefined });
  const conflict = await documentsRouter.request("/documents?activeYear=true&year=2025", {
    headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
  });
  expect(conflict.status).toBe(400);
});
