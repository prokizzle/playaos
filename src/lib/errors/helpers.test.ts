import { describe, expect, it, vi } from "vitest";

import { AuthError, NotFoundError } from "./errors";
import { requireAuth, unwrapQuery } from "./helpers";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      profiles: {
        findFirst: vi.fn(),
      },
    },
  },
}));

vi.mock("@/lib/drizzle/schema/schema", () => ({
  profiles: Symbol("profiles"),
}));

import { auth } from "@clerk/nextjs/server";

import { db } from "@/lib/drizzle";

describe("requireAuth", () => {
  it("returns user { id, email, role, clerkUserId } when auth succeeds and profile found", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk-user-123" } as Awaited<ReturnType<typeof auth>>);
    vi.mocked(db.query.profiles.findFirst).mockResolvedValue({
      id: "profile-456",
      email: "test@example.com",
      role: "member",
      clerkUserId: "clerk-user-123",
    } as Awaited<ReturnType<typeof db.query.profiles.findFirst>>);

    const user = await requireAuth();

    expect(user).toEqual({
      id: "profile-456",
      email: "test@example.com",
      role: "member",
      clerkUserId: "clerk-user-123",
    });
  });

  it("throws AuthError when auth() returns no userId", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: null } as Awaited<ReturnType<typeof auth>>);

    await expect(requireAuth()).rejects.toThrow(AuthError);
  });

  it("throws AuthError('Profile not found') when profile not found in DB", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk-user-999" } as Awaited<ReturnType<typeof auth>>);
    vi.mocked(db.query.profiles.findFirst).mockResolvedValue(undefined);

    await expect(requireAuth()).rejects.toThrow(AuthError);
    await expect(requireAuth()).rejects.toThrow("Profile not found");
  });
});

describe("unwrapQuery", () => {
  it("returns the value when present", () => {
    const obj = { id: "abc", name: "test" };
    expect(unwrapQuery(obj, "Resource")).toBe(obj);
  });

  it("throws NotFoundError when result is null", () => {
    expect(() => unwrapQuery(null, "Profile")).toThrow(NotFoundError);
    expect(() => unwrapQuery(null, "Profile")).toThrow("Profile");
  });

  it("throws NotFoundError when result is undefined", () => {
    expect(() => unwrapQuery(undefined, "Record")).toThrow(NotFoundError);
    expect(() => unwrapQuery(undefined, "Record")).toThrow("Record");
  });
});
