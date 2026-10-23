import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  canonicalAuth: vi.fn(),
  read: vi.fn(),
  backend: vi.fn(),
  from: vi.fn(),
  serviceFrom: vi.fn(),
  serviceClient: vi.fn(),
}));
vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: mocks.auth,
  apiError: (error: string, status: number) => Response.json({ error }, { status }),
  apiSuccess: (data: unknown) => Response.json(data),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: mocks.backend }));
vi.mock("@/lib/playaos/api-request", () => ({ authenticatePlayaosApi: mocks.canonicalAuth }));
vi.mock("@/lib/playaos/domains/mobile-directory-options", () => ({ readMobileDirectoryOptions: mocks.read }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: mocks.serviceClient }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

import { GET } from "./route";

const request = new Request("https://wafflecamp.com/api/member/directory/options?userId=other", {
  headers: { Authorization: "Bearer member-token" },
}) as NextRequest;
beforeEach(() => {
  vi.resetAllMocks();
  mocks.backend.mockReturnValue("legacy");
  mocks.serviceClient.mockReturnValue({ from: mocks.serviceFrom });
  mocks.auth.mockResolvedValue({ user: { id: "self" }, supabase: { from: mocks.from }, error: null });
});
describe("member directory options", () => {
  it("returns a confirmed non-owner assignment through a narrowly scoped service join", async () => {
    const assignment = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { shelter_id: "shelter" }, error: null }),
    };
    const types = {
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({ data: [{ id: "type", name: "Kitchen" }], error: null }),
    };
    mocks.serviceFrom.mockImplementation((table: string) => (table === "shelter_assignments" ? assignment : undefined));
    const nonOwnerShelter = { id: "shelter", owner_user_id: "another-member" };
    const hiddenByOwnerOnlyRls = { ...assignment, maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) };
    mocks.from.mockImplementation((table: string) => (table === "shelter_assignments" ? hiddenByOwnerOnlyRls : types));
    expect(nonOwnerShelter.owner_user_id).not.toBe("self");
    expect(await (await GET(request)).json()).toEqual({
      year: new Date().getFullYear(),
      myShelterId: "shelter",
      shiftTypes: [{ id: "type", name: "Kitchen" }],
    });
    expect(assignment.eq).toHaveBeenCalledWith("user_id", "self");
    expect(assignment.eq).toHaveBeenCalledWith("shelters.year", new Date().getFullYear());
    expect(assignment.eq).toHaveBeenCalledWith("status", "confirmed");
    expect(types.select).toHaveBeenCalledWith("id, name");
    expect(mocks.serviceFrom).toHaveBeenCalledExactlyOnceWith("shelter_assignments");
    expect(mocks.from).toHaveBeenCalledExactlyOnceWith("shift_types");
  });
  it("rejects missing auth without reading options", async () => {
    mocks.auth.mockResolvedValue({ user: null, error: "Unauthorized" });
    expect((await GET(request)).status).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.serviceClient).not.toHaveBeenCalled();
  });
  it("passes verified canonical bearer to the self bridge without legacy access", async () => {
    mocks.backend.mockReturnValue("playaos");
    mocks.canonicalAuth.mockResolvedValue({ member: { id: "self" } });
    mocks.read.mockResolvedValue({ year: 2026, myShelterId: null, shiftTypes: [] });
    expect(await (await GET(request)).json()).toEqual({ year: 2026, myShelterId: null, shiftTypes: [] });
    expect(mocks.read).toHaveBeenCalledWith("member-token");
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.serviceClient).not.toHaveBeenCalled();
  });
  it("preserves canonical auth and upstream rejections", async () => {
    mocks.backend.mockReturnValue("playaos");
    mocks.canonicalAuth.mockResolvedValue(Response.json({ error: "Forbidden" }, { status: 403 }));
    expect((await GET(request)).status).toBe(403);
    expect(mocks.read).not.toHaveBeenCalled();
    mocks.canonicalAuth.mockResolvedValue({ member: { id: "self" } });
    mocks.read.mockRejectedValue(new ApiClientError(403, "FORBIDDEN", "Denied"));
    expect((await GET(request)).status).toBe(403);
  });
});
