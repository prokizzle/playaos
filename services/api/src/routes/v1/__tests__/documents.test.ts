import { beforeEach, describe, expect, it, vi } from "vitest";

import * as fixtures from "./hidden-event-fixtures";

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
const listMemberEventsMock = vi.fn();
const resolveEventScopeMock = vi.fn();
const getActiveYearMock = vi.fn();
const management = vi.hoisted(() => ({
  source: vi.fn(),
  signature: vi.fn(),
  sections: vi.fn(),
  save: vi.fn(),
  page: vi.fn(),
  upload: vi.fn(),
  eventCounts: vi.fn(),
  deleteSignature: vi.fn(),
  render: vi.fn(),
}));
// Archived-event checks on id-keyed writes (ADR-128/132): the event lookup and the signature row.
const writable = vi.hoisted(() => ({ assert: vi.fn(), findSignature: vi.fn(), findSignatures: vi.fn() }));
vi.mock("@playa-os/portal-data/org/event-writable", () => ({
  assertEventWritable: writable.assert,
  // The multi-event check defers to the single-event mock per id, so one archive stub drives both.
  assertEventsWritable: async (executor: unknown, orgId: string, ids: (string | null)[]) => {
    for (const id of ids) if (id) await writable.assert(executor, orgId, id);
  },
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { documentSignatures: { findFirst: writable.findSignature, findMany: writable.findSignatures } } },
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
    listMemberEvents: listMemberEventsMock,
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
  };
});

vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const signMemberDocumentMock = vi.fn();
const signContractDocumentMock = vi.fn();
const getMemberDocumentDownloadUrlMock = vi.fn();
vi.mock("@playa-os/portal-data/documents/contract-signing", () => ({
  signContractDocument: (...args: unknown[]) => signContractDocumentMock(...args),
}));
vi.mock("@playa-os/portal-data/documents/member-signing", () => ({
  signMemberDocument: (...args: unknown[]) => signMemberDocumentMock(...args),
  getMemberDocumentDownloadUrl: (...args: unknown[]) => getMemberDocumentDownloadUrlMock(...args),
}));

// No-scope reads and writes use the configured active camp year, never the clock (ADR-132).
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: getActiveYearMock }));
// The REST create goes through the in-transaction checked writer (playa-0i3qp.11.2.43); its lock
// order is pinned in portal-data. Here it stands in for the db insert.
vi.mock("@playa-os/portal-data/documents/create-checked", () => ({
  createDocumentChecked: (...args: unknown[]) => createDocumentMock(...args),
}));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: resolveEventScopeMock,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/portal-data/documents/admin", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/portal-data/documents/admin")>(
    "@playa-os/portal-data/documents/admin",
  )),
  sourceDocumentDownloadUrl: management.source,
  countEventDocumentSignatures: management.eventCounts,
  signatureDownloadUrl: management.signature,
  getContractSections: management.sections,
  saveContractSections: management.save,
  memberDocumentPage: management.page,
  createDocumentUploadUrl: management.upload,
  deleteDocumentSignature: management.deleteSignature,
  renderDocumentContract: management.render,
  deleteDocumentWithStorage: (orgId: string, id: string) => deleteDocumentMock(id, orgId),
}));
const { documentsRouter } = await import("../documents");
const { v1Router } = await import("../index");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asInactiveAdmin, MEMBER_HEADER } = await import("./member-token-helpers");
const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
const { DocumentOperationError } = await import("@playa-os/portal-data/documents/admin");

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
  getActiveYearMock.mockResolvedValue({ year: 2026 });
  resolveEventScopeMock
    .mockReset()
    .mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  listMemberEventsMock.mockResolvedValue([]);
  getDocumentByIdMock.mockResolvedValue(makeDoc());
  writable.assert.mockResolvedValue(undefined);
  writable.findSignature.mockResolvedValue(undefined);
  writable.findSignatures.mockReset().mockResolvedValue([]);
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
    expect(getPublishedDocumentByIdMock).toHaveBeenCalledWith(DOC_ID, ORG_ID, { hideDraftEvents: true });
  });

  // playa-0i3qp.11.138: a draft event's document is the unknown id's 404 for everyone but an active admin.
  it("hides draft-event documents from a member, and shows them to an active admin", async () => {
    getPublishedDocumentByIdMock.mockResolvedValue(makeDoc({ publishedAt: "2026-06-10T12:00:00.000Z" }));
    asMember("member");
    await documentsRouter.request(`/members/documents/${DOC_ID}`, { headers: { ...AUTH_HEADER, ...MEMBER_HEADER } });
    expect(getPublishedDocumentByIdMock).toHaveBeenLastCalledWith(DOC_ID, ORG_ID, { hideDraftEvents: true });

    asInactiveAdmin();
    await documentsRouter.request(`/members/documents/${DOC_ID}`, { headers: { ...AUTH_HEADER, ...MEMBER_HEADER } });
    expect(getPublishedDocumentByIdMock).toHaveBeenLastCalledWith(DOC_ID, ORG_ID, { hideDraftEvents: true });

    asAdmin();
    const res = await documentsRouter.request(`/members/documents/${DOC_ID}`, {
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
    });
    expect(res.status).toBe(200);
    expect(getPublishedDocumentByIdMock).toHaveBeenLastCalledWith(DOC_ID, ORG_ID, { hideDraftEvents: false });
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
    expect(getPublishedDocumentByIdMock).toHaveBeenCalledWith(DOC_ID, ORG_ID, { hideDraftEvents: true });
  });
});

const { asMember, asPendingAdmin } = await import("./member-token-helpers");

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
    // No scope sent: the annual path, as for every id-keyed write (ADR-132).
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(signMemberDocumentMock).toHaveBeenCalledWith(expect.objectContaining({ renderedEventId: null }));
  });

  describe("request event scope (playa-0i3qp.11.55)", () => {
    const SIGN_EVENT = "99999999-9999-4999-8999-999999999999";
    const signEvent = {
      id: SIGN_EVENT,
      name: "Regional",
      slug: "regional",
      startDate: "2027-03-01",
      endDate: null,
      status: "published",
    };
    const sign = (body: Record<string, unknown>) =>
      documentsRouter.request(`/members/documents/${DOC_ID}/sign`, {
        method: "POST",
        headers: { ...AUTH_HEADER, ...asMember() },
        body: JSON.stringify(body),
      });

    it("signs for the request's event when eventId is sent", async () => {
      resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event: signEvent });
      signMemberDocumentMock.mockResolvedValue({
        ok: true,
        value: { id: "sig-2", signedAt: "2027-03-01T00:00:00.000Z", signedPdfPath: null },
      });
      const res = await sign({ eventId: SIGN_EVENT });
      expect(res.status).toBe(200);
      expect(signMemberDocumentMock).toHaveBeenCalledWith(expect.objectContaining({ renderedEventId: SIGN_EVENT }));
    });

    it("passes the request's event to strict signing too (#2358 review)", async () => {
      resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event: signEvent });
      signContractDocumentMock.mockResolvedValue({
        ok: true,
        value: { id: "sig-4", signedAt: "2027-03-01T00:00:00.000Z", signedPdfPath: "p.pdf" },
      });
      const res = await sign({ eventId: SIGN_EVENT, strict: true });
      expect(res.status).toBe(200);
      expect(signContractDocumentMock).toHaveBeenCalledWith(expect.objectContaining({ renderedEventId: SIGN_EVENT }));
      expect(signMemberDocumentMock).not.toHaveBeenCalled();
    });

    it("signs on the annual path for a year with no event", async () => {
      signMemberDocumentMock.mockResolvedValue({
        ok: true,
        value: { id: "sig-3", signedAt: "2026-01-01T00:00:00.000Z", signedPdfPath: null },
      });
      expect((await sign({ year: 2026 })).status).toBe(200);
      expect(signMemberDocumentMock).toHaveBeenCalledWith(expect.objectContaining({ renderedEventId: null }));
    });

    it("returns 409 EVENT_REQUIRED for an ambiguous year, signing nothing", async () => {
      resolveEventScopeMock.mockResolvedValue({
        status: "event_required",
        year: 2027,
        candidates: [signEvent, { ...signEvent, id: "77777777-7777-4777-8777-777777777777", slug: "regional-2" }],
      });
      const res = await sign({ year: 2027 });
      expect(res.status).toBe(409);
      expect(((await res.json()) as { code: string }).code).toBe("EVENT_REQUIRED");
      expect(signMemberDocumentMock).not.toHaveBeenCalled();
    });

    it("returns 404 for an event outside the organization, signing nothing", async () => {
      resolveEventScopeMock.mockResolvedValue({ status: "event_not_found", eventId: SIGN_EVENT });
      expect((await sign({ eventId: SIGN_EVENT })).status).toBe(404);
      expect(signMemberDocumentMock).not.toHaveBeenCalled();
    });

    it.each([
      ["eventId", { eventId: "not-a-uuid" }],
      ["year", { year: 1 }],
    ])("answers a bad %s with the validation envelope, signing nothing (#2358 review)", async (field, body) => {
      const res = await sign(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        code: "VALIDATION",
        details: { fields: { [field]: expect.any(String) } },
      });
      expect(signMemberDocumentMock).not.toHaveBeenCalled();
    });

    it("returns 400 when the member has no application to the event", async () => {
      resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event: signEvent });
      signMemberDocumentMock.mockResolvedValue({
        ok: false,
        code: "validation",
        error: "Apply to this event before signing its waiver",
      });
      expect((await sign({ eventId: SIGN_EVENT })).status).toBe(400);
    });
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

  it("returns the helper's conflict message, so a changed application reads as retry, not already signed", async () => {
    const error = "The application changed while the document was being signed. Try again.";
    signMemberDocumentMock.mockResolvedValue({ ok: false, code: "conflict", error });
    const res = await documentsRouter.request(`/members/documents/${DOC_ID}/sign`, {
      method: "POST",
      headers: { ...AUTH_HEADER, ...asMember() },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(409);
    expect(JSON.stringify(await res.json())).toContain(error);
  });

  it("returns 403 EVENT_READ_ONLY when the document's event is archived", async () => {
    signMemberDocumentMock.mockRejectedValue(new EventReadOnlyError("88888888-8888-4888-8888-888888888888"));
    const res = await documentsRouter.request(`/members/documents/${DOC_ID}/sign`, {
      method: "POST",
      headers: { ...AUTH_HEADER, ...asMember() },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ code: "EVENT_READ_ONLY" });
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

  it("passes no scope for a legacy download with no params (#2358 review)", async () => {
    getMemberDocumentDownloadUrlMock.mockResolvedValue({ ok: true, value: { url: "https://signed", signed: true } });
    await documentsRouter.request(`/members/documents/${DOC_ID}/download-url`, {
      headers: { ...AUTH_HEADER, ...asMember() },
    });
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    // A legacy call with no scope: undefined, so the loader keeps any signed copy.
    expect(getMemberDocumentDownloadUrlMock.mock.calls[0][0]).toHaveProperty("renderedEventId", undefined);
  });

  it("downloads the copy for the request's event when eventId is sent (#2358 review)", async () => {
    const DOWNLOAD_EVENT = "99999999-9999-4999-8999-999999999999";
    resolveEventScopeMock.mockResolvedValueOnce({
      status: "event",
      event: {
        id: DOWNLOAD_EVENT,
        name: "Regional",
        slug: "regional",
        startDate: "2027-03-01",
        endDate: null,
        status: "published",
      },
    });
    getMemberDocumentDownloadUrlMock.mockResolvedValue({ ok: true, value: { url: "https://signed", signed: true } });
    const res = await documentsRouter.request(`/members/documents/${DOC_ID}/download-url?eventId=${DOWNLOAD_EVENT}`, {
      headers: { ...AUTH_HEADER, ...asMember() },
    });
    expect(res.status).toBe(200);
    expect(getMemberDocumentDownloadUrlMock).toHaveBeenCalledWith(
      expect.objectContaining({ renderedEventId: DOWNLOAD_EVENT }),
    );
  });

  it("selects strictly on the annual path when a year with no event is sent (#2358 review)", async () => {
    getMemberDocumentDownloadUrlMock.mockResolvedValue({ ok: true, value: { url: "https://src", signed: false } });
    const res = await documentsRouter.request(`/members/documents/${DOC_ID}/download-url?year=2026`, {
      headers: { ...AUTH_HEADER, ...asMember() },
    });
    expect(res.status).toBe(200);
    expect(getMemberDocumentDownloadUrlMock).toHaveBeenCalledWith(expect.objectContaining({ renderedEventId: null }));
  });

  it("answers a bad download eventId with the validation envelope (#2358 review)", async () => {
    const res = await documentsRouter.request(`/members/documents/${DOC_ID}/download-url?eventId=nope`, {
      headers: { ...AUTH_HEADER, ...asMember() },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: "VALIDATION",
      details: { fields: { eventId: expect.any(String) } },
    });
    expect(getMemberDocumentDownloadUrlMock).not.toHaveBeenCalled();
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
  it("answers a document with no event or year to render in with 400, keeping the message", async () => {
    const { ValidationError } = await import("@playa-os/portal-infra/errors");
    const { DOCUMENT_SCOPE_MISSING } = await import("@playa-os/portal-data/waivers/document-scope");
    management.render.mockRejectedValueOnce(new ValidationError(DOCUMENT_SCOPE_MISSING));
    const res = await documentsRouter.request(`/documents/${DOC_ID}/render`, {
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
    });
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain(DOCUMENT_SCOPE_MISSING);
    expect(management.render).toHaveBeenCalledWith(ORG_ID, DOC_ID);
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
      // The member's own event access bounds which source files they may download.
      profileId: expect.any(String),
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
  it("answers 404 when the member's participation does not cover the source file (playa-0i3qp.11.2.68)", async () => {
    asMember("member");
    const { DocumentOperationError } = await import("@playa-os/portal-data/documents/admin");
    management.source.mockRejectedValueOnce(new DocumentOperationError("not_found", "Document not found"));
    const res = await documentsRouter.request("/documents/source-download-url", {
      method: "POST",
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
      body: JSON.stringify({ filePath: "past-event.pdf" }),
    });
    expect(res.status).toBe(404);
    expect(management.source).toHaveBeenCalledWith(
      expect.objectContaining({ filePath: "past-event.pdf", admin: false, profileId: expect.any(String) }),
    );
  });
  it("routes member page before document-id matching and scopes own signatures", async () => {
    asMember("member");
    management.page.mockResolvedValue({ defaultLegalName: "Name", documents: [], pastYearGroups: [] });
    const res = await documentsRouter.request("/members/documents/page?year=2027", {
      headers: { ...AUTH_HEADER, ...MEMBER_HEADER },
    });
    expect(res.status).toBe(200);
    expect(management.page).toHaveBeenCalledWith(ORG_ID, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", 2027, undefined, {
      readableEventIds: [],
    });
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

describe("documents with an event scope (ADR-132)", () => {
  const EVENT = "66666666-6666-4666-8666-666666666666";
  const MEMBER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const event = {
    id: EVENT,
    name: "Regional",
    slug: "regional",
    startDate: "2027-03-01",
    endDate: null,
    status: "published",
  };
  const headers = { ...AUTH_HEADER, ...MEMBER_HEADER };
  const create = (payload: Record<string, unknown>) =>
    documentsRouter.request("/documents", {
      method: "POST",
      headers,
      body: JSON.stringify({ title: "Waiver", type: "waiver", ...payload }),
    });

  it("lists every document when neither eventId nor year is sent", async () => {
    listDocumentsMock.mockResolvedValue([]);
    countDocumentSignaturesMock.mockResolvedValue([]);
    await documentsRouter.request("/documents", { headers });
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(listDocumentsMock).toHaveBeenCalledWith(ORG_ID, { documentType: undefined, year: undefined });
  });

  it("lists only an explicit event's documents and labels them", async () => {
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event });
    listDocumentsMock.mockResolvedValue([makeDoc({ eventId: EVENT })]);
    management.eventCounts.mockResolvedValue([{ documentId: DOC_ID, count: 1 }]);
    const res = await documentsRouter.request(`/documents?eventId=${EVENT}`, { headers });
    expect(res.status).toBe(200);
    // Signature counts are the event's own, not every event's signatures of a shared document.
    expect(management.eventCounts).toHaveBeenCalledWith(ORG_ID, EVENT, [DOC_ID]);
    expect(countDocumentSignaturesMock).not.toHaveBeenCalled();
    // The event's start year bounds the unscoped (legacy and shared) documents it also shows.
    expect(listDocumentsMock).toHaveBeenCalledWith(ORG_ID, { documentType: undefined, eventId: EVENT, year: 2027 });
    expect(((await res.json()) as Array<{ eventId: string }>)[0].eventId).toBe(EVENT);
  });

  it("resolves activeYear through the event rule", async () => {
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event });
    listDocumentsMock.mockResolvedValue([]);
    management.eventCounts.mockResolvedValue([]);
    await documentsRouter.request("/documents?activeYear=true", { headers });
    expect(resolveEventScopeMock).toHaveBeenCalledWith({ orgId: ORG_ID, year: 2026, eventId: undefined });
    // A matched year keeps that year's unscoped documents, so legacy documents do not disappear.
    expect(listDocumentsMock).toHaveBeenCalledWith(ORG_ID, { documentType: undefined, eventId: EVENT, year: 2026 });
  });

  it("answers activeYear with 400 when no camp year is configured", async () => {
    getActiveYearMock.mockResolvedValueOnce(null);
    const res = await documentsRouter.request("/documents?activeYear=true", { headers });
    expect(res.status).toBe(400);
    expect(listDocumentsMock).not.toHaveBeenCalled();
  });

  it("returns 409 EVENT_REQUIRED for an ambiguous year on list, create and member page", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_required", year: 2027, candidates: [event] });
    const list = await documentsRouter.request("/documents?year=2027", { headers });
    expect(list.status).toBe(409);
    expect(((await list.json()) as { code: string }).code).toBe("EVENT_REQUIRED");
    expect((await create({ year: 2027 })).status).toBe(409);
    expect((await documentsRouter.request("/members/documents/page?year=2027", { headers })).status).toBe(409);
    expect(listDocumentsMock).not.toHaveBeenCalled();
    expect(createDocumentMock).not.toHaveBeenCalled();
    expect(management.page).not.toHaveBeenCalled();
  });

  it("returns 404 for an event outside the organization", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT });
    expect((await documentsRouter.request(`/documents?eventId=${EVENT}`, { headers })).status).toBe(404);
    expect((await create({ eventId: EVENT })).status).toBe(404);
    expect(createDocumentMock).not.toHaveBeenCalled();
  });

  it("creates a document for an explicit event with the event's year", async () => {
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event });
    createDocumentMock.mockResolvedValue(makeDoc({ eventId: EVENT, year: 2027 }));
    const res = await create({ eventId: EVENT });
    expect(res.status).toBe(201);
    expect(createDocumentMock).toHaveBeenCalledWith(expect.objectContaining({ eventId: EVENT, year: 2027 }));
    expect(getActiveYearMock).not.toHaveBeenCalled();
  });

  it("creates an annual document for a year with no event", async () => {
    createDocumentMock.mockResolvedValue(makeDoc());
    await create({ year: 2026 });
    expect(createDocumentMock).toHaveBeenCalledWith(expect.objectContaining({ eventId: null, year: 2026 }));
  });

  it("answers an unscoped create with 400 when no camp year is configured", async () => {
    getActiveYearMock.mockResolvedValueOnce(null);
    const res = await create({});
    expect(res.status).toBe(400);
    expect(createDocumentMock).not.toHaveBeenCalled();
  });

  it("serves a member the page of a published event they take part in", async () => {
    asMember("member");
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event });
    listMemberEventsMock.mockResolvedValueOnce([{ id: EVENT }]);
    management.page.mockResolvedValue({ defaultLegalName: "Name", documents: [], pastYearGroups: [] });
    const res = await documentsRouter.request(`/members/documents/page?eventId=${EVENT}`, { headers });
    expect(res.status).toBe(200);
    expect(listMemberEventsMock).toHaveBeenCalledWith(ORG_ID, MEMBER_ID);
    expect(management.page).toHaveBeenCalledWith(ORG_ID, MEMBER_ID, 2027, EVENT, { readableEventIds: [EVENT] });
  });

  it("reads a not-yet-active admin's member page like a member's, with drafts hidden (playa-0i3qp.11.127)", async () => {
    asPendingAdmin(MEMBER_ID);
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event });
    listMemberEventsMock.mockResolvedValueOnce([{ id: EVENT }]);
    management.page.mockResolvedValue({ defaultLegalName: "Name", documents: [], pastYearGroups: [] });
    const res = await documentsRouter.request(`/members/documents/page?eventId=${EVENT}`, { headers });
    expect(res.status).toBe(200);
    expect(listMemberEventsMock).toHaveBeenCalledWith(ORG_ID, MEMBER_ID);
    expect(management.page).toHaveBeenCalledWith(ORG_ID, MEMBER_ID, 2027, EVENT, { readableEventIds: [EVENT] });
  });

  it("keeps the annual page for a member with no participation who sends no scope", async () => {
    asMember("member");
    // The active year's sole event is that year's camp year (#2487 review).
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event: { ...event, startDate: "2026-08-30" } });
    listMemberEventsMock.mockResolvedValueOnce([]);
    management.page.mockResolvedValue({ defaultLegalName: "Name", documents: [], pastYearGroups: [] });
    const res = await documentsRouter.request("/members/documents/page", { headers });
    expect(res.status).toBe(200);
    expect(resolveEventScopeMock).toHaveBeenCalledWith({ orgId: ORG_ID, year: 2026, eventId: undefined });
    // The annual fallback still hides documents of events the member does not take part in.
    expect(management.page).toHaveBeenCalledWith(ORG_ID, MEMBER_ID, 2026, undefined, { readableEventIds: [] });
  });

  it("keeps the annual page for a year-only request while the year's event is a draft", async () => {
    asMember("member");
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event });
    listMemberEventsMock.mockResolvedValueOnce([]);
    management.page.mockResolvedValue({ defaultLegalName: "Name", documents: [], pastYearGroups: [] });
    const res = await documentsRouter.request("/members/documents/page?year=2027", { headers });
    expect(res.status).toBe(200);
    expect(management.page).toHaveBeenCalledWith(ORG_ID, MEMBER_ID, 2027, undefined, { readableEventIds: [] });
  });

  it("serves a participating member the event page for a year-only request", async () => {
    asMember("member");
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event });
    listMemberEventsMock.mockResolvedValueOnce([{ id: EVENT }]);
    management.page.mockResolvedValue({ defaultLegalName: "Name", documents: [], pastYearGroups: [] });
    const res = await documentsRouter.request("/members/documents/page?year=2027", { headers });
    expect(res.status).toBe(200);
    expect(management.page).toHaveBeenCalledWith(ORG_ID, MEMBER_ID, 2027, EVENT, { readableEventIds: [EVENT] });
  });

  describe("year matching several events", () => {
    const candidate = (id: string) => ({
      id,
      name: id,
      slug: id,
      startDate: "2027-08-01",
      endDate: null,
      status: "published",
    });
    const OTHER = "00000000-0000-4000-8000-0000000000ee";
    const ambiguous = () =>
      resolveEventScopeMock.mockResolvedValueOnce({
        status: "event_required",
        year: 2027,
        candidates: [candidate(EVENT), candidate(OTHER)],
      });

    it("keeps the annual page for a member who takes part in none of the year's events", async () => {
      asMember("member");
      ambiguous();
      listMemberEventsMock.mockResolvedValueOnce([]);
      management.page.mockResolvedValue({ defaultLegalName: "Name", documents: [], pastYearGroups: [] });
      const res = await documentsRouter.request("/members/documents/page?year=2027", { headers });
      expect(res.status).toBe(200);
      expect(management.page).toHaveBeenCalledWith(ORG_ID, MEMBER_ID, 2027, undefined, { readableEventIds: [] });
      expect(await res.json()).toMatchObject({ eventId: null });
    });

    it("serves a member the one event of the year they take part in", async () => {
      asMember("member");
      ambiguous();
      listMemberEventsMock.mockResolvedValueOnce([{ id: EVENT }]);
      management.page.mockResolvedValue({ defaultLegalName: "Name", documents: [], pastYearGroups: [] });
      const res = await documentsRouter.request("/members/documents/page", { headers });
      expect(res.status).toBe(200);
      expect(management.page).toHaveBeenCalledWith(ORG_ID, MEMBER_ID, 2027, EVENT, { readableEventIds: [EVENT] });
      // The page names its event, so signing can carry it (#2364 review: unscoped gates() is 409 here).
      expect(await res.json()).toMatchObject({ eventId: EVENT });
    });

    it("answers 409 listing only the member's events when they take part in several", async () => {
      asMember("member");
      ambiguous();
      listMemberEventsMock.mockResolvedValueOnce([{ id: EVENT }, { id: OTHER }, { id: "unrelated" }]);
      const res = await documentsRouter.request("/members/documents/page?year=2027", { headers });
      expect(res.status).toBe(409);
      const body = (await res.json()) as { code: string; details: { candidates: { id: string }[] } };
      expect(body.code).toBe("EVENT_REQUIRED");
      expect(body.details.candidates.map((c) => c.id)).toEqual([EVENT, OTHER]);
      expect(management.page).not.toHaveBeenCalled();
    });

    it("keeps 409 for an admin", async () => {
      asMember("admin");
      ambiguous();
      const res = await documentsRouter.request("/members/documents/page?year=2027", { headers });
      expect(res.status).toBe(409);
      expect(listMemberEventsMock).not.toHaveBeenCalled();
    });
  });

  it("hides an event the member does not take part in, or a draft one", async () => {
    asMember("member");
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event });
    listMemberEventsMock.mockResolvedValueOnce([]);
    const res = await documentsRouter.request(`/members/documents/page?eventId=${EVENT}`, { headers });
    expect(res.status).toBe(404);
    expect(management.page).not.toHaveBeenCalled();
  });
});

describe("archived events are read-only on document writes (ADR-128/132)", () => {
  const EVENT = "77777777-7777-4777-8777-777777777777";
  const SIG_ID = "44444444-4444-4444-8444-444444444444";
  const event = {
    id: EVENT,
    name: "Regional",
    slug: "regional",
    startDate: "2027-03-01",
    endDate: null,
    status: "published",
  };
  const headers = { ...AUTH_HEADER, ...MEMBER_HEADER };
  const archiveEvent = () =>
    writable.assert.mockImplementation(async (_executor: unknown, _orgId: string, eventId: string | null) => {
      if (eventId === EVENT) throw new EventReadOnlyError(EVENT);
    });
  const expectReadOnly = async (res: Response) => {
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT } });
  };
  const idWrites = [
    {
      name: "PATCH /documents/{id}",
      send: () =>
        documentsRouter.request(`/documents/${DOC_ID}`, {
          method: "PATCH",
          headers,
          body: JSON.stringify({ title: "Renamed" }),
        }),
      write: updateDocumentMock,
      result: makeDoc({ eventId: EVENT, name: "Renamed" }),
    },
    {
      name: "DELETE /documents/{id}",
      send: () => documentsRouter.request(`/documents/${DOC_ID}`, { method: "DELETE", headers }),
      write: deleteDocumentMock,
      result: true,
    },
    {
      name: "POST /documents/{id}/publish",
      send: () => documentsRouter.request(`/documents/${DOC_ID}/publish`, { method: "POST", headers }),
      write: publishDocumentMock,
      result: makeDoc({ eventId: EVENT, publishedAt: "2027-03-01T00:00:00.000Z" }),
    },
    {
      name: "PUT /documents/{id}/sections",
      send: () =>
        documentsRouter.request(`/documents/${DOC_ID}/sections`, {
          method: "PUT",
          headers,
          body: JSON.stringify({ sections: [{ title: "Terms", bodyHtml: "<p>Terms</p>", sortOrder: 0 }] }),
        }),
      write: management.save,
      result: [],
    },
  ];

  it("refuses POST /documents for an archived event", async () => {
    // Arrange
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event: { ...event, status: "archived" } });
    // Act
    const res = await documentsRouter.request("/documents", {
      method: "POST",
      headers,
      body: JSON.stringify({ title: "Waiver", type: "waiver", eventId: EVENT }),
    });
    // Assert
    await expectReadOnly(res);
    expect(createDocumentMock).not.toHaveBeenCalled();
  });

  it("creates a document for a published event", async () => {
    // Arrange
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event: { ...event, status: "published" } });
    createDocumentMock.mockResolvedValue(makeDoc({ eventId: EVENT, year: 2027 }));
    // Act
    const res = await documentsRouter.request("/documents", {
      method: "POST",
      headers,
      body: JSON.stringify({ title: "Waiver", type: "waiver", eventId: EVENT }),
    });
    // Assert
    expect(res.status).toBe(201);
    expect(createDocumentMock).toHaveBeenCalledWith(expect.objectContaining({ eventId: EVENT }));
  });

  it("answers 404 NOT_FOUND, not 500, when the event is gone by the in-transaction check (playa-0i3qp.11.2.43)", async () => {
    // Arrange
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event: { ...event, status: "published" } });
    const { NotFoundError: DomainNotFoundError } = await import("@playa-os/portal-infra/errors/errors");
    createDocumentMock.mockRejectedValueOnce(new DomainNotFoundError("Event", EVENT));
    // Act
    const res = await documentsRouter.request("/documents", {
      method: "POST",
      headers,
      body: JSON.stringify({ title: "Waiver", type: "waiver", eventId: EVENT }),
    });
    // Assert
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: `Event not found: ${EVENT}`, code: "NOT_FOUND" });
  });

  for (const route of idWrites) {
    it(`refuses ${route.name} on an archived event's document before writing`, async () => {
      // Arrange
      getDocumentByIdMock.mockResolvedValue(makeDoc({ eventId: EVENT }));
      archiveEvent();
      // Act
      const res = await route.send();
      // Assert
      await expectReadOnly(res);
      expect(writable.assert).toHaveBeenCalledWith(expect.anything(), ORG_ID, EVENT);
      expect(route.write).not.toHaveBeenCalled();
    });

    it(`allows ${route.name} on a published event's document`, async () => {
      // Arrange
      getDocumentByIdMock.mockResolvedValue(makeDoc({ eventId: EVENT }));
      route.write.mockResolvedValue(route.result);
      // Act
      const res = await route.send();
      // Assert
      expect(res.status).toBe(200);
      expect(writable.assert).toHaveBeenCalledWith(expect.anything(), ORG_ID, EVENT);
      expect(route.write).toHaveBeenCalled();
    });
  }

  it("refuses DELETE /documents/{id} for a shared document that holds an archived event's signatures", async () => {
    // Arrange: the document itself is annual; one of its signatures belongs to the archived event.
    getDocumentByIdMock.mockResolvedValue(makeDoc({ eventId: null }));
    writable.findSignatures.mockResolvedValue([{ eventId: null }, { eventId: EVENT }]);
    archiveEvent();
    // Act
    const res = await documentsRouter.request(`/documents/${DOC_ID}`, { method: "DELETE", headers });
    // Assert
    await expectReadOnly(res);
    expect(deleteDocumentMock).not.toHaveBeenCalled();
  });

  it("deletes a shared document whose signatures are all annual", async () => {
    // Arrange
    getDocumentByIdMock.mockResolvedValue(makeDoc({ eventId: null }));
    writable.findSignatures.mockResolvedValue([{ eventId: null }]);
    deleteDocumentMock.mockResolvedValue(true);
    // Act
    const res = await documentsRouter.request(`/documents/${DOC_ID}`, { method: "DELETE", headers });
    // Assert
    expect(res.status).toBe(200);
    expect(writable.assert).not.toHaveBeenCalled();
  });

  it("refuses DELETE /documents/signatures/{id} when the signature's document is an archived event's", async () => {
    // Arrange
    writable.findSignature.mockResolvedValue({ documentId: DOC_ID, eventId: EVENT });
    getDocumentByIdMock.mockResolvedValue(makeDoc({ eventId: EVENT }));
    archiveEvent();
    // Act
    const res = await documentsRouter.request(`/documents/signatures/${SIG_ID}`, { method: "DELETE", headers });
    // Assert
    await expectReadOnly(res);
    expect(getDocumentByIdMock).toHaveBeenCalledWith(DOC_ID, ORG_ID);
    expect(management.deleteSignature).not.toHaveBeenCalled();
  });

  it("refuses DELETE /documents/signatures/{id} for an archived event's signature of a shared document", async () => {
    // Arrange
    writable.findSignature.mockResolvedValue({ documentId: DOC_ID, eventId: EVENT });
    getDocumentByIdMock.mockResolvedValue(makeDoc({ eventId: null }));
    archiveEvent();
    // Act
    const res = await documentsRouter.request(`/documents/signatures/${SIG_ID}`, { method: "DELETE", headers });
    // Assert
    await expectReadOnly(res);
    expect(management.deleteSignature).not.toHaveBeenCalled();
  });

  it("deletes a signature of a published event's document", async () => {
    // Arrange
    writable.findSignature.mockResolvedValue({ documentId: DOC_ID, eventId: EVENT });
    getDocumentByIdMock.mockResolvedValue(makeDoc({ eventId: EVENT }));
    management.deleteSignature.mockResolvedValue({ id: SIG_ID, deleted: true });
    // Act
    const res = await documentsRouter.request(`/documents/signatures/${SIG_ID}`, { method: "DELETE", headers });
    // Assert
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: SIG_ID, deleted: true });
    expect(management.deleteSignature).toHaveBeenCalledWith(ORG_ID, SIG_ID);
  });

  it("answers 404 for a missing signature without an event check", async () => {
    // Arrange
    management.deleteSignature.mockRejectedValue(new DocumentOperationError("not_found", "Signature not found"));
    // Act
    const res = await documentsRouter.request(`/documents/signatures/${SIG_ID}`, { method: "DELETE", headers });
    // Assert
    expect(res.status).toBe(404);
    expect(writable.assert).not.toHaveBeenCalled();
  });
});

describe("member document sign and download hide draft events from non-admins (ADR-128, playa-0i3qp.11.127)", () => {
  const EVENT = "99999999-9999-4999-8999-999999999999";
  const draft = {
    id: EVENT,
    name: "Regional",
    slug: "regional",
    startDate: "2027-03-01",
    endDate: null,
    status: "draft",
  };
  const sign = (member: Record<string, string>) =>
    documentsRouter.request(`/members/documents/${DOC_ID}/sign`, {
      method: "POST",
      headers: { ...AUTH_HEADER, ...member },
      body: JSON.stringify({ eventId: EVENT }),
    });
  const download = (member: Record<string, string>) =>
    documentsRouter.request(`/members/documents/${DOC_ID}/download-url?eventId=${EVENT}`, {
      headers: { ...AUTH_HEADER, ...member },
    });

  it.each([
    ["a member", () => asMember()],
    ["an admin who is not active yet", () => asPendingAdmin()],
  ])("answers %s's draft event like an unknown id, before the domain call", async (_label, as) => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: draft });
    const signed = await sign(as());
    expect(signed.status).toBe(404);
    expect(await signed.json()).toMatchObject({ code: "NOT_FOUND" });
    const downloaded = await download(as());
    expect(downloaded.status).toBe(404);
    expect(signMemberDocumentMock).not.toHaveBeenCalled();
    expect(signContractDocumentMock).not.toHaveBeenCalled();
    expect(getMemberDocumentDownloadUrlMock).not.toHaveBeenCalled();
  });

  it("still signs and downloads a draft event's copy for an active admin, with the admin exemption", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: draft });
    signMemberDocumentMock.mockResolvedValue({
      ok: true,
      value: { id: "sig-9", signedAt: "2027-03-01T00:00:00.000Z", signedPdfPath: null },
    });
    getMemberDocumentDownloadUrlMock.mockResolvedValue({ ok: true, value: { url: "https://signed", signed: true } });
    expect((await sign(asAdmin())).status).toBe(200);
    expect(signMemberDocumentMock).toHaveBeenCalledWith(
      expect.objectContaining({ admin: true, renderedEventId: EVENT }),
    );
    expect((await download(asAdmin())).status).toBe(200);
    expect(getMemberDocumentDownloadUrlMock).toHaveBeenCalledWith(
      expect.objectContaining({ admin: true, renderedEventId: EVENT }),
    );
  });
});

describe("GET /members/documents/page checks event visibility first (ADR-128, playa-0i3qp.11.127)", () => {
  it("answers a hidden draft, an unknown id, a mismatched year and an undated draft with one 404", async () => {
    resolveEventScopeMock.mockImplementation(fixtures.resolveHiddenEventFixture);
    const responses: Array<readonly [Response, string]> = [];
    for (const [, params, eventId] of fixtures.HIDDEN_EVENT_CASES) {
      const res = await documentsRouter.request(`/members/documents/page?${fixtures.caseQuery(params)}`, {
        headers: { ...AUTH_HEADER, ...asMember() },
      });
      responses.push([res, eventId]);
    }
    await fixtures.expectSameHiddenEvent404(responses);
    expect(management.page).not.toHaveBeenCalled();
  });
});
