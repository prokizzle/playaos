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

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listDocuments: listDocumentsMock,
    createDocument: createDocumentMock,
    updateDocument: updateDocumentMock,
    deleteDocument: deleteDocumentMock,
    publishDocument: publishDocumentMock,
    listPublishedDocuments: listPublishedDocumentsMock,
    getPublishedDocumentById: getPublishedDocumentByIdMock,
  };
});

const { documentsRouter } = await import("../documents");
const { v1Router } = await import("../index");
const { errorHandler } = await import("../../../middleware/error-handler");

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
    requiresEsignature: false,
    year: 2026,
    publishedAt: null,
    createdAt: "2026-06-10T00:00:00.000Z",
    updatedAt: "2026-06-10T00:00:00.000Z",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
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
    const res = await documentsRouter.request("/documents", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveLength(1);
    expect(body[0].id).toBe(DOC_ID);
    // org-scoping: the handler passes the key's orgId to the query helper.
    expect(listDocumentsMock).toHaveBeenCalledWith(ORG_ID, { documentType: undefined, year: undefined });
  });

  it("forwards type + year filters to the query helper", async () => {
    listDocumentsMock.mockResolvedValue([]);
    const res = await documentsRouter.request("/documents?type=policy&year=2026", { headers: AUTH_HEADER });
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
});

describe("POST /documents (create)", () => {
  it("creates a document from title/type/body and returns 201", async () => {
    createDocumentMock.mockResolvedValue(makeDoc({ name: "Code of Conduct", documentType: "policy" }));
    const res = await documentsRouter.request("/documents", {
      method: "POST",
      headers: AUTH_HEADER,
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
      headers: AUTH_HEADER,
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
      headers: AUTH_HEADER,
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
      headers: AUTH_HEADER,
      body: JSON.stringify({ title: "Renamed" }),
    });
    expect(res.status).toBe(200);
    expect(updateDocumentMock).toHaveBeenCalledWith(DOC_ID, ORG_ID, expect.objectContaining({ name: "Renamed" }));
  });

  it("returns 404 when no document matches in this org", async () => {
    updateDocumentMock.mockResolvedValue(null);
    const res = await documentsRouter.request(`/documents/${DOC_ID}`, {
      method: "PATCH",
      headers: AUTH_HEADER,
      body: JSON.stringify({ title: "Renamed" }),
    });
    expect(res.status).toBe(404);
  });

  it("rejects an empty body with 400 (refine: at least one field)", async () => {
    const res = await documentsRouter.request(`/documents/${DOC_ID}`, {
      method: "PATCH",
      headers: AUTH_HEADER,
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    expect(updateDocumentMock).not.toHaveBeenCalled();
  });
});

describe("DELETE /documents/:id", () => {
  it("deletes the document", async () => {
    deleteDocumentMock.mockResolvedValue(true);
    const res = await documentsRouter.request(`/documents/${DOC_ID}`, { method: "DELETE", headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ id: DOC_ID, deleted: true });
    expect(deleteDocumentMock).toHaveBeenCalledWith(DOC_ID, ORG_ID);
  });

  it("returns 404 when the document does not exist in this org", async () => {
    deleteDocumentMock.mockResolvedValue(false);
    const res = await documentsRouter.request(`/documents/${DOC_ID}`, { method: "DELETE", headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});

describe("POST /documents/:id/publish", () => {
  it("publishes the document and returns it with publishedAt set", async () => {
    publishDocumentMock.mockResolvedValue(makeDoc({ publishedAt: "2026-06-10T12:00:00.000Z" }));
    const res = await documentsRouter.request(`/documents/${DOC_ID}/publish`, { method: "POST", headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.publishedAt).toBe("2026-06-10T12:00:00.000Z");
    expect(publishDocumentMock).toHaveBeenCalledWith(DOC_ID, ORG_ID);
  });

  it("returns 404 when the document is missing", async () => {
    publishDocumentMock.mockResolvedValue(null);
    const res = await documentsRouter.request(`/documents/${DOC_ID}/publish`, { method: "POST", headers: AUTH_HEADER });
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
