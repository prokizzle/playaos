import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listApplicationAuditLogsMock = vi.fn();
const getApplicationAuditLogByIdMock = vi.fn();
const listEmailLogsMock = vi.fn();
const listWebhookLogsMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listApplicationAuditLogs: listApplicationAuditLogsMock,
    getApplicationAuditLogById: getApplicationAuditLogByIdMock,
    listEmailLogs: listEmailLogsMock,
    listWebhookLogs: listWebhookLogsMock,
  };
});

const { auditRouter } = await import("../audit");
const { errorHandler } = await import("../../../middleware/error-handler");

auditRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const LOG_ID = "33333333-3333-4333-8333-333333333333";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

function auditRow(overrides: Record<string, unknown> = {}) {
  return {
    id: LOG_ID,
    orgId: ORG,
    applicationId: "44444444-4444-4444-8444-444444444444",
    actorUserId: "55555555-5555-4555-8555-555555555555",
    action: "approved",
    details: { from: "pending" },
    createdAt: "2026-08-01T00:00:00.000Z",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["audit:read"],
    plan: "free",
  });
});

describe("GET /audit/application-logs", () => {
  it("lists application audit logs scoped to the key's org", async () => {
    listApplicationAuditLogsMock.mockResolvedValueOnce([auditRow()]);
    const res = await auditRouter.request("/audit/application-logs", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ action: string; orgId: string }> };
    expect(body.data[0].action).toBe("approved");
    expect(body.data[0].orgId).toBe(ORG);
    expect(listApplicationAuditLogsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ limit: 51, offset: 0 }));
  });

  it("returns 403 when the key lacks audit:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await auditRouter.request("/audit/application-logs", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listApplicationAuditLogsMock).not.toHaveBeenCalled();
  });
});

describe("GET /audit/application-logs/:id", () => {
  it("returns an audit log scoped to the key's org", async () => {
    getApplicationAuditLogByIdMock.mockResolvedValueOnce(auditRow());
    const res = await auditRouter.request(`/audit/application-logs/${LOG_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; orgId: string };
    expect(body.id).toBe(LOG_ID);
    expect(body.orgId).toBe(ORG);
    expect(getApplicationAuditLogByIdMock).toHaveBeenCalledWith(LOG_ID, ORG);
  });

  it("returns 404 when the log isn't in the org", async () => {
    getApplicationAuditLogByIdMock.mockResolvedValueOnce(undefined);
    const res = await auditRouter.request(`/audit/application-logs/${LOG_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});

describe("GET /audit/email-logs", () => {
  it("lists email logs scoped to the key's org", async () => {
    listEmailLogsMock.mockResolvedValueOnce([
      {
        id: LOG_ID,
        orgId: ORG,
        userId: "user-1",
        emailType: "member_approved",
        subject: "Welcome",
        status: "sent",
        sentAt: "2026-08-01T00:00:00.000Z",
        openedAt: null,
        clickedAt: null,
        profile: { name: "Ada Lovelace" },
      },
    ]);
    const res = await auditRouter.request("/audit/email-logs?emailType=member_approved", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listEmailLogsMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ emailType: "member_approved", limit: 51, offset: 0 }),
    );
    // The joined profile name flattens into `userName`; the join object is dropped.
    const body = (await res.json()) as { data: Array<{ userName: string | null; profile?: unknown }> };
    expect(body.data[0].userName).toBe("Ada Lovelace");
    expect(body.data[0].profile).toBeUndefined();
  });
});

describe("GET /audit/webhook-logs", () => {
  it("lists webhook logs without payloads, scoped to the key's org", async () => {
    listWebhookLogsMock.mockResolvedValueOnce([
      {
        id: LOG_ID,
        orgId: ORG,
        provider: "stripe",
        eventType: "invoice.paid",
        processingStatus: "processed",
        errorMessage: null,
        createdAt: "2026-08-01T00:00:00.000Z",
      },
    ]);
    const res = await auditRouter.request("/audit/webhook-logs?provider=stripe", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ provider: string; payload?: unknown }> };
    expect(body.data[0].provider).toBe("stripe");
    expect(body.data[0].payload).toBeUndefined();
    expect(listWebhookLogsMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ provider: "stripe", limit: 51, offset: 0 }),
    );
  });
});
