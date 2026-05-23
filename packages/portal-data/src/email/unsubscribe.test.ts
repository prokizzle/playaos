// src/lib/email/unsubscribe.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../config/app-url", () => ({
  getAppUrl: vi.fn().mockReturnValue("https://app.example.com"),
}));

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

import { generateUnsubscribeToken, generateUnsubscribeUrl, verifyUnsubscribeToken } from "./unsubscribe";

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
});

describe("generateUnsubscribeUrl", () => {
  it("returns a URL with the token as a query param", () => {
    const url = generateUnsubscribeUrl("user-123", "my-token");
    expect(url).toBe("https://app.example.com/api/unsubscribe?token=my-token");
  });
});
