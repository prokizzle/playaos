import { beforeEach, describe, expect, it, vi } from "vitest";

import { hashCampKey, resolveCampKey } from "./camp-key";
import { createHash } from "node:crypto";

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      apiKeys: {
        findFirst: vi.fn(),
      },
    },
  },
}));

const { db } = await import("@/lib/drizzle");
const mockFindFirst = vi.mocked(db.query.apiKeys.findFirst);

describe("hashCampKey", () => {
  it("returns SHA-256 hex of the raw key", () => {
    const key = "pk_live_abc123";
    const expected = createHash("sha256").update(key).digest("hex");
    expect(hashCampKey(key)).toBe(expected);
  });

  it("is deterministic — same key produces the same hash", () => {
    expect(hashCampKey("pk_live_x")).toBe(hashCampKey("pk_live_x"));
  });

  it("different keys produce different hashes", () => {
    expect(hashCampKey("pk_live_a")).not.toBe(hashCampKey("pk_live_b"));
  });
});

describe("resolveCampKey", () => {
  beforeEach(() => {
    mockFindFirst.mockReset();
  });

  it("returns orgId for a valid pk_live_ key", async () => {
    mockFindFirst.mockResolvedValue({ orgId: "org-123" });
    expect(await resolveCampKey("pk_live_validkey")).toBe("org-123");
  });

  it("returns orgId for a valid pk_test_ key", async () => {
    mockFindFirst.mockResolvedValue({ orgId: "org-456" });
    expect(await resolveCampKey("pk_test_validkey")).toBe("org-456");
  });

  it("returns null when DB returns no row (key not found or revoked)", async () => {
    mockFindFirst.mockResolvedValue(undefined);
    expect(await resolveCampKey("pk_live_unknown")).toBeNull();
  });

  it("returns null for null input", async () => {
    expect(await resolveCampKey(null)).toBeNull();
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("returns null for undefined input", async () => {
    expect(await resolveCampKey(undefined)).toBeNull();
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("returns null for empty string", async () => {
    expect(await resolveCampKey("")).toBeNull();
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("returns null for a Clerk JWT accidentally sent as a camp key", async () => {
    const clerkJwt = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1c2VyXzEyMyJ9.sig";
    expect(await resolveCampKey(clerkJwt)).toBeNull();
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("returns null for a key with wrong prefix", async () => {
    expect(await resolveCampKey("sk_live_secret")).toBeNull();
    expect(mockFindFirst).not.toHaveBeenCalled();
  });
});
