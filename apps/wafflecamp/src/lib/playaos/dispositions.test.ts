// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));

const navigation = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next/navigation", () => navigation);

import { hiddenUnderPlayaos, notFoundUnderPlayaos, playaosPortalOrigin, redirectToPlayaosPortal } from "./dispositions";

describe("ADR-103 dispositions", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_PLAYAOS_ORG_SLUG", "wafflecamp");
  });

  afterEach(() => {
    backendFlag.backend = "legacy";
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  describe("on legacy", () => {
    it("are all no-ops", () => {
      expect(() => redirectToPlayaosPortal("/admin/calendar")).not.toThrow();
      expect(() => notFoundUnderPlayaos()).not.toThrow();
      expect(hiddenUnderPlayaos()).toBeNull();
      expect(navigation.redirect).not.toHaveBeenCalled();
      expect(navigation.notFound).not.toHaveBeenCalled();
    });
  });

  describe("on playaos", () => {
    beforeEach(() => {
      backendFlag.backend = "playaos";
    });

    it("redirects link-out pages to the camp portal", () => {
      expect(() => redirectToPlayaosPortal("/admin/calendar")).toThrow(
        "NEXT_REDIRECT:https://wafflecamp.playaos.app/admin/calendar",
      );
    });

    it("404s hidden pages", () => {
      expect(() => notFoundUnderPlayaos()).toThrow("NEXT_NOT_FOUND");
    });

    it("404s hidden route handlers", async () => {
      const response = hiddenUnderPlayaos();
      expect(response?.status).toBe(404);
      expect(await response?.json()).toEqual({ error: "Not found" });
    });
  });
});

describe("playaosPortalOrigin", () => {
  afterEach(() => {
    backendFlag.backend = "legacy";
    vi.unstubAllEnvs();
  });

  it("is null on legacy and the camp portal origin under playaos", () => {
    expect(playaosPortalOrigin()).toBeNull();
    backendFlag.backend = "playaos";
    vi.stubEnv("NEXT_PUBLIC_PLAYAOS_ORG_SLUG", "wafflecamp");
    expect(playaosPortalOrigin()).toBe("https://wafflecamp.playaos.app");
  });
});
