import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const cancelBikeRentalMock = vi.fn();

vi.mock("@playa-os/portal-data/bikes/cancel-rental", () => ({ cancelMemberBikeRental: cancelBikeRentalMock }));

vi.mock("@playa-os/portal-infra/api/auth", () => ({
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

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  addBreadcrumb: vi.fn(),
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { BikeNotFoundError } = await import("@playa-os/db");
const { DELETE } = await import("./route");

function makeDeleteRequest(): NextRequest {
  return new Request("http://localhost/api/member/bikes/rental-1", {
    method: "DELETE",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

const params = Promise.resolve({ id: "rental-1" });

function mockMemberAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: "user-1",
      role: "member",
      orgId: "org-1",
      email: "member@example.com",
      name: "Test Member",
      clerkUserId: "clerk-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });
}

describe("DELETE /api/member/bikes/:id", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Invalid or expired token",
      status: 401,
    });

    const res = await DELETE(makeDeleteRequest(), { params });
    expect(res.status).toBe(401);
  });

  it("cancels reservation successfully", async () => {
    mockMemberAuth();
    cancelBikeRentalMock.mockResolvedValueOnce({ id: "rental-1" });

    const res = await DELETE(makeDeleteRequest(), { params });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ cancelled: true });
    expect(cancelBikeRentalMock).toHaveBeenCalledWith({
      orgId: "org-1",
      memberId: "user-1",
      rentalId: "rental-1",
      hideDrafts: true,
    });
  });

  it("returns 404 when the rental cannot be cancelled", async () => {
    mockMemberAuth();
    cancelBikeRentalMock.mockRejectedValueOnce(new BikeNotFoundError("Rental not found or cannot be cancelled"));

    const res = await DELETE(makeDeleteRequest(), { params });
    expect(res.status).toBe(404);
  });

  it("returns 403 when the rental's event is archived (playa-0i3qp.11.2.33)", async () => {
    mockMemberAuth();
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
    cancelBikeRentalMock.mockRejectedValueOnce(new EventReadOnlyError());

    const res = await DELETE(makeDeleteRequest(), { params });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "This event is archived and read-only" });
  });

  it("returns 500 when cancel fails unexpectedly", async () => {
    mockMemberAuth();
    cancelBikeRentalMock.mockRejectedValueOnce(new Error("Update failed"));

    const res = await DELETE(makeDeleteRequest(), { params });
    expect(res.status).toBe(500);
  });
});
