import { describe, expect, it, vi } from "vitest";

import { ActionError, AuthError, NotFoundError } from "./errors";
import { requireAuth, unwrap, unwrapMutation } from "./helpers";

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

describe("helpers", () => {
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

  describe("unwrap", () => {
    it("returns data when no error and data exists", () => {
      const result = { data: { id: "123", name: "Test" }, error: null };

      const data = unwrap(result, "Shelter");

      expect(data).toEqual({ id: "123", name: "Test" });
    });

    it("throws ActionError with DATABASE code when error exists", () => {
      const result = { data: null, error: { message: "Connection failed" } };

      expect(() => unwrap(result, "Shelter")).toThrow(ActionError);
      expect(() => unwrap(result, "Shelter")).toThrow("Connection failed");
    });

    it("throws NotFoundError when data is null and no error", () => {
      const result = { data: null, error: null };

      expect(() => unwrap(result, "Shelter")).toThrow(NotFoundError);
      expect(() => unwrap(result, "Shelter")).toThrow("Shelter not found");
    });
  });

  describe("unwrapMutation", () => {
    it("returns void when no error", () => {
      const result = { error: null };

      expect(() => unwrapMutation(result)).not.toThrow();
    });

    it("throws ActionError with DATABASE code when error exists", () => {
      const result = { error: { message: "Constraint violation" } };

      expect(() => unwrapMutation(result)).toThrow(ActionError);
      expect(() => unwrapMutation(result)).toThrow("Constraint violation");
    });
  });
});
