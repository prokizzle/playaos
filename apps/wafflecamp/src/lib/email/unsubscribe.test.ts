// src/lib/email/unsubscribe.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock jose before importing the module
vi.mock("jose", () => ({
  SignJWT: class {
    setProtectedHeader() {
      return this;
    }
    setExpirationTime() {
      return this;
    }
    async sign() {
      return "mock-token";
    }
  },
  jwtVerify: vi.fn(),
}));

import { jwtVerify } from "jose";

vi.mock("@/lib/app-url", () => ({
  getAppUrl: () => "https://wafflecamp.com",
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

import {
  generateUnsubscribeToken,
  generateUnsubscribeUrl,
  verifyUnsubscribeToken,
  withUnsubscribeUrl,
} from "./unsubscribe";

describe("unsubscribe tokens", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("generates a token for a user ID", async () => {
    const token = await generateUnsubscribeToken("user-123");
    expect(token).toBe("mock-token");
  });

  it("verifies a valid token and returns user ID", async () => {
    vi.mocked(jwtVerify).mockResolvedValue({
      payload: { sub: "user-123", type: "unsubscribe" },
      protectedHeader: { alg: "HS256" },
    });

    const userId = await verifyUnsubscribeToken("valid-token");
    expect(userId).toBe("user-123");
  });

  it("returns null for invalid token", async () => {
    vi.mocked(jwtVerify).mockRejectedValue(new Error("Invalid token"));

    const userId = await verifyUnsubscribeToken("invalid-token");
    expect(userId).toBeNull();
  });

  it("returns null for wrong token type", async () => {
    vi.mocked(jwtVerify).mockResolvedValue({
      payload: { sub: "user-123", type: "other" },
      protectedHeader: { alg: "HS256" },
    });

    const userId = await verifyUnsubscribeToken("wrong-type-token");
    expect(userId).toBeNull();
  });

  it("throws when SUPABASE_JWT_SECRET is missing in production", async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    const originalSecret = process.env.SUPABASE_JWT_SECRET;

    vi.stubEnv("NODE_ENV", "production");
    delete process.env.SUPABASE_JWT_SECRET;

    await expect(generateUnsubscribeToken("user-123")).rejects.toThrow("SUPABASE_JWT_SECRET is required in production");

    vi.stubEnv("NODE_ENV", originalNodeEnv);
    if (originalSecret !== undefined) process.env.SUPABASE_JWT_SECRET = originalSecret;
  });
});

describe("generateUnsubscribeUrl", () => {
  it("returns the full unsubscribe URL", () => {
    const url = generateUnsubscribeUrl("user-123", "my-token");
    expect(url).toBe("https://wafflecamp.com/api/unsubscribe?token=my-token");
  });
});

interface ContentWithUnsubscribe {
  subject: string;
  unsubscribeUrl?: string;
}

describe("withUnsubscribeUrl", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null when baseContent is null", async () => {
    const result = await withUnsubscribeUrl(null, "user-123");
    expect(result).toBeNull();
  });

  it("returns baseContent unchanged when userId is not provided", async () => {
    const content: ContentWithUnsubscribe = { subject: "Hello" };
    const result = await withUnsubscribeUrl(content);
    expect(result).toBe(content);
  });

  it("returns baseContent with unsubscribeUrl on success", async () => {
    const content: ContentWithUnsubscribe = { subject: "Hello" };
    const result = await withUnsubscribeUrl(content, "user-123");
    expect(result).toEqual({
      subject: "Hello",
      unsubscribeUrl: "https://wafflecamp.com/api/unsubscribe?token=mock-token",
    });
  });

  it("returns baseContent unchanged when token generation throws", async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    const originalSecret = process.env.SUPABASE_JWT_SECRET;

    vi.stubEnv("NODE_ENV", "production");
    delete process.env.SUPABASE_JWT_SECRET;

    const content: ContentWithUnsubscribe = { subject: "Hello" };
    const result = await withUnsubscribeUrl(content, "user-123");
    expect(result).toBe(content);

    vi.stubEnv("NODE_ENV", originalNodeEnv);
    if (originalSecret !== undefined) process.env.SUPABASE_JWT_SECRET = originalSecret;
  });
});
