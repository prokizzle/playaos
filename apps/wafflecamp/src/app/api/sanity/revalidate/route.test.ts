import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockParseBody = vi.hoisted(() => vi.fn());
const mockMarketingPaths = vi.hoisted(() => vi.fn());
const mockLogError = vi.hoisted(() => vi.fn());
const mockLogInfo = vi.hoisted(() => vi.fn());
const mockLogWarning = vi.hoisted(() => vi.fn());

vi.mock("next-sanity/webhook", () => ({
  parseBody: (...args: unknown[]) => mockParseBody(...args),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: {
    marketingPaths: () => mockMarketingPaths(),
  },
  MARKETING_PATHS: ["/about", "/events", "/gallery", "/join"],
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
  logInfo: (...args: unknown[]) => mockLogInfo(...args),
  logWarning: (...args: unknown[]) => mockLogWarning(...args),
}));

const { POST } = await import("./route");

function makeRequest(headers: Record<string, string> = {}): NextRequest {
  return new Request("https://wafflecamp.com/api/sanity/revalidate", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "sanity-webhook-signature": "test-signature",
      "x-request-id": "req-123",
      ...headers,
    },
    body: JSON.stringify({ _type: "event" }),
  }) as unknown as NextRequest;
}

describe("POST /api/sanity/revalidate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SANITY_WEBHOOK_SECRET", "test-secret");
    mockParseBody.mockResolvedValue({ isValidSignature: true });
  });

  it("returns 501 when SANITY_WEBHOOK_SECRET is not configured", async () => {
    vi.stubEnv("SANITY_WEBHOOK_SECRET", "");

    const response = await POST(makeRequest());

    expect(response.status).toBe(501);
    expect(mockParseBody).not.toHaveBeenCalled();
  });

  it("revalidates marketing paths when the signature is valid", async () => {
    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      revalidated: true,
      paths: ["/about", "/events", "/gallery", "/join"],
    });
    expect(mockMarketingPaths).toHaveBeenCalledTimes(1);
    expect(mockLogInfo).toHaveBeenCalledWith("Sanity webhook revalidated marketing paths", {
      action: "POST /api/sanity/revalidate",
      extra: { paths: ["/about", "/events", "/gallery", "/join"] },
    });
  });

  it("logs signature diagnostics when parseBody returns an invalid signature", async () => {
    mockParseBody.mockResolvedValue({ isValidSignature: false });

    const response = await POST(makeRequest());

    expect(response.status).toBe(401);
    expect(mockMarketingPaths).not.toHaveBeenCalled();
    expect(mockLogWarning).toHaveBeenCalledWith("Sanity webhook signature verification failed", {
      action: "POST /api/sanity/revalidate",
      extra: expect.objectContaining({
        correlationId: "req-123",
        provider: "sanity",
        route: "/api/sanity/revalidate",
        signatureHeaderName: "sanity-webhook-signature",
        signaturePresent: true,
      }),
    });
  });

  it("turns Sanity SignatureError exceptions into 401 warnings", async () => {
    const error = new Error("signature verification failed");
    error.name = "SignatureError";
    mockParseBody.mockRejectedValue(error);

    const response = await POST(makeRequest());

    expect(response.status).toBe(401);
    expect(mockLogWarning).toHaveBeenCalledWith("Sanity webhook signature verification failed", {
      action: "POST /api/sanity/revalidate",
      extra: expect.objectContaining({
        correlationId: "req-123",
        provider: "sanity",
        route: "/api/sanity/revalidate",
      }),
    });
    expect(mockLogError).not.toHaveBeenCalled();
  });
});
