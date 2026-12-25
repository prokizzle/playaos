import { afterEach, describe, expect, it, vi } from "vitest";

const mockGetMarketingSiteUrl = vi.hoisted(() => vi.fn(() => "https://playaos.app"));

vi.mock("@/lib/marketing/app-url", () => ({
  getMarketingSiteUrl: mockGetMarketingSiteUrl,
}));

import { GET as getLlmsTxt } from "./llms.txt/route";
import robots from "./robots";
import sitemap from "./sitemap";

/** Public marketing routes that must stay indexed for AI/SEO discoverability. */
const REQUIRED_MARKETING_PATHS = [
  "/",
  "/features",
  "/ai",
  "/developers",
  "/agents",
  "/packing",
  "/marketplace",
  "/directory",
  "/about",
  "/blog",
  "/support",
  "/terms",
  "/privacy",
] as const;

describe("marketing sitemap", () => {
  afterEach(() => {
    mockGetMarketingSiteUrl.mockReset();
    mockGetMarketingSiteUrl.mockReturnValue("https://playaos.app");
  });

  it("lists every public marketing page under the marketing origin", async () => {
    const entries = await sitemap();
    const urls = entries.map((entry) => entry.url);

    for (const path of REQUIRED_MARKETING_PATHS) {
      const expected = path === "/" ? "https://playaos.app" : `https://playaos.app${path}`;
      expect(urls).toContain(expected);
    }
  });

  it("does not advertise the retired event and art browsers", async () => {
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls).not.toContain("https://playaos.app/events");
    expect(urls).not.toContain("https://playaos.app/art");
  });

  it("does not advertise the retired pricing page", async () => {
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls).not.toContain("https://playaos.app/pricing");
  });

  it("never uses the platform console origin — sitemap base must be marketing-only", async () => {
    mockGetMarketingSiteUrl.mockReturnValue("https://playaos.app");
    const urls = (await sitemap()).map((entry) => entry.url);

    expect(urls.every((url) => url.startsWith("https://playaos.app"))).toBe(true);
    expect(urls.some((url) => url.includes("app.playaos.app"))).toBe(false);
  });
});

describe("marketing robots.txt", () => {
  afterEach(() => {
    mockGetMarketingSiteUrl.mockReset();
    mockGetMarketingSiteUrl.mockReturnValue("https://playaos.app");
  });

  it("allows all crawlers and points host/sitemap at the marketing origin", () => {
    expect(robots()).toEqual({
      rules: {
        userAgent: "*",
        allow: "/",
      },
      host: "https://playaos.app",
      sitemap: "https://playaos.app/sitemap.xml",
    });
  });
});

describe("/llms.txt route", () => {
  it("serves the repo-root llms.txt guide as plain text", async () => {
    const response = await getLlmsTxt();

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");

    const body = await response.text();
    expect(body.startsWith("# PlayaOS")).toBe(true);
    expect(body).toContain("The Four Gifts");
  });
});
