import { cookies } from "next/headers";

import { describe, expect, it, vi } from "vitest";

import { createClient } from "@/lib/supabase/server";

import { ActionError, AuthError, NotFoundError } from "./errors";
import { requireAuth, unwrap, unwrapMutation } from "./helpers";

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(),
}));

describe("helpers", () => {
  describe("requireAuth", () => {
    it("returns user when authenticated", async () => {
      const mockUser = { id: "user-123", email: "test@example.com" };
      vi.mocked(createClient).mockResolvedValue({
        auth: {
          getUser: vi.fn().mockResolvedValue({ data: { user: mockUser } }),
        },
      } as unknown as Awaited<ReturnType<typeof createClient>>);

      const user = await requireAuth();

      expect(user).toEqual(mockUser);
    });

    it("throws AuthError when not authenticated", async () => {
      vi.mocked(createClient).mockResolvedValue({
        auth: {
          getUser: vi.fn().mockResolvedValue({ data: { user: null } }),
        },
      } as unknown as Awaited<ReturnType<typeof createClient>>);

      await expect(requireAuth()).rejects.toThrow(AuthError);
      await expect(requireAuth()).rejects.toThrow("Not authenticated");
    });

    it("clears sb- cookies when error is refresh_token_not_found then throws AuthError", async () => {
      const set = vi.fn();
      vi.mocked(cookies).mockResolvedValue({
        getAll: () => [
          { name: "sb-foo", value: "x" },
          { name: "other", value: "y" },
        ],
        set: set,
      } as unknown as Awaited<ReturnType<typeof cookies>>);

      vi.mocked(createClient).mockResolvedValue({
        auth: {
          getUser: vi.fn().mockResolvedValue({
            data: { user: null },
            error: { code: "refresh_token_not_found", message: "Invalid refresh" },
          }),
        },
      } as unknown as Awaited<ReturnType<typeof createClient>>);

      await expect(requireAuth()).rejects.toThrow(AuthError);
      expect(set).toHaveBeenCalledWith("sb-foo", "", { maxAge: 0, domain: undefined, path: "/" });
    });

    it("clears sb- cookies when error is bad_jwt then throws AuthError", async () => {
      const set = vi.fn();
      vi.mocked(cookies).mockResolvedValue({
        getAll: () => [{ name: "sb-token", value: "jwt" }],
        set: set,
      } as unknown as Awaited<ReturnType<typeof cookies>>);

      vi.mocked(createClient).mockResolvedValue({
        auth: {
          getUser: vi.fn().mockResolvedValue({
            data: { user: null },
            error: { code: "bad_jwt", message: "Bad JWT" },
          }),
        },
      } as unknown as Awaited<ReturnType<typeof createClient>>);

      await expect(requireAuth()).rejects.toThrow(AuthError);
      expect(set).toHaveBeenCalledWith("sb-token", "", { maxAge: 0, domain: undefined, path: "/" });
    });

    it("clears sb- cookies when error is invalid refresh token then throws AuthError", async () => {
      const set = vi.fn();
      vi.mocked(cookies).mockResolvedValue({
        getAll: () => [{ name: "sb-token", value: "jwt" }],
        set: set,
      } as unknown as Awaited<ReturnType<typeof cookies>>);

      vi.mocked(createClient).mockResolvedValue({
        auth: {
          getUser: vi.fn().mockResolvedValue({
            data: { user: null },
            error: { code: "invalid_grant", message: "Invalid Refresh Token: Already used" },
          }),
        },
      } as unknown as Awaited<ReturnType<typeof createClient>>);

      await expect(requireAuth()).rejects.toThrow(AuthError);
      expect(set).toHaveBeenCalledWith("sb-token", "", { maxAge: 0, domain: undefined, path: "/" });
    });

    it("uses .wafflecamp.com cookie domain in production", async () => {
      const originalNodeEnv = process.env.NODE_ENV;
      vi.stubEnv("NODE_ENV", "production");
      vi.resetModules();

      // Re-apply mocks for the fresh module load
      const { createClient: freshCreateClient } = await import("@/lib/supabase/server");
      const { cookies: freshCookies } = await import("next/headers");
      const { requireAuth: freshRequireAuth } = await import("./helpers");

      const set = vi.fn();
      vi.mocked(freshCookies).mockResolvedValue({
        getAll: () => [{ name: "sb-session", value: "v" }],
        set,
      } as unknown as Awaited<ReturnType<typeof cookies>>);

      vi.mocked(freshCreateClient).mockResolvedValue({
        auth: {
          getUser: vi.fn().mockResolvedValue({
            data: { user: null },
            error: { code: "bad_jwt", message: "Bad JWT" },
          }),
        },
      } as unknown as Awaited<ReturnType<typeof freshCreateClient>>);

      await expect(freshRequireAuth()).rejects.toThrow("Not authenticated");
      expect(set).toHaveBeenCalledWith("sb-session", "", { maxAge: 0, domain: ".wafflecamp.com", path: "/" });

      vi.stubEnv("NODE_ENV", originalNodeEnv);
      vi.resetModules();
    });

    it("swallows error when cookieStore.set throws (e.g. Server Component)", async () => {
      vi.mocked(cookies).mockResolvedValue({
        getAll: () => [{ name: "sb-x", value: "v" }],
        set: () => {
          throw new Error("read-only");
        },
      } as unknown as Awaited<ReturnType<typeof cookies>>);

      vi.mocked(createClient).mockResolvedValue({
        auth: {
          getUser: vi.fn().mockResolvedValue({
            data: { user: null },
            error: { code: "bad_jwt", message: "Bad JWT" },
          }),
        },
      } as unknown as Awaited<ReturnType<typeof createClient>>);

      await expect(requireAuth()).rejects.toThrow(AuthError);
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
