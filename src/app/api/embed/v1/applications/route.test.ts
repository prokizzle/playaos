import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/embed/auth", () => ({ authenticateEmbedSubmissionRequest: vi.fn() }));
vi.mock("@/lib/applications/submit", () => ({ submitApplicationForOrg: vi.fn() }));

const { authenticateEmbedSubmissionRequest } = await import("@playa-os/portal-infra/embed/auth");
const { submitApplicationForOrg } = await import("@/lib/applications/submit");
const { OPTIONS, POST } = await import("./route");

import type { NextRequest } from "next/server";

const mockAuth = vi.mocked(authenticateEmbedSubmissionRequest);
const mockSubmit = vi.mocked(submitApplicationForOrg);

const AUTHED = { orgId: "org-1", profileId: null, ip: "1.2.3.4", error: null } as const;
const AUTHED_BEARER = { orgId: "org-1", profileId: "profile-7", ip: "1.2.3.4", error: null } as const;

const VALID_BODY = {
  acknowledged_expectations: true,
  first_name: "Ada",
  last_name: "Lovelace",
  email: "ada@example.com",
  phone: "5551234567",
  birthday: "1815-12-10",
  hometown: "London",
  how_heard: "friend",
  burning_man_before: "no" as const,
  shelter_type: "shiftpod_tent" as const,
  ticket_status: "looking" as const,
  build_available: false,
  strike_available: false,
  about_yourself: "I'm a mathematician who would love to join this camp and contribute meaningfully.",
  agrees_to_principles: true,
};

function makeRequest(body: unknown = VALID_BODY, headers: Record<string, string> = {}) {
  return new Request("https://app.playaos.app/api/embed/v1/applications", {
    method: "POST",
    headers: {
      "x-camp-key": "pk_live_abc",
      "content-type": "application/json",
      "x-forwarded-for": "1.2.3.4",
      ...headers,
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

describe("OPTIONS /api/embed/v1/applications", () => {
  it("returns 204 with CORS headers for preflight", async () => {
    const res = await OPTIONS();
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("Access-Control-Allow-Methods")).toContain("POST");
  });
});

describe("POST /api/embed/v1/applications", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue(AUTHED);
    mockSubmit.mockResolvedValue({
      ok: true,
      value: { applicationId: "app-uuid-1", profileId: "profile-1", status: "pending" },
    });
  });

  it("returns 201 with applicationId and status on success", async () => {
    const res = await POST(makeRequest());
    expect(res.status).toBe(201);
    const body = (await res.json()) as { applicationId: string; status: string };
    expect(body).toEqual({ applicationId: "app-uuid-1", status: "pending" });
  });

  it("passes the resolved orgId to submitApplicationForOrg (anonymous → authenticatedProfileId undefined)", async () => {
    await POST(makeRequest());
    expect(mockSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        data: expect.any(Object),
        authenticatedProfileId: undefined,
      }),
    );
  });

  it("Bearer-authenticated submission → passes authenticatedProfileId from auth.profileId", async () => {
    mockAuth.mockResolvedValue(AUTHED_BEARER);
    const res = await POST(makeRequest(VALID_BODY, { authorization: "Bearer good-jwt" }));
    expect(res.status).toBe(201);
    expect(mockSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        data: expect.any(Object),
        authenticatedProfileId: "profile-7",
      }),
    );
  });

  it("anonymous submission (no Bearer) → still works; authenticatedProfileId undefined", async () => {
    const res = await POST(makeRequest());
    expect(res.status).toBe(201);
    expect(mockSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        data: expect.any(Object),
        authenticatedProfileId: undefined,
      }),
    );
  });

  it("does NOT leak profileId in the response body", async () => {
    const res = await POST(makeRequest());
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).not.toHaveProperty("profileId");
  });

  it("returns 400 when X-Camp-Key is missing (auth rejects)", async () => {
    mockAuth.mockResolvedValue({
      orgId: null,
      profileId: null,
      ip: null,
      error: "X-Camp-Key header is required",
      status: 400,
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(400);
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("returns 401 when camp key is invalid (auth rejects)", async () => {
    mockAuth.mockResolvedValue({ orgId: null, profileId: null, ip: null, error: "Invalid camp key", status: 401 });
    const res = await POST(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns 429 when rate limit exceeded (auth rejects)", async () => {
    mockAuth.mockResolvedValue({ orgId: null, profileId: null, ip: null, error: "Too many requests", status: 429 });
    const res = await POST(makeRequest());
    expect(res.status).toBe(429);
  });

  it("returns 400 for invalid JSON body", async () => {
    const req = new Request("https://app.playaos.app/api/embed/v1/applications", {
      method: "POST",
      headers: { "x-camp-key": "pk_live_abc", "content-type": "application/json" },
      body: "not-json",
    }) as unknown as NextRequest;
    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("returns 400 when applicationSchema validation fails (missing required field)", async () => {
    const { email: _email, ...withoutEmail } = VALID_BODY;
    const res = await POST(makeRequest(withoutEmail));
    expect(res.status).toBe(400);
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("returns 409 Conflict on duplicate-application error code", async () => {
    mockSubmit.mockResolvedValue({
      ok: false,
      code: "duplicate",
      error: "An application already exists for this email",
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(409);
  });

  it("returns 500 on persist_failed error code", async () => {
    mockSubmit.mockResolvedValue({ ok: false, code: "persist_failed", error: "Failed to persist application" });
    const res = await POST(makeRequest());
    expect(res.status).toBe(500);
  });

  it("returns 500 on internal error code", async () => {
    mockSubmit.mockResolvedValue({ ok: false, code: "internal", error: "An unexpected error occurred" });
    const res = await POST(makeRequest());
    expect(res.status).toBe(500);
  });

  it("includes CORS headers on success", async () => {
    const res = await POST(makeRequest());
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("includes CORS headers on error", async () => {
    mockAuth.mockResolvedValue({ orgId: null, profileId: null, ip: null, error: "Invalid camp key", status: 401 });
    const res = await POST(makeRequest());
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });
});
