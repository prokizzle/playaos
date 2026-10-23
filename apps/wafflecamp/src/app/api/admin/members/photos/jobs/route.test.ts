vi.mock("@/lib/playaos/client", () => ({
  getPlayaos: () => ({
    photos: {
      createExport: async (
        ...args: Parameters<typeof import("@/lib/playaos/domains/photo-exports-legacy").createExport>
      ) => (await import("@/lib/playaos/domains/photo-exports-legacy")).createExport(...args),
    },
  }),
}));

import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockServiceFrom = vi.fn();
const mockServiceRpc = vi.fn();

vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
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

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

vi.mock("@/lib/queries", () => ({
  ADMIN_LEVEL_ROLES: ["admin", "super_admin"],
  hasProfileRole: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ from: mockServiceFrom, rpc: mockServiceRpc }),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { hasProfileRole } = await import("@/lib/queries");
const { POST } = await import("./route");

function makePostRequest(body: string): NextRequest {
  return new Request("http://localhost/api/admin/members/photos/jobs", {
    method: "POST",
    headers: {
      Authorization: "Bearer test-token",
      "Content-Type": "application/json",
    },
    body,
  }) as unknown as NextRequest;
}

function mockAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "admin-user-id" } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: {} as any,
    error: null,
  });
  vi.mocked(hasProfileRole).mockResolvedValue(true);
}

describe("POST /api/admin/members/photos/jobs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth();
  });

  it("returns 403 when the user is not an admin", async () => {
    vi.mocked(hasProfileRole).mockResolvedValue(false);

    const response = await POST(makePostRequest("{}"));

    expect(response.status).toBe(403);
    expect(mockServiceFrom).not.toHaveBeenCalled();
  });

  it("returns 401 when the request is not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      supabase: null,
      error: "Unauthorized",
    });

    const response = await POST(makePostRequest("{}"));

    expect(response.status).toBe(401);
    expect(mockServiceFrom).not.toHaveBeenCalled();
    expect(mockServiceRpc).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON without creating a job", async () => {
    const response = await POST(makePostRequest("{bad json"));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Malformed JSON body" });
    expect(mockServiceFrom).not.toHaveBeenCalled();
  });

  it("rejects invalid filters without creating a job", async () => {
    const response = await POST(makePostRequest(JSON.stringify({ attending: "invalid" })));

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toContain("Invalid enum value");
    expect(body.error).toContain("true");
    expect(mockServiceFrom).not.toHaveBeenCalled();
    expect(mockServiceRpc).not.toHaveBeenCalled();
  });

  it("creates and enqueues a photo export job", async () => {
    const insert = vi.fn().mockReturnValue({
      select: () => ({
        single: () => ({
          data: { id: "job-id", status: "queued", created_at: "2026-05-21T00:00:00.000Z" },
          error: null,
        }),
      }),
    });
    mockServiceFrom.mockReturnValue({ insert });
    mockServiceRpc.mockResolvedValue({ error: null });

    const response = await POST(makePostRequest(JSON.stringify({ role: "all", status: "active", attending: "all" })));

    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({
      jobId: "job-id",
      status: "queued",
      createdAt: "2026-05-21T00:00:00.000Z",
    });
    expect(insert).toHaveBeenCalledWith({
      requested_by_user_id: "admin-user-id",
      filters: { role: "all", status: "active", attending: "all", q: "" },
    });
    expect(mockServiceRpc).toHaveBeenCalledWith("photo_export_queue_send", {
      payload: { type: "member_photo_export", jobId: "job-id" },
    });
  });

  it("marks the job failed when queueing fails", async () => {
    const insert = vi.fn().mockReturnValue({
      select: () => ({
        single: () => ({
          data: { id: "job-id", status: "queued", created_at: "2026-05-21T00:00:00.000Z" },
          error: null,
        }),
      }),
    });
    const eq = vi.fn().mockResolvedValue({ error: null });
    const update = vi.fn().mockReturnValue({ eq });
    mockServiceFrom.mockReturnValueOnce({ insert }).mockReturnValueOnce({ update });
    mockServiceRpc.mockResolvedValue({ error: new Error("queue unavailable") });

    const response = await POST(makePostRequest(JSON.stringify({ role: "all", status: "active", attending: "all" })));

    expect(response.status).toBe(500);
    expect(mockServiceRpc).toHaveBeenCalledWith("photo_export_queue_send", {
      payload: { type: "member_photo_export", jobId: "job-id" },
    });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        error_message: "Failed to enqueue photo export job",
      }),
    );
    expect(eq).toHaveBeenCalledWith("id", "job-id");
  });
});
