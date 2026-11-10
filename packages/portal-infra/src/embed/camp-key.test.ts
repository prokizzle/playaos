import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CAMP_KEY_CACHE_NULL_TTL_MS,
  CAMP_KEY_CACHE_TTL_MS,
  clearCampKeyCache,
  hashCampKey,
  resolveCampKey,
} from "./camp-key";
import { createHash } from "node:crypto";

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      campKeys: {
        findFirst: vi.fn(),
      },
    },
  },
}));

const { dbAdmin } = await import("@playa-os/db/client");
const mockFindFirst = vi.mocked(dbAdmin.query.campKeys.findFirst);

/** A full camp_keys row; resolveCampKey reads only orgId. */
function campKeyRow(orgId: string) {
  return {
    id: "key-1",
    orgId,
    key: "hashed",
    name: "Default",
    createdAt: "2026-01-01T00:00:00Z",
    revokedAt: null,
    allowedEmbedOrigins: null,
  };
}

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
    clearCampKeyCache();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns orgId for a valid plaintext camp key", async () => {
    mockFindFirst.mockResolvedValue(campKeyRow("org-123"));
    expect(await resolveCampKey("pk_live_validkey")).toBe("org-123");
    expect(mockFindFirst).toHaveBeenCalled();
  });

  it("returns orgId for a valid pk_test_ key", async () => {
    mockFindFirst.mockResolvedValue(campKeyRow("org-456"));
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

  it("returns null for a JWT accidentally sent as a camp key", async () => {
    const jwt = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1c2VyXzEyMyJ9.sig";
    expect(await resolveCampKey(jwt)).toBeNull();
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("returns null for a key with wrong prefix", async () => {
    expect(await resolveCampKey("sk_live_secret")).toBeNull();
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("returns cached orgId on subsequent calls without hitting the DB again", async () => {
    mockFindFirst.mockResolvedValue(campKeyRow("org-cached"));
    const key = "pk_live_cached";
    expect(await resolveCampKey(key)).toBe("org-cached");
    expect(await resolveCampKey(key)).toBe("org-cached");
    expect(mockFindFirst).toHaveBeenCalledTimes(1);
  });

  it("caches null resolutions briefly — DB is not called again within the short TTL", async () => {
    vi.useFakeTimers();
    mockFindFirst.mockResolvedValue(undefined);
    const key = "pk_live_notfound";
    expect(await resolveCampKey(key)).toBeNull();
    expect(await resolveCampKey(key)).toBeNull();
    expect(mockFindFirst).toHaveBeenCalledTimes(1);
  });

  it("re-fetches null resolution after short TTL expires", async () => {
    vi.useFakeTimers();
    mockFindFirst.mockResolvedValue(undefined);
    const key = "pk_live_notfound2";
    expect(await resolveCampKey(key)).toBeNull();
    vi.advanceTimersByTime(CAMP_KEY_CACHE_NULL_TTL_MS + 1);
    mockFindFirst.mockResolvedValue(undefined);
    expect(await resolveCampKey(key)).toBeNull();
    expect(mockFindFirst).toHaveBeenCalledTimes(2);
  });

  it("re-fetches from DB after valid cache TTL expires", async () => {
    vi.useFakeTimers();
    mockFindFirst.mockResolvedValue(campKeyRow("org-ttl"));
    const key = "pk_live_ttl";
    expect(await resolveCampKey(key)).toBe("org-ttl");
    expect(mockFindFirst).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(CAMP_KEY_CACHE_TTL_MS + 1);

    mockFindFirst.mockResolvedValue(campKeyRow("org-ttl"));
    expect(await resolveCampKey(key)).toBe("org-ttl");
    expect(mockFindFirst).toHaveBeenCalledTimes(2);
  });

  it("different keys are cached independently", async () => {
    mockFindFirst.mockResolvedValueOnce(campKeyRow("org-a")).mockResolvedValueOnce(campKeyRow("org-b"));
    expect(await resolveCampKey("pk_live_keya")).toBe("org-a");
    expect(await resolveCampKey("pk_live_keyb")).toBe("org-b");
    // Second round: both served from cache
    expect(await resolveCampKey("pk_live_keya")).toBe("org-a");
    expect(await resolveCampKey("pk_live_keyb")).toBe("org-b");
    expect(mockFindFirst).toHaveBeenCalledTimes(2);
  });
});
