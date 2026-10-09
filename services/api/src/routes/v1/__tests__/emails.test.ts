import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listEmailTemplatesMock = vi.fn();
const renderEmailTemplatePreviewMock = vi.fn();
const listEmailRetriesMock = vi.fn();
const countEmailRetriesByStatusMock = vi.fn();

const EMAIL_RETRY_STATUSES = [
  "pending",
  "in_progress",
  "delivered",
  "soft_bounced",
  "hard_bounced",
  "complained",
  "suppressed",
  "dead",
];

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
  };
});

vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

vi.mock("@playa-os/portal-data/email/templates-admin", () => ({
  listEmailTemplates: listEmailTemplatesMock,
  renderEmailTemplatePreview: renderEmailTemplatePreviewMock,
}));

vi.mock("@playa-os/portal-data/email/retries-admin", () => ({
  EMAIL_RETRY_STATUSES,
  listEmailRetries: listEmailRetriesMock,
  countEmailRetriesByStatus: countEmailRetriesByStatusMock,
}));

const { emailsRouter } = await import("../emails");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER } = await import("./member-token-helpers");

emailsRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const AUTH_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["emails:read", "emails:write"],
    plan: "free",
  });
  listEmailTemplatesMock.mockReturnValue([]);
  renderEmailTemplatePreviewMock.mockResolvedValue("<html></html>");
  listEmailRetriesMock.mockResolvedValue([]);
  countEmailRetriesByStatusMock.mockResolvedValue([]);
});

describe("GET /email/templates", () => {
  it("returns the registry", async () => {
    listEmailTemplatesMock.mockReturnValue([
      {
        id: "broadcast",
        name: "Broadcast Message",
        description: "Custom announcement",
        category: "Communication",
        codeOnly: false,
      },
    ]);
    const res = await emailsRouter.request("/email/templates", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ id: string }> };
    expect(body.data[0].id).toBe("broadcast");
  });

  it("returns 403 for a non-admin member", async () => {
    const res = await emailsRouter.request("/email/templates", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(res.status).toBe(403);
  });

  it("returns 403 when the key lacks emails:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: ["emails:write"], plan: "free" });
    const res = await emailsRouter.request("/email/templates", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });

  it("returns 401 without a member token", async () => {
    const res = await emailsRouter.request("/email/templates", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
  });
});

describe("POST /email/templates/{id}/preview", () => {
  it("returns rendered HTML", async () => {
    renderEmailTemplatePreviewMock.mockResolvedValue("<html>hi</html>");
    const res = await emailsRouter.request("/email/templates/broadcast/preview", {
      method: "POST",
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { html: string }).html).toBe("<html>hi</html>");
  });

  it("returns 404 for an unknown template", async () => {
    renderEmailTemplatePreviewMock.mockResolvedValue(null);
    const res = await emailsRouter.request("/email/templates/nope/preview", { method: "POST", headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});

describe("GET /email/retries", () => {
  it("returns rows + counts and passes split statuses", async () => {
    listEmailRetriesMock.mockResolvedValue([{ id: "r1", status: "pending" }]);
    countEmailRetriesByStatusMock.mockResolvedValue([{ status: "pending", total: 1 }]);
    const res = await emailsRouter.request("/email/retries?status=pending,soft_bounced&recipient=a@b.c&limit=10", {
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: unknown[]; counts: unknown[] };
    expect(body.data).toHaveLength(1);
    expect(body.counts).toHaveLength(1);
    expect(listEmailRetriesMock).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG, statuses: ["pending", "soft_bounced"], recipient: "a@b.c", limit: 10 }),
    );
    // Counts ignore the status filter.
    expect(countEmailRetriesByStatusMock).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG, recipient: "a@b.c" }),
    );
  });

  it("returns 400 for an unknown status value", async () => {
    const res = await emailsRouter.request("/email/retries?status=pending,bogus", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
    expect(listEmailRetriesMock).not.toHaveBeenCalled();
  });

  it("treats an explicit empty status filter as match-none", async () => {
    await emailsRouter.request("/email/retries?status=", { headers: AUTH_HEADER });
    expect(listEmailRetriesMock).toHaveBeenCalledWith(expect.objectContaining({ statuses: [] }));
  });

  it("returns 400 for a non-ISO date bound", async () => {
    const res = await emailsRouter.request("/email/retries?from=last-week", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
  });
});
