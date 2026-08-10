import { describe, expect, it } from "vitest";

import { applyImageTransform, avatarImageUrl } from "./image-transform";

const SUPABASE = "https://abc.supabase.co/storage/v1/object/public/photos/user-1.jpg";

describe("applyImageTransform", () => {
  it("rewrites object/public to render/image/public with transform params", () => {
    const out = applyImageTransform(SUPABASE, {
      width: 80,
      height: 80,
      resize: "cover",
      format: "webp",
      quality: 75,
    });
    expect(out).toContain("/storage/v1/render/image/public/photos/user-1.jpg");
    expect(out).toContain("width=80");
    expect(out).toContain("height=80");
    expect(out).toContain("resize=cover");
    expect(out).toContain("format=webp");
    expect(out).toContain("quality=75");
  });

  it("passes through Gravatar and non-storage URLs", () => {
    const g = "https://www.gravatar.com/avatar/abc?s=64";
    expect(applyImageTransform(g, { width: 80 })).toBe(g);
  });

  it("passes through empty/invalid", () => {
    expect(applyImageTransform("", { width: 80 })).toBe("");
    expect(applyImageTransform("not-a-url", { width: 80 })).toBe("not-a-url");
  });

  it("merges format/quality onto an existing render/image URL (SDK transform path)", () => {
    const sdk = "https://abc.supabase.co/storage/v1/render/image/public/photos/x.jpg?width=200&height=100";
    const out = applyImageTransform(sdk, {
      width: 200,
      height: 100,
      resize: "cover",
      format: "webp",
      quality: 75,
    });
    expect(out).toContain("/render/image/public/photos/x.jpg");
    expect(out).toContain("format=webp");
    expect(out).toContain("quality=75");
    expect(out).toContain("resize=cover");
  });
});

describe("avatarImageUrl", () => {
  it("requests square WebP cover at avatar size px", () => {
    const out = avatarImageUrl(SUPABASE, "sm");
    expect(out).toContain("width=64");
    expect(out).toContain("height=64");
    expect(out).toContain("format=webp");
    expect(out).toContain("resize=cover");
  });

  it("returns null for empty", () => {
    expect(avatarImageUrl(null)).toBeNull();
    expect(avatarImageUrl("  ")).toBeNull();
  });
});
