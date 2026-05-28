import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.hoisted(() => vi.fn());
const resolveOrgFromHost = vi.hoisted(() => vi.fn());
const getDefaultOrgId = vi.hoisted(() => vi.fn());
const verifyGivebutterSignature = vi.hoisted(() => vi.fn());
const processGivebutterPayment = vi.hoisted(() => vi.fn());
const processGivebutterTicket = vi.hoisted(() => vi.fn());

vi.mock("@/lib/drizzle", () => ({
  db: { query: { givebutterIntegrations: { findFirst: mockFindFirst } } },
}));
vi.mock("@/lib/org-context", () => ({ resolveOrgFromHost }));
vi.mock("@/lib/auth/clerk", () => ({ getDefaultOrgId }));
vi.mock("@/lib/webhooks/verify-signature", () => ({ verifyGivebutterSignature }));
vi.mock("@/lib/webhooks/givebutter", () => ({ processGivebutterPayment, processGivebutterTicket }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logInfo: vi.fn(), logWarning: vi.fn() }));

const ORG = { id: "org-1", slug: "brc" };
const txnBody = { event: "transaction.succeeded", data: { id: "t1" } };
const ticketBody = { event: "ticket.created", data: { id: "k1" } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  processGivebutterPayment.mockResolvedValue({ success: true });
  processGivebutterTicket.mockResolvedValue({ success: true });
});

function makeRequest(body: object, headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost/api/webhooks/givebutter", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", signature: "sig", ...headers },
  });
}

describe("POST /api/webhooks/givebutter", () => {
  it("per-org: resolves org from host, verifies against that org's secret, processes payment", async () => {
    resolveOrgFromHost.mockResolvedValue(ORG);
    mockFindFirst.mockResolvedValue({ webhookSecret: "org-secret" });
    verifyGivebutterSignature.mockReturnValue(true);

    const { POST } = await import("../route");
    const res = await POST(makeRequest(txnBody, { "x-org-host": "brc.playaos.app" }));

    expect(res.status).toBe(200);
    expect(verifyGivebutterSignature).toHaveBeenCalledWith(expect.any(String), "sig", "org-secret");
    expect(processGivebutterPayment).toHaveBeenCalledWith(expect.any(Object), expect.any(String), "org-1");
    expect(getDefaultOrgId).not.toHaveBeenCalled();
  });

  it("per-org: ticket.created routes to processGivebutterTicket with the org id", async () => {
    resolveOrgFromHost.mockResolvedValue(ORG);
    mockFindFirst.mockResolvedValue({ webhookSecret: "org-secret" });
    verifyGivebutterSignature.mockReturnValue(true);

    const { POST } = await import("../route");
    const res = await POST(makeRequest(ticketBody, { "x-org-host": "brc.playaos.app" }));

    expect(res.status).toBe(200);
    expect(processGivebutterTicket).toHaveBeenCalledWith(expect.any(Object), expect.any(String), "org-1");
  });

  it("returns 401 on invalid signature and does not process", async () => {
    resolveOrgFromHost.mockResolvedValue(ORG);
    mockFindFirst.mockResolvedValue({ webhookSecret: "org-secret" });
    verifyGivebutterSignature.mockReturnValue(false);

    const { POST } = await import("../route");
    const res = await POST(makeRequest(txnBody, { "x-org-host": "brc.playaos.app" }));

    expect(res.status).toBe(401);
    expect(processGivebutterPayment).not.toHaveBeenCalled();
  });

  it("fallback: org resolves but no active integration row → env secret + org id", async () => {
    resolveOrgFromHost.mockResolvedValue(ORG);
    mockFindFirst.mockResolvedValue(undefined);
    vi.stubEnv("GIVEBUTTER_WEBHOOK_SECRET", "env-secret");
    verifyGivebutterSignature.mockReturnValue(true);

    const { POST } = await import("../route");
    const res = await POST(makeRequest(txnBody, { "x-org-host": "brc.playaos.app" }));

    expect(res.status).toBe(200);
    expect(verifyGivebutterSignature).toHaveBeenCalledWith(expect.any(String), "sig", "env-secret");
    expect(processGivebutterPayment).toHaveBeenCalledWith(expect.any(Object), expect.any(String), "org-1");
    expect(getDefaultOrgId).not.toHaveBeenCalled();
  });

  it("fallback: unresolved host → env secret + getDefaultOrgId", async () => {
    resolveOrgFromHost.mockResolvedValue(null);
    vi.stubEnv("GIVEBUTTER_WEBHOOK_SECRET", "env-secret");
    getDefaultOrgId.mockResolvedValue("default-org");
    verifyGivebutterSignature.mockReturnValue(true);

    const { POST } = await import("../route");
    const res = await POST(makeRequest(txnBody, { "x-org-host": "app.playaos.app" }));

    expect(res.status).toBe(200);
    expect(processGivebutterPayment).toHaveBeenCalledWith(expect.any(Object), expect.any(String), "default-org");
  });

  it("fallback: getDefaultOrgId throws (multi-org, no row) → 400 before verifying", async () => {
    resolveOrgFromHost.mockResolvedValue(null);
    vi.stubEnv("GIVEBUTTER_WEBHOOK_SECRET", "env-secret");
    getDefaultOrgId.mockRejectedValue(new Error("DEFAULT_ORG_ID is required when multiple organizations exist"));

    const { POST } = await import("../route");
    const res = await POST(makeRequest(txnBody, { "x-org-host": "app.playaos.app" }));

    expect(res.status).toBe(400);
    expect(verifyGivebutterSignature).not.toHaveBeenCalled();
  });

  it("returns 500 when the integration row has an empty webhook secret (no timingSafeEqual bypass)", async () => {
    resolveOrgFromHost.mockResolvedValue(ORG);
    mockFindFirst.mockResolvedValue({ webhookSecret: "" });

    const { POST } = await import("../route");
    const res = await POST(makeRequest(txnBody, { "x-org-host": "brc.playaos.app" }));

    expect(res.status).toBe(500);
    expect(verifyGivebutterSignature).not.toHaveBeenCalled();
  });

  it("returns 500 when no integration row and no env secret configured", async () => {
    resolveOrgFromHost.mockResolvedValue(null);
    vi.stubEnv("GIVEBUTTER_WEBHOOK_SECRET", "");

    const { POST } = await import("../route");
    const res = await POST(makeRequest(txnBody, { "x-org-host": "app.playaos.app" }));

    expect(res.status).toBe(500);
  });
});
