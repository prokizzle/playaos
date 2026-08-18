import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db", () => ({
  listUserCamps: vi.fn(async () => ({
    camps: [{ orgId: "o1", name: "Waffles", slug: "waffles", role: "member" }],
    isPlatformAdmin: false,
  })),
}));

vi.mock("../../lib/public-account-auth", () => ({ getPublicAccount: vi.fn() }));

import { listUserCamps } from "@playa-os/db";

import { getPublicAccount } from "../../lib/public-account-auth";
import { publicCamps } from "./camps";

const USER_ID = "22222222-2222-4222-8222-222222222222";

describe("GET /api/public/camps/mine (PLA-1111)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("requires auth", async () => {
    vi.mocked(getPublicAccount).mockResolvedValue({
      account: null,
      error: "Missing or invalid authorization header",
      status: 401,
    });
    const res = await publicCamps.request("/mine");
    expect(res.status).toBe(401);
    expect(vi.mocked(listUserCamps)).not.toHaveBeenCalled();
  });

  it("lists the caller's camps", async () => {
    vi.mocked(getPublicAccount).mockResolvedValue({
      account: { supabaseUserId: USER_ID, email: null },
      error: null,
    });
    const res = await publicCamps.request("/mine", { headers: { Authorization: "Bearer pk_user_x" } });
    expect(res.status).toBe(200);
    expect(vi.mocked(listUserCamps)).toHaveBeenCalledWith(USER_ID);
    expect(await res.json()).toEqual({
      camps: [{ orgId: "o1", name: "Waffles", slug: "waffles", role: "member" }],
    });
  });
});
