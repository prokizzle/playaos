import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockCreateClient, mockRedirect, mockGetMemberDuesStatus } = vi.hoisted(() => ({
  mockCreateClient: vi.fn(),
  mockRedirect: vi.fn(),
  mockGetMemberDuesStatus: vi.fn(),
}));

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));
const selection = vi.hoisted(() => ({ value: { kind: "none" } as Record<string, unknown> }));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: async () => selection.value }));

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
    selection.value = { kind: "none" };
    vi.unstubAllEnvs();
  });

  it("legacy: reads the session from the legacy Supabase client", async () => {
    await expect(PayDuesPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockCreateClient).toHaveBeenCalled();
    expect(mockRedirect).toHaveBeenCalledWith("/login");
  });

  // The PlayaOS redirect, in the shell's scope, is covered in ../pay-pages-scope.test.tsx.
});
