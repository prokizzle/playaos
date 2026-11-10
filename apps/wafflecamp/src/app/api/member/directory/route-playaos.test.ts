import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ authenticate: vi.fn(), directory: vi.fn(), legacyAuth: vi.fn() }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos", resolveBackend: () => "playaos" }));
vi.mock("@/lib/playaos/api-request", () => ({ authenticatePlayaosApi: mocks.authenticate }));
vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: mocks.legacyAuth,
  apiError: (error: string, status: number) => Response.json({ error }, { status }),
  apiSuccess: (data: unknown) => Response.json(data),
}));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

import { GET } from "./route";

const ID = "f4dbb9af-361a-419b-9401-93032c4cd668";
function request(query = ""): NextRequest {
  return new Request(`https://example.test/api/member/directory?${query}`, {
    headers: { Authorization: "Bearer token" },
  }) as NextRequest;
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.authenticate.mockResolvedValue({
    member: { id: "verified" },
    domains: { members: { listDirectoryPage: mocks.directory } },
  });
  mocks.directory.mockResolvedValue({
    items: [
      {
        id: ID,
        name: "Alice Smith",
        role: "member",
        playaName: "Sparkle",
        homeCity: "Oakland",
        directoryNameDisplay: "both",
        profilePhotoPath: "https://canonical.test/photo.jpg",
        yearsAttended: [2026, 2023],
        isAttendingThisYear: true,
        showSocialsInDirectory: false,
        socialMedia: { instagram: "hidden" },
        email: "private",
        phone: "private",
      },
    ],
    total: 1,
  });
});
it("uses verified domains and fixed-safe rows for canonical detail", async () => {
  const response = await GET(request(`id=${ID}&limit=1&homeCity=Oak&q=Sparkle&comingThisYear=true`));
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.members[0]).toMatchObject({
    id: ID,
    name: "Alice S.",
    playaName: "Sparkle",
    homeCity: "Oakland",
    profilePhotoUrl: "https://canonical.test/photo.jpg",
    yearsAttended: [2023, 2026],
    socialMedia: null,
  });
  expect(body.members[0]).not.toHaveProperty("email");
  expect(body.members[0]).not.toHaveProperty("phone");
  expect(mocks.directory).toHaveBeenCalledWith(
    expect.objectContaining({
      directoryMode: true,
      id: ID,
      search: "Sparkle",
      homeCity: "Oak",
      attending: true,
      limit: 1,
    }),
  );
  expect(mocks.legacyAuth).not.toHaveBeenCalled();
});
it("preserves authentication and canonical API rejection without legacy fallback", async () => {
  mocks.authenticate.mockResolvedValueOnce(Response.json({ error: "Unauthorized" }, { status: 401 }));
  expect((await GET(request())).status).toBe(401);
  expect(mocks.directory).not.toHaveBeenCalled();
  mocks.directory.mockRejectedValueOnce(new ApiClientError(403, "Forbidden", "FORBIDDEN"));
  expect((await GET(request())).status).toBe(403);
  expect(mocks.legacyAuth).not.toHaveBeenCalled();
});
it.each([
  "id=invalid",
  "comingThisYear=maybe",
  "homeCity=",
  "shiftTypeId=invalid",
])("rejects invalid %s before dispatch", async (query) => {
  expect((await GET(request(query))).status).toBe(400);
  expect(mocks.directory).not.toHaveBeenCalled();
});

// playa-0i3qp.11.83: the mobile app's event scope reaches the API, and its 409 reaches the app.
it("forwards the mobile app's ?eventId= to the API", async () => {
  expect((await GET(request("eventId=event-2041"))).status).toBe(200);
  expect(mocks.directory).toHaveBeenCalledWith(expect.objectContaining({ directoryMode: true, eventId: "event-2041" }));
});
it("sends no eventId when the app sent none", async () => {
  await GET(request());
  expect(mocks.directory.mock.calls[0][0].eventId).toBeUndefined();
});
it("passes a 409 EVENT_REQUIRED on with its code and candidates", async () => {
  const candidates = [{ id: "event-2041", name: "Burn 2041", startDate: "2041-08-30", endDate: null }];
  mocks.directory.mockRejectedValueOnce(
    new ApiClientError(409, "EVENT_REQUIRED", "Pick an event", undefined, { candidates }),
  );
  const response = await GET(request());
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "Pick an event", code: "EVENT_REQUIRED", details: { candidates } });
});
