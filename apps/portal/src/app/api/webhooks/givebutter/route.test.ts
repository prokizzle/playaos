import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockOrgFindFirst = vi.hoisted(() => vi.fn());
const mockIntegrationFindFirst = vi.hoisted(() => vi.fn());
const mockVerifyGivebutterSignature = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      organizations: { findFirst: (...args: unknown[]) => mockOrgFindFirst(...args) },
      givebutterIntegrations: { findFirst: (...args: unknown[]) => mockIntegrationFindFirst(...args) },
    },
  },
}));

vi.mock("@playa-os/portal-infra/webhooks/givebutter", () => ({
  verifyGivebutterSignature: (...args: unknown[]) => mockVerifyGivebutterSignature(...args),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

import { POST } from "./route";

function makeRequest(): NextRequest {
  return new Request("https://camp.playaos.app/api/webhooks/givebutter", {
    method: "POST",
    headers: {
      host: "camp.playaos.app",
      signature: "test-signature",
    },
    body: JSON.stringify({ event: "transaction.created" }),
  }) as unknown as NextRequest;
}

describe("POST /api/webhooks/givebutter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOrgFindFirst.mockResolvedValue({ id: "org-1" });
    mockIntegrationFindFirst.mockResolvedValue({ webhookSecret: "org-secret" });
    mockVerifyGivebutterSignature.mockReturnValue(true);
  });

  it("verifies against the per-org webhook secret and accepts a valid signature", async () => {
    const res = await POST(makeRequest());

    expect(res.status).toBe(200);
    expect(mockVerifyGivebutterSignature).toHaveBeenCalledWith(expect.any(String), "test-signature", "org-secret");
  });

  it("rejects with 401 when the org has no active integration (no env fallback)", async () => {
    mockIntegrationFindFirst.mockResolvedValueOnce(null);

    const res = await POST(makeRequest());

    expect(res.status).toBe(401);
    expect(mockVerifyGivebutterSignature).not.toHaveBeenCalled();
  });

  it("rejects with 401 when the org cannot be resolved from the host", async () => {
    mockOrgFindFirst.mockResolvedValueOnce(null);

    const res = await POST(makeRequest());

    expect(res.status).toBe(401);
    expect(mockVerifyGivebutterSignature).not.toHaveBeenCalled();
  });

  it("rejects with 401 on a signature mismatch", async () => {
    mockVerifyGivebutterSignature.mockReturnValueOnce(false);

    const res = await POST(makeRequest());

    expect(res.status).toBe(401);
  });
});
