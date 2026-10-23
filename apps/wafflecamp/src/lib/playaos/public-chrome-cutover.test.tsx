// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  legacy: vi.fn(() => {
    throw new Error("LEGACY_PATH");
  }),
  current: vi.fn().mockResolvedValue({ id: "member", role: "member", adminRoles: [], isDeveloper: false }),
  profile: vi.fn().mockResolvedValue({ role: "member", status: "active" }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.legacy }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos" }));
vi.mock("@/lib/playaos", () => ({
  getCurrentMember: mocks.current,
  getPlayaos: () => ({ members: { getById: mocks.profile } }),
}));
vi.mock("@/lib/playaos/token", () => ({ getMemberToken: async () => "token" }));
vi.mock("next/headers", () => ({ draftMode: async () => ({ isEnabled: false }) }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next-sanity/visual-editing", () => ({ VisualEditing: () => null }));
vi.mock("@/lib/sanity/live", () => ({ SanityLive: () => null, sanityFetch: async () => ({ data: null }) }));
vi.mock("@/lib/sanity/client", () => ({ sanityFetch: async () => ({ data: null }) }));
vi.mock("@/lib/sanity/feature-flag", () => ({ isMarketingSiteEnabled: () => false }));
vi.mock("@/lib/storyblok/landing", () => ({
  getLandingStory: async () => ({ content: { sections: [] } }),
  LANDING_DEFAULTS: { hero: { perks: [] } },
}));
vi.mock("@/app/(external)/marketing-home", () => ({ MarketingHomePage: () => null }));
vi.mock("@/app/(external)/blocks", () => ({ LandingSections: () => null }));
vi.mock("@/app/(marketing)/components/marketing-nav", () => ({ MarketingNav: () => null }));
vi.mock("@/app/(marketing)/components/marketing-footer", () => ({ MarketingFooter: () => null }));
beforeEach(() => vi.clearAllMocks());
describe("public chrome uses PlayaOS session", () => {
  it("renders signed-in marketing chrome without a legacy profile read", async () => {
    const { MarketingSiteShell } = await import("@/app/(marketing)/components/marketing-site-shell");
    await expect(MarketingSiteShell({ children: null })).resolves.toBeTruthy();
    expect(mocks.current).toHaveBeenCalled();
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("renders the home dashboard banner using the PlayaOS member", async () => {
    const { default: page } = await import("@/app/(external)/page");
    await expect(page()).resolves.toBeTruthy();
    expect(mocks.current).toHaveBeenCalled();
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
});
