import type { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockSendBrevoEvent, mockFindMany, mockLogError, mockAuthenticateApiKeyRequest } = vi.hoisted(() => ({
  mockSendBrevoEvent: vi.fn(),
  mockFindMany: vi.fn(),
  mockLogError: vi.fn(),
  mockAuthenticateApiKeyRequest: vi.fn(),
}));

vi.mock("@/lib/analytics/destinations/brevo", () => ({
  sendBrevoEvent: (...args: unknown[]) => mockSendBrevoEvent(...args),
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      profiles: { findMany: (...args: unknown[]) => mockFindMany(...args) },
    },
  },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
}));

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  authenticateApiKeyRequest: (...args: unknown[]) => mockAuthenticateApiKeyRequest(...args),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
}));

const { POST } = await import("./route");

const ORG_ID = "00000000-0000-4000-8000-000000000001";
const MEMBER_A = "00000000-0000-4000-8000-000000000002";
const MEMBER_B = "00000000-0000-4000-8000-000000000003";

function makeRequest(body: unknown): NextRequest {
  return new Request("http://localhost/api/v1/email/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer pk_live_test" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

beforeEach(() => {
  mockSendBrevoEvent.mockReset();
  mockFindMany.mockReset();
  mockLogError.mockReset();
  mockAuthenticateApiKeyRequest.mockReset();

  // Default: authenticated with BREVO_API_KEY set
  mockAuthenticateApiKeyRequest.mockResolvedValue({ ctx: { orgId: ORG_ID, scopes: ["emails:write"] }, error: null });
  vi.stubEnv("BREVO_API_KEY", "test-brevo-key");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/v1/email/send", () => {
  it("rejects unauthenticated requests", async () => {
    mockAuthenticateApiKeyRequest.mockResolvedValue({ ctx: null, error: "Invalid API key", status: 401 });
    const res = await POST(makeRequest({ memberIds: [MEMBER_A], templateKey: "shift_reminder" }));
    expect(res.status).toBe(401);
  });

  it("rejects requests with insufficient scope", async () => {
    mockAuthenticateApiKeyRequest.mockResolvedValue({ ctx: null, error: "Missing scope", status: 403 });
    const res = await POST(makeRequest({ memberIds: [MEMBER_A], templateKey: "shift_reminder" }));
    expect(res.status).toBe(403);
  });

  it("returns 500 when BREVO_API_KEY is not configured", async () => {
    vi.stubEnv("BREVO_API_KEY", "");
    const res = await POST(makeRequest({ memberIds: [MEMBER_A], templateKey: "shift_reminder" }));
    expect(res.status).toBe(500);
  });

  it("returns 400 for invalid body", async () => {
    const res = await POST(makeRequest({ memberIds: [], templateKey: "x" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 for missing templateKey", async () => {
    const res = await POST(makeRequest({ memberIds: [MEMBER_A] }));
    expect(res.status).toBe(400);
  });

  it("fires Brevo event for each found member and returns counts", async () => {
    mockFindMany.mockResolvedValue([
      { id: MEMBER_A, email: "alice@example.com" },
      { id: MEMBER_B, email: "bob@example.com" },
    ]);

    const res = await POST(makeRequest({ memberIds: [MEMBER_A, MEMBER_B], templateKey: "shift_reminder" }));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.sentCount).toBe(2);
    expect(body.failedCount).toBe(0);
    expect(body.recipients).toHaveLength(2);
    expect(body.recipients[0]).toEqual({ memberId: MEMBER_A, email: "alice@example.com", status: "sent" });

    expect(mockSendBrevoEvent).toHaveBeenCalledTimes(2);
    expect(mockSendBrevoEvent).toHaveBeenCalledWith("alice@example.com", "shift_reminder", undefined);
    expect(mockSendBrevoEvent).toHaveBeenCalledWith("bob@example.com", "shift_reminder", undefined);
  });

  it("reports not_found for memberIds with no matching profile", async () => {
    mockFindMany.mockResolvedValue([{ id: MEMBER_A, email: "alice@example.com" }]);

    const unknown = "00000000-0000-4000-8000-000000000099";
    const res = await POST(makeRequest({ memberIds: [MEMBER_A, unknown], templateKey: "payment_reminder" }));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.sentCount).toBe(1);
    expect(body.failedCount).toBe(1);
    expect(body.recipients.find((r: { memberId: string }) => r.memberId === unknown)).toMatchObject({
      memberId: unknown,
      email: null,
      status: "not_found",
    });

    expect(mockSendBrevoEvent).toHaveBeenCalledTimes(1);
  });

  it("passes optional variables through to sendBrevoEvent", async () => {
    mockFindMany.mockResolvedValue([{ id: MEMBER_A, email: "alice@example.com" }]);

    const variables = { document_name: "Release Form" };
    const res = await POST(
      makeRequest({
        memberIds: [MEMBER_A],
        templateKey: "document_ready",
        variables,
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.sentCount).toBe(1);
    expect(mockSendBrevoEvent).toHaveBeenCalledWith("alice@example.com", "document_ready", variables);
  });

  it("returns 500 when DB lookup throws", async () => {
    mockFindMany.mockRejectedValue(new Error("connection timeout"));

    const res = await POST(makeRequest({ memberIds: [MEMBER_A], templateKey: "shift_reminder" }));
    expect(res.status).toBe(500);
    expect(mockLogError).toHaveBeenCalled();
  });
});
