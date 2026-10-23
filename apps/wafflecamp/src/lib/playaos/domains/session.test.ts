import { ApiClientError, type Member, type PlayaOSClient } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "@/lib/supabase/server";

import { buildSessionDomain } from "./session";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const mockedCreateClient = vi.mocked(createClient);

const MEMBER: Member = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  firstName: "Ada",
  lastName: "Lovelace",
  name: "Ada Lovelace",
  email: "ada@example.com",
  role: "member",
  status: "active",
  orgId: "org-1",
  createdAt: null,
  adminRoles: ["finance"],
  isDeveloper: true,
  profilePhotoPath: "photos/ada.jpg",
};

function fakeClient(get: (id: string) => Promise<Member>): () => PlayaOSClient {
  return () => ({ members: { get } }) as unknown as PlayaOSClient;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("session domain — playaos backend", () => {
  it("reads the acting member through GET /members/me", async () => {
    const get = vi.fn().mockResolvedValue(MEMBER);
    const domain = buildSessionDomain(fakeClient(get), "playaos");

    await expect(domain.getCurrentMember()).resolves.toEqual({
      id: MEMBER.id,
      email: MEMBER.email,
      name: MEMBER.name,
      role: MEMBER.role,
      adminRoles: ["finance"],
      isDeveloper: true,
      profilePhotoPath: "photos/ada.jpg",
    });
    expect(get).toHaveBeenCalledWith("me");
  });

  it("returns null when the member token is rejected (401)", async () => {
    const get = vi.fn().mockRejectedValue(new ApiClientError(401, "UNAUTHORIZED", "no member"));
    const domain = buildSessionDomain(fakeClient(get), "playaos");

    await expect(domain.getCurrentMember()).resolves.toBeNull();
  });

  it("rethrows non-auth errors", async () => {
    const get = vi.fn().mockRejectedValue(new ApiClientError(500, "INTERNAL", "boom"));
    const domain = buildSessionDomain(fakeClient(get), "playaos");

    await expect(domain.getCurrentMember()).rejects.toThrow("boom");
  });

  it("does not build the client when the backend is legacy", () => {
    const get = vi.fn();
    const factory = vi.fn(fakeClient(get));
    mockedCreateClient.mockResolvedValue({
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: null } }) },
    } as never);

    buildSessionDomain(factory, "legacy");
    expect(factory).not.toHaveBeenCalled();
  });
});

describe("session domain — legacy backend", () => {
  it("reads the profile from Supabase", async () => {
    const single = vi.fn().mockResolvedValue({
      data: {
        id: "u1",
        email: "legacy@example.com",
        name: "Legacy Member",
        role: "admin",
        admin_roles: ["operations"],
        is_developer: false,
        profile_photo_path: "p.jpg",
      },
    });
    mockedCreateClient.mockResolvedValue({
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: "u1" } } } }) },
      from: vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single }) }) }),
    } as never);

    const domain = buildSessionDomain(fakeClient(vi.fn()), "legacy");

    await expect(domain.getCurrentMember()).resolves.toEqual({
      id: "u1",
      email: "legacy@example.com",
      name: "Legacy Member",
      role: "admin",
      adminRoles: ["operations"],
      isDeveloper: false,
      profilePhotoPath: "p.jpg",
    });
  });

  it("returns null when there is no session", async () => {
    mockedCreateClient.mockResolvedValue({
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: null } }) },
    } as never);

    const domain = buildSessionDomain(fakeClient(vi.fn()), "legacy");

    await expect(domain.getCurrentMember()).resolves.toBeNull();
  });
});
