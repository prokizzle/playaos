import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockCreateClient, mockRedirect, mockGetMemberDuesStatus } = vi.hoisted(() => ({
  mockCreateClient: vi.fn(),
  mockRedirect: vi.fn(),
  mockGetMemberDuesStatus: vi.fn(),
}));

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));

vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    mockRedirect(path);
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => mockCreateClient() }));
vi.mock("@/lib/storyblok/pay-dues", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/storyblok/pay-dues")>()),
  getPayDuesStory: vi.fn().mockResolvedValue(null),
  getPayDuesStepStory: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/payments/member-dues-status", () => ({
  getMemberDuesStatus: (...args: unknown[]) => mockGetMemberDuesStatus(...args),
}));
vi.mock("./actions", () => ({ saveDuesTier: vi.fn() }));

import PayDuesPage from "./page";

describe("PayDuesPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateClient.mockResolvedValue({ auth: { getUser: () => Promise.resolve({ data: { user: null } }) } });
  });

  afterEach(() => {
    backendFlag.backend = "legacy";
    vi.unstubAllEnvs();
  });

  it("legacy: reads the session from the legacy Supabase client", async () => {
    await expect(PayDuesPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockCreateClient).toHaveBeenCalled();
    expect(mockRedirect).toHaveBeenCalledWith("/login");
  });

  it("playaos: links out to the PlayaOS portal without touching the legacy database", async () => {
    backendFlag.backend = "playaos";
    vi.stubEnv("NEXT_PUBLIC_PLAYAOS_ORG_SLUG", "wafflecamp");

    await expect(PayDuesPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("https://wafflecamp.playaos.app/member/pay-dues");
    expect(mockCreateClient).not.toHaveBeenCalled();
    expect(mockGetMemberDuesStatus).not.toHaveBeenCalled();
  });
});
