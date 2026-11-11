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
// Real drizzle-orm with isNull spied, so a test can see the anonymous-only signature filter.
vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return { ...actual, eq: vi.fn(actual.eq), isNull: vi.fn(actual.isNull) };
});
vi.mock("@playa-os/db/schema", () => ({
  documents: {},
  // A named column, so a test can tell the anonymous-signature filter from the waiver scope's own isNull.
  documentSignatures: { userId: "documentSignatures.userId", eventId: "documentSignatures.eventId" },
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

// The scope: the configured camp year, resolved as the application submit resolves it.
const scopeMock = vi.hoisted(() => ({ configuredCampYear: vi.fn(), resolveApplicationScope: vi.fn() }));
vi.mock("../../../lib/event-scope", () => ({ configuredCampYear: scopeMock.configuredCampYear }));
vi.mock("@playa-os/portal-data/applications/application-scope", () => ({
  resolveApplicationScope: scopeMock.resolveApplicationScope,
  restrictApplicationScopeForApplicant: (resolution: unknown) => resolution,
}));

import { EventReadOnlyError } from "@playa-os/portal-infra/errors";

import { resetWaiverSigningTokenWarningForTests, signWaiverSigningToken } from "../../../lib/waiver-signing-token";
import { embedWaivers } from "../waivers";

function req(path: string, init?: RequestInit) {
  return embedWaivers.request(path, init);
}

// A year the server clock is not in: an org planning ahead (playa-0i3qp.11.3.20).
const CONFIGURED_YEAR = new Date().getFullYear() + 3;
const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const SIGNATURE_USER_ID = "documentSignatures.userId";

beforeEach(() => {
  vi.clearAllMocks();
  auth.fn.mockResolvedValue({ orgId: "org-1", profileId: null, ip: "1.2.3.4", error: null });
  scopeMock.configuredCampYear.mockResolvedValue(CONFIGURED_YEAR);
  scopeMock.resolveApplicationScope.mockResolvedValue({
    status: "resolved",
    year: CONFIGURED_YEAR,
    eventId: null,
    eventStatus: null,
  });
});

describe("GET /:orgId/active", () => {
  it("returns the active waiver for the org", async () => {
    dbMock.query.documents.findFirst.mockResolvedValue({
      id: "w1",
      version: 2,
      name: "Liability Waiver",
      year: CONFIGURED_YEAR,
      content: { title: "t", sections: [] },
    });

    const res = await req("/org-1/active");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: "w1", version: 2 });
  });

  it("reads the configured camp year's waiver, not the clock year's", async () => {
    dbMock.query.documents.findFirst.mockResolvedValue({ id: "w1", version: 1 });
    const res = await req("/org-1/active");
    expect(res.status).toBe(200);
    expect(scopeMock.resolveApplicationScope).toHaveBeenCalledWith("org-1", {
      year: CONFIGURED_YEAR,
      eventId: undefined,
    });
    const where = JSON.stringify(dbMock.query.documents.findFirst.mock.calls[0]?.[0]?.where?.queryChunks ?? []);
    expect(where).toContain(String(CONFIGURED_YEAR));
    expect(where).not.toContain(String(new Date().getFullYear()));
  });

  it("reads an event's waiver when event_id names one", async () => {
    scopeMock.resolveApplicationScope.mockResolvedValue({
      status: "resolved",
      year: CONFIGURED_YEAR,
      eventId: EVENT_ID,
      eventStatus: "published",
    });
    dbMock.query.documents.findFirst.mockResolvedValue({ id: "w-event", version: 1 });
    const res = await req(`/org-1/active?event_id=${EVENT_ID}`);
    expect(res.status).toBe(200);
    expect(scopeMock.resolveApplicationScope).toHaveBeenCalledWith("org-1", {
      year: CONFIGURED_YEAR,
      eventId: EVENT_ID,
    });
    expect(JSON.stringify(dbMock.query.documents.findFirst.mock.calls[0]?.[0]?.where?.queryChunks ?? [])).toContain(
      EVENT_ID,
    );
  });

  it("is 503 with no configured camp year and reads no waiver", async () => {
    scopeMock.configuredCampYear.mockResolvedValue(null);
    const res = await req("/org-1/active");
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("camp_year_unavailable");
    expect(dbMock.query.documents.findFirst).not.toHaveBeenCalled();
  });

  it("is 404 for a hidden or foreign event", async () => {
    scopeMock.resolveApplicationScope.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });
    const res = await req(`/org-1/active?event_id=${EVENT_ID}`);
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("event_not_found");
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

// Status and PDF reads need the same proof of the application as signing (playa-0i3qp.11.75).
const APP = "22222222-2222-2222-2222-222222222222";
const OTHER_APP = "33333333-3333-3333-3333-333333333333";
const SECRET = "test-only-embed-signing-secret";

function asMember(profileId: string) {
  auth.fn.mockResolvedValue({ orgId: "org-1", profileId, ip: "1.2.3.4", error: null });
}

function withToken(token: string | null) {
  return token ? { headers: { "X-Signing-Token": token } } : undefined;
}

async function expectDenied(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  const json = await res.json();
  expect(json.code).toBe(code);
  expect(json).not.toHaveProperty("signatureId");
  expect(json).not.toHaveProperty("url");
}

function expiredToken(applicationId: string): string {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-11-10T00:00:00Z"));
  const token = signWaiverSigningToken("org-1", applicationId) as string;
  vi.setSystemTime(new Date("2026-11-11T00:00:01Z"));
  return token;
}

describe("GET /:orgId/status", () => {
  beforeEach(() => {
    vi.stubEnv("EMBED_SIGNING_SECRET", SECRET);
    resetWaiverSigningTokenWarningForTests();
    dbMock.query.documents.findFirst.mockResolvedValue({ id: "w1", version: 3 });
    dbMock.query.applications.findFirst.mockResolvedValue({ userId: "member-1" });
    dbMock.query.documentSignatures.findFirst.mockResolvedValue({ id: "sig-1", signedAt: "2026-06-01T00:00:00Z" });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  const status = (token: string | null, query = `?applicationId=${APP}`) =>
    req(`/org-1/status${query}`, withToken(token));

  it("reports signed=true with signedAt for an anonymous caller with the application's token", async () => {
    const res = await status(signWaiverSigningToken("org-1", APP));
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
    const res = await status(signWaiverSigningToken("org-1", APP));
    expect(await res.json()).toMatchObject({ signed: false, signatureId: null, signedAt: null });
  });

  it("200s a member reading their own application", async () => {
    asMember("member-1");
    const res = await status(null);
    expect(res.status).toBe(200);
    expect((await res.json()).signatureId).toBe("sig-1");
  });

  it("200s a member with no applicationId, anchored on their own profile", async () => {
    asMember("member-1");
    const res = await status(null, "");
    expect(res.status).toBe(200);
    expect(dbMock.query.applications.findFirst).not.toHaveBeenCalled();
  });

  it("403s a member reading another member's application, with no signature lookup", async () => {
    asMember("member-2");
    await expectDenied(await status(null), 403, "forbidden");
    expect(dbMock.query.documentSignatures.findFirst).not.toHaveBeenCalled();
  });

  it("403s a member naming an application outside the org, the same as another member's", async () => {
    asMember("member-1");
    dbMock.query.applications.findFirst.mockResolvedValue(undefined);
    await expectDenied(await status(null), 403, "forbidden");
    expect(dbMock.query.documentSignatures.findFirst).not.toHaveBeenCalled();
  });

  it("401s an anonymous caller with no token, before any lookup", async () => {
    await expectDenied(await status(null), 401, "signing_token_required");
    expect(dbMock.query.documents.findFirst).not.toHaveBeenCalled();
    expect(dbMock.query.documentSignatures.findFirst).not.toHaveBeenCalled();
  });

  it("401s an anonymous caller with no applicationId", async () => {
    await expectDenied(await status(signWaiverSigningToken("org-1", APP), ""), 401, "signing_token_required");
  });

  it("401s an anonymous caller whose token names another application", async () => {
    await expectDenied(await status(signWaiverSigningToken("org-1", OTHER_APP)), 401, "signing_token_required");
    expect(dbMock.query.documentSignatures.findFirst).not.toHaveBeenCalled();
  });

  it("401s an anonymous caller whose token has expired", async () => {
    await expectDenied(await status(expiredToken(APP)), 401, "signing_token_required");
  });

  it("401s an anonymous caller when EMBED_SIGNING_SECRET is unset, even with a once-valid token", async () => {
    const token = signWaiverSigningToken("org-1", APP);
    vi.stubEnv("EMBED_SIGNING_SECRET", "");
    await expectDenied(await status(token), 401, "signing_token_required");
    expect(dbMock.query.documents.findFirst).not.toHaveBeenCalled();
  });

  it("401s an anonymous caller holding another org's token for the same application", async () => {
    await expectDenied(await status(signWaiverSigningToken("org-2", APP)), 401, "signing_token_required");
  });

  it("anchors an anonymous read on anonymous signatures only, never a member's Bearer signature", async () => {
    const { isNull } = await import("drizzle-orm");
    const res = await status(signWaiverSigningToken("org-1", APP));
    expect(res.status).toBe(200);
    expect(vi.mocked(isNull).mock.calls.filter(([column]) => (column as unknown) === SIGNATURE_USER_ID)).toHaveLength(
      1,
    );
  });

  it("reads the configured camp year's waiver status, and only after the caller is authorized", async () => {
    const res = await status(signWaiverSigningToken("org-1", APP));
    expect(res.status).toBe(200);
    expect(scopeMock.resolveApplicationScope).toHaveBeenCalledWith("org-1", {
      year: CONFIGURED_YEAR,
      eventId: undefined,
    });
    vi.clearAllMocks();
    await status(null);
    expect(scopeMock.configuredCampYear).not.toHaveBeenCalled();
  });

  it("does not let a signature for one event answer for another event sharing the fallback waiver", async () => {
    const EVENT_A = "aaaaaaaa-0000-4000-8000-00000000000a";
    const EVENT_B = "bbbbbbbb-0000-4000-8000-00000000000b";
    asMember("member-1");
    // Neither event has its own waiver: both fall back to the year's event-less one.
    dbMock.query.documents.findFirst.mockResolvedValue({ id: "w-annual", version: 1 });
    const { eq } = await import("drizzle-orm");
    // The member signed only for event A. Answer like the database: match the event the query binds.
    dbMock.query.documentSignatures.findFirst.mockImplementation(async () => {
      const bound = vi
        .mocked(eq)
        .mock.calls.filter(([column]) => (column as unknown) === "documentSignatures.eventId")
        .map(([, value]) => value);
      return bound.at(-1) === EVENT_A ? { id: "sig-a", signedAt: "2026-06-01T00:00:00Z" } : undefined;
    });
    const read = async (eventId: string) => {
      vi.mocked(eq).mockClear();
      scopeMock.resolveApplicationScope.mockResolvedValue({
        status: "resolved",
        year: CONFIGURED_YEAR,
        eventId,
        eventStatus: "published",
      });
      return (await status(null, `?event_id=${eventId}`)).json();
    };

    expect(await read(EVENT_A)).toMatchObject({ signed: true, signatureId: "sig-a" });
    expect(await read(EVENT_B)).toMatchObject({ signed: false, signatureId: null });
  });

  it("reads the annual path's signature without an event filter", async () => {
    asMember("member-1");
    const { eq } = await import("drizzle-orm");
    await status(null, "");
    expect(vi.mocked(eq)).not.toHaveBeenCalledWith("documentSignatures.eventId", expect.anything());
  });

  it("does not filter a member's read to anonymous signatures", async () => {
    asMember("member-1");
    const { isNull } = await import("drizzle-orm");
    await status(null);
    expect(vi.mocked(isNull)).not.toHaveBeenCalledWith(SIGNATURE_USER_ID);
  });

  it("ignores a token passed in the query string", async () => {
    const token = signWaiverSigningToken("org-1", APP) as string;
    await expectDenied(
      await status(null, `?applicationId=${APP}&signingToken=${encodeURIComponent(token)}`),
      401,
      "signing_token_required",
    );
  });

  it("404s when there is no active waiver", async () => {
    dbMock.query.documents.findFirst.mockResolvedValue(undefined);
    const res = await status(signWaiverSigningToken("org-1", APP));
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("no_active_waiver");
  });
});

describe("GET /:orgId/signatures/:signatureId/pdf", () => {
  const signature = (extra: Record<string, unknown> = {}) => ({
    id: "sig-1",
    userId: null,
    applicationId: APP,
    signedPdfPath: "org-1/w/sig-1.pdf",
    ...extra,
  });

  beforeEach(async () => {
    vi.stubEnv("EMBED_SIGNING_SECRET", SECRET);
    resetWaiverSigningTokenWarningForTests();
    dbMock.query.documentSignatures.findFirst.mockResolvedValue(signature());
    dbMock.query.applications.findFirst.mockResolvedValue({ userId: "member-1" });
    const { getSignedDownloadUrl } = await import("@playa-os/portal-infra/storage/client");
    vi.mocked(getSignedDownloadUrl).mockResolvedValue("https://signed.example/url");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  const pdf = (token: string | null, query = `?applicationId=${APP}`) =>
    req(`/org-1/signatures/sig-1/pdf${query}`, withToken(token));

  async function expectNoUrl(res: Response, status: number, code: string) {
    await expectDenied(res, status, code);
    const { getSignedDownloadUrl } = await import("@playa-os/portal-infra/storage/client");
    expect(getSignedDownloadUrl).not.toHaveBeenCalled();
  }

  it("returns a signed url to an anonymous caller with the application's token", async () => {
    const res = await pdf(signWaiverSigningToken("org-1", APP));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://signed.example/url" });
  });

  it("returns a signed url to the member who signed it", async () => {
    asMember("member-1");
    dbMock.query.documentSignatures.findFirst.mockResolvedValue(signature({ userId: "member-1" }));
    const res = await pdf(null, "");
    expect(res.status).toBe(200);
    expect(dbMock.query.applications.findFirst).not.toHaveBeenCalled();
  });

  it("returns a signed url to the member who owns the signature's application", async () => {
    asMember("member-1");
    const res = await pdf(null, "");
    expect(res.status).toBe(200);
  });

  it("403s another member, even when they name the signature's applicationId", async () => {
    asMember("member-2");
    await expectNoUrl(await pdf(null), 403, "forbidden");
  });

  it("checks the signature's application, not the member's applicationId query", async () => {
    // member-1 names an application they own, but the signature sits on another member's.
    asMember("member-1");
    dbMock.query.documentSignatures.findFirst.mockResolvedValue(signature({ applicationId: OTHER_APP }));
    dbMock.query.applications.findFirst.mockReset().mockResolvedValueOnce({ userId: "member-2" });
    await expectNoUrl(await pdf(null, `?applicationId=${APP}`), 403, "forbidden");
    expect(dbMock.query.applications.findFirst).toHaveBeenCalledTimes(1);
  });

  it("403s a member for another member's signature with no application", async () => {
    asMember("member-1");
    dbMock.query.documentSignatures.findFirst.mockResolvedValue(signature({ userId: "member-2", applicationId: null }));
    await expectNoUrl(await pdf(null, ""), 403, "forbidden");
    expect(dbMock.query.applications.findFirst).not.toHaveBeenCalled();
  });

  it("403s a token holder for a member's Bearer signature on the token's application", async () => {
    // The submit can issue a token for an existing applicant's draft; it must not read their signature.
    dbMock.query.documentSignatures.findFirst.mockResolvedValue(signature({ userId: "member-1" }));
    await expectNoUrl(await pdf(signWaiverSigningToken("org-1", APP)), 403, "forbidden");
  });

  it("401s an anonymous caller with a token but no applicationId", async () => {
    await expectNoUrl(await pdf(signWaiverSigningToken("org-1", APP), ""), 401, "signing_token_required");
    expect(dbMock.query.documentSignatures.findFirst).not.toHaveBeenCalled();
  });

  it("401s an anonymous caller holding another org's token", async () => {
    await expectNoUrl(await pdf(signWaiverSigningToken("org-2", APP)), 401, "signing_token_required");
  });

  it("401s an anonymous caller when EMBED_SIGNING_SECRET is unset, even with a once-valid token", async () => {
    const token = signWaiverSigningToken("org-1", APP);
    vi.stubEnv("EMBED_SIGNING_SECRET", "");
    await expectNoUrl(await pdf(token), 401, "signing_token_required");
    expect(dbMock.query.documentSignatures.findFirst).not.toHaveBeenCalled();
  });

  it("401s an anonymous caller with no token, before any lookup", async () => {
    await expectNoUrl(await pdf(null), 401, "signing_token_required");
    expect(dbMock.query.documentSignatures.findFirst).not.toHaveBeenCalled();
  });

  it("401s an anonymous caller whose token names another application", async () => {
    await expectNoUrl(await pdf(signWaiverSigningToken("org-1", OTHER_APP)), 401, "signing_token_required");
    expect(dbMock.query.documentSignatures.findFirst).not.toHaveBeenCalled();
  });

  it("403s an anonymous caller whose valid token is for a different application than the signature's", async () => {
    dbMock.query.documentSignatures.findFirst.mockResolvedValue(signature({ applicationId: OTHER_APP }));
    await expectNoUrl(await pdf(signWaiverSigningToken("org-1", APP)), 403, "forbidden");
  });

  it("401s an anonymous caller whose token has expired", async () => {
    await expectNoUrl(await pdf(expiredToken(APP)), 401, "signing_token_required");
  });

  it("403s a missing signature exactly as it 403s someone else's (no enumeration)", async () => {
    dbMock.query.documentSignatures.findFirst.mockResolvedValue(undefined);
    await expectNoUrl(await pdf(signWaiverSigningToken("org-1", APP)), 403, "forbidden");
  });

  it("404s with pdf_not_ready when no PDF path is stored", async () => {
    dbMock.query.documentSignatures.findFirst.mockResolvedValue(signature({ signedPdfPath: null }));
    const res = await pdf(signWaiverSigningToken("org-1", APP));
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("pdf_not_ready");
  });
});
