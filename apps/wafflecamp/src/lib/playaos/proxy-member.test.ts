// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const { createClient, withMember, membersGet } = vi.hoisted(() => ({
  createClient: vi.fn(),
  withMember: vi.fn(),
  membersGet: vi.fn(),
}));
vi.mock("@playaos/api-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playaos/api-client")>()),
  createClient,
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(() => Promise.reject(new Error("legacy read"))) }));

import { ApiClientError } from "@playaos/api-client";

import { getProxyMember, getProxyMemberProfile } from "./proxy-member";

beforeEach(() => {
  vi.clearAllMocks();
  process.env.PLAYAOS_API_KEY = "pk_test";
  createClient.mockReturnValue({ withMember });
  withMember.mockReturnValue({ members: { get: membersGet } });
});

describe("getProxyMember", () => {
  it("reads GET /members/me bound to the proxy's access token", async () => {
    membersGet.mockResolvedValue({
      id: "m1",
      email: "a@example.com",
      name: "A",
      role: "member",
      adminRoles: ["finance"],
      isDeveloper: false,
    });

    await expect(getProxyMember("jwt")).resolves.toMatchObject({
      id: "m1",
      role: "member",
      adminRoles: ["finance"],
      isDeveloper: false,
    });
    expect(withMember).toHaveBeenCalledWith("jwt");
    expect(membersGet).toHaveBeenCalledWith("me");
  });

  it("returns null when PlayaOS rejects the token", async () => {
    membersGet.mockRejectedValue(new ApiClientError(401, "unauthorized", "token rejected"));
    await expect(getProxyMember("jwt")).resolves.toBeNull();
  });

  it("propagates other failures", async () => {
    membersGet.mockRejectedValue(new Error("boom"));
    await expect(getProxyMember("jwt")).rejects.toThrow("boom");
  });
});

describe("getProxyMemberProfile", () => {
  it("returns role and status from GET /members/me bound to the access token", async () => {
    membersGet.mockResolvedValue({ id: "m1", email: "a@example.com", role: "member", status: "active" });

    await expect(getProxyMemberProfile("jwt")).resolves.toEqual({ role: "member", status: "active" });
    expect(withMember).toHaveBeenCalledWith("jwt");
    expect(membersGet).toHaveBeenCalledWith("me");
  });

  it("returns null when PlayaOS rejects the token", async () => {
    membersGet.mockRejectedValue(new ApiClientError(401, "unauthorized", "token rejected"));
    await expect(getProxyMemberProfile("jwt")).resolves.toBeNull();
  });

  it("propagates other failures", async () => {
    membersGet.mockRejectedValue(new Error("boom"));
    await expect(getProxyMemberProfile("jwt")).rejects.toThrow("boom");
  });
});
