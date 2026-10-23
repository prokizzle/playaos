import { afterEach, describe, expect, it, vi } from "vitest";

import { normalizeStoragePublicUrl } from "./storage";

describe("normalizeStoragePublicUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns the original public URL when no project URL is configured", () => {
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");

    expect(normalizeStoragePublicUrl("https://internal/storage/v1/object/public/photos/user.jpg")).toBe(
      "https://internal/storage/v1/object/public/photos/user.jpg",
    );
  });

  it("keeps URLs that already use the configured project origin", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://public.supabase.co");

    expect(normalizeStoragePublicUrl("https://public.supabase.co/storage/v1/object/public/photos/user.jpg")).toBe(
      "https://public.supabase.co/storage/v1/object/public/photos/user.jpg",
    );
  });

  it("rewrites internal storage origins while preserving path, query, and hash", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://public.supabase.co");

    expect(
      normalizeStoragePublicUrl("http://kong:8000/storage/v1/object/public/photos/user.jpg?download=1#avatar"),
    ).toBe("https://public.supabase.co/storage/v1/object/public/photos/user.jpg?download=1#avatar");
  });

  it("returns malformed public URLs unchanged", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://public.supabase.co");

    expect(normalizeStoragePublicUrl("not a valid url")).toBe("not a valid url");
  });
});
