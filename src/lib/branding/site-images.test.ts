import { describe, expect, it } from "vitest";

import { getHeroProps, getLogoProps } from "./site-images";

describe("getLogoProps", () => {
  it("returns org logo from allowed host", () => {
    const result = getLogoProps({
      logoUrl: "https://abc123.public.blob.vercel-storage.com/logo.png",
      name: "Demo",
    });
    expect(result.src).toBe("https://abc123.public.blob.vercel-storage.com/logo.png");
    expect(result.alt).toBe("Demo logo");
  });

  it("returns org logo from relative path", () => {
    const result = getLogoProps({ logoUrl: "/uploads/logo.png", name: "Demo" });
    expect(result.src).toBe("/uploads/logo.png");
  });

  it("returns org logo from a Supabase Storage public URL", () => {
    const url = "https://exampleprojectrefaaa.supabase.co/storage/v1/object/public/branding/org/logo-1.png";
    const result = getLogoProps({ logoUrl: url, name: "Demo" });
    expect(result.src).toBe(url);
  });

  it("falls back to default for disallowed host", () => {
    const result = getLogoProps({ logoUrl: "https://evil.com/logo.png", name: "Demo" });
    expect(result.src).toBe("/logo-nav.png");
  });

  it("falls back to default when no org logo", () => {
    const result = getLogoProps({ logoUrl: null, name: "Demo" });
    expect(result.src).toBe("/logo-nav.png");
  });

  it("falls back to default when called with no args", () => {
    const result = getLogoProps();
    expect(result.src).toBe("/logo-nav.png");
    expect(result.alt).toBe("Logo");
  });
});

describe("getHeroProps", () => {
  it("returns org hero from allowed host", () => {
    const result = getHeroProps({
      heroUrl: "https://abc123.public.blob.vercel-storage.com/hero.webp",
      name: "Demo",
    });
    expect(result.src).toBe("https://abc123.public.blob.vercel-storage.com/hero.webp");
    expect(result.alt).toBe("Demo hero");
  });

  it("falls back to default for disallowed host", () => {
    const result = getHeroProps({ heroUrl: "https://cdn.example.com/hero.webp", name: "Demo" });
    expect(result.src).toBe("/hero-playa.webp");
  });

  it("falls back to default when no org hero", () => {
    const result = getHeroProps({ heroUrl: null, name: "Demo" });
    expect(result.src).toBe("/hero-playa.webp");
  });
});
