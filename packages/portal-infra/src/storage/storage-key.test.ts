import { describe, expect, it } from "vitest";

import { extractStorageKey } from "./storage-key";

describe("extractStorageKey", () => {
  it("returns key from valid Supabase URL", () => {
    const url = "https://abc.supabase.co/storage/v1/object/public/photos/user-1/avatar.jpg";
    const key = extractStorageKey(url, "photos");
    expect(key).toBe("user-1/avatar.jpg");
  });

  it("returns null for non-Supabase URL", () => {
    const key = extractStorageKey("https://example.com/some/path.jpg", "photos");
    expect(key).toBeNull();
  });

  it("returns null for malformed URL", () => {
    const key = extractStorageKey("not-a-url", "photos");
    expect(key).toBeNull();
  });
});
