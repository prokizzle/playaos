import { describe, expect, it, vi } from "vitest";

import { verifyToken } from "./auth";

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({
    auth: {
      getUser: vi.fn(async (token: string) => {
        if (token === "good-token") {
          return { data: { user: { id: "user-1", email: "a@b.c" } }, error: null };
        }
        return { data: { user: null }, error: { message: "bad" } };
      }),
    },
  })),
}));

describe("verifyToken", () => {
  it("returns undefined when no bearer token", async () => {
    const result = await verifyToken(new Request("http://x"), undefined);
    expect(result).toBeUndefined();
  });

  it("returns undefined for invalid token", async () => {
    const result = await verifyToken(new Request("http://x"), "bad-token");
    expect(result).toBeUndefined();
  });

  it("returns AuthInfo with userId for valid token", async () => {
    const result = await verifyToken(new Request("http://x"), "good-token");
    expect(result).toMatchObject({
      token: "good-token",
      clientId: "supabase",
      extra: { userId: "user-1" },
    });
  });
});
