import type { Context } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getAllowedEmbedOrigins = vi.fn();
vi.mock("@playa-os/portal-infra/embed", () => ({
  getAllowedEmbedOrigins: (...args: unknown[]) => getAllowedEmbedOrigins(...args),
}));

import { resolveCorsOrigin } from "./cors-origin";

/** Minimal Hono Context stub exposing only what the CORS origin fn reads. */
function ctx(path: string, query: Record<string, string> = {}, headers: Record<string, string> = {}): Context {
  return {
    req: { path, query: (k: string) => query[k], header: (k: string) => headers[k.toLowerCase()] },
  } as unknown as Context;
}

const INTERNAL_PATH = "/api/v1/anything";
const EMBED_PATH = "/api/embed/v1/directory";

const PREVIEW_SUFFIX = "-example-team.vercel.app";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("PLAYAOS_PREVIEW_HOST_SUFFIX", PREVIEW_SUFFIX);
});

afterEach(() => vi.unstubAllEnvs());

describe("resolveCorsOrigin", () => {
  it("blocks a missing origin (never returns '*')", async () => {
    expect(await resolveCorsOrigin(undefined, ctx(INTERNAL_PATH))).toBeNull();
    expect(await resolveCorsOrigin("", ctx(INTERNAL_PATH))).toBeNull();
  });

  it("blocks an unparseable origin string", async () => {
    expect(await resolveCorsOrigin("not a url", ctx(EMBED_PATH))).toBeNull();
  });

  it.each([
    "https://playaos.app",
    "https://app.playaos.app",
    "https://auth.playaos.app",
    "https://foo.playaos.app",
    "https://playa-os-git-feature-example-team.vercel.app",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ])("reflects first-party origin %s on any route without a camp key", async (origin) => {
    expect(await resolveCorsOrigin(origin, ctx(EMBED_PATH))).toBe(origin);
    expect(await resolveCorsOrigin(origin, ctx(INTERNAL_PATH))).toBe(origin);
    expect(getAllowedEmbedOrigins).not.toHaveBeenCalled();
  });

  it.each(["https://example.com", "https://playaos.app.evil.test", "https://localhost.evil.com"])(
    "blocks third-party origin %s on a non-embed route",
    async (origin) => {
      expect(await resolveCorsOrigin(origin, ctx(INTERNAL_PATH))).toBeNull();
      expect(getAllowedEmbedOrigins).not.toHaveBeenCalled();
    },
  );

  describe("preview host suffix (PLAYAOS_PREVIEW_HOST_SUFFIX)", () => {
    const preview = "https://playa-os-git-feature-example-team.vercel.app";

    it("blocks preview origins when the suffix is unset", async () => {
      vi.stubEnv("PLAYAOS_PREVIEW_HOST_SUFFIX", "");
      expect(await resolveCorsOrigin(preview, ctx(INTERNAL_PATH))).toBeNull();
    });

    it("blocks a preview origin from a different team", async () => {
      expect(await resolveCorsOrigin("https://app-git-x-other-team.vercel.app", ctx(INTERNAL_PATH))).toBeNull();
    });

    it.each([".vercel.app", "vercel.app", "-team.example.com", "-"])(
      "ignores malformed suffix %s instead of widening the allowlist",
      async (suffix) => {
        vi.stubEnv("PLAYAOS_PREVIEW_HOST_SUFFIX", suffix);
        expect(await resolveCorsOrigin(preview, ctx(INTERNAL_PATH))).toBeNull();
        expect(await resolveCorsOrigin("https://anything.vercel.app", ctx(INTERNAL_PATH))).toBeNull();
      },
    );

    it("normalizes case and whitespace in the configured suffix", async () => {
      vi.stubEnv("PLAYAOS_PREVIEW_HOST_SUFFIX", "  -Example-Team.vercel.app ");
      expect(await resolveCorsOrigin(preview, ctx(INTERNAL_PATH))).toBe(preview);
    });
  });

  describe("embed route — per-camp-key gate", () => {
    it("reflects a third-party origin listed in the key's allowlist", async () => {
      getAllowedEmbedOrigins.mockResolvedValue(["https://mycamp.org", "*.other.org"]);
      expect(await resolveCorsOrigin("https://mycamp.org", ctx(EMBED_PATH, { camp_key: "pk_live_x" }))).toBe(
        "https://mycamp.org",
      );
      expect(await resolveCorsOrigin("https://www.other.org", ctx(EMBED_PATH, { camp_key: "pk_live_x" }))).toBe(
        "https://www.other.org",
      );
      expect(getAllowedEmbedOrigins).toHaveBeenCalledWith("pk_live_x");
    });

    it("blocks a third-party origin NOT in the key's allowlist", async () => {
      getAllowedEmbedOrigins.mockResolvedValue(["https://mycamp.org"]);
      expect(await resolveCorsOrigin("https://evil.com", ctx(EMBED_PATH, { camp_key: "pk_live_x" }))).toBeNull();
    });

    it("blocks when no camp_key is present on the request (e.g. the OPTIONS preflight)", async () => {
      expect(await resolveCorsOrigin("https://mycamp.org", ctx(EMBED_PATH))).toBeNull();
      expect(getAllowedEmbedOrigins).not.toHaveBeenCalled();
    });

    it("blocks an unknown / revoked key (allowlist resolves to null)", async () => {
      getAllowedEmbedOrigins.mockResolvedValue(null);
      expect(await resolveCorsOrigin("https://mycamp.org", ctx(EMBED_PATH, { camp_key: "pk_live_bad" }))).toBeNull();
    });

    it("blocks a key with an empty allowlist", async () => {
      getAllowedEmbedOrigins.mockResolvedValue([]);
      expect(await resolveCorsOrigin("https://mycamp.org", ctx(EMBED_PATH, { camp_key: "pk_live_x" }))).toBeNull();
    });

    it("blocks when the X-Camp-Key header disagrees with the ?camp_key query (key confusion)", async () => {
      getAllowedEmbedOrigins.mockResolvedValue(["https://mycamp.org"]);
      const c = ctx(EMBED_PATH, { camp_key: "pk_live_a" }, { "x-camp-key": "pk_live_b" });
      expect(await resolveCorsOrigin("https://mycamp.org", c)).toBeNull();
      expect(getAllowedEmbedOrigins).not.toHaveBeenCalled();
    });

    it("allows when the X-Camp-Key header matches the query key", async () => {
      getAllowedEmbedOrigins.mockResolvedValue(["https://mycamp.org"]);
      const c = ctx(EMBED_PATH, { camp_key: "pk_live_a" }, { "x-camp-key": "pk_live_a" });
      expect(await resolveCorsOrigin("https://mycamp.org", c)).toBe("https://mycamp.org");
    });

    it("cannot be used to probe key validity — unknown key and unauthorized origin look identical", async () => {
      getAllowedEmbedOrigins.mockResolvedValueOnce(null); // unknown key
      const unknownKey = await resolveCorsOrigin("https://mycamp.org", ctx(EMBED_PATH, { camp_key: "pk_live_bad" }));
      getAllowedEmbedOrigins.mockResolvedValueOnce(["https://other.org"]); // valid key, wrong origin
      const wrongOrigin = await resolveCorsOrigin("https://mycamp.org", ctx(EMBED_PATH, { camp_key: "pk_live_x" }));
      expect(unknownKey).toBeNull();
      expect(wrongOrigin).toBeNull();
      expect(unknownKey).toBe(wrongOrigin);
    });
  });
});
