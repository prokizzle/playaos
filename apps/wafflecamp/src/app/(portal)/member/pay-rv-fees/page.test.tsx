import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockCreateClient, mockGetCampInfo, mockGetMemberDuesStatus } = vi.hoisted(() => ({
  mockCreateClient: vi.fn(),
  mockGetCampInfo: vi.fn(),
  mockGetMemberDuesStatus: vi.fn(),
}));

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));
const selection = vi.hoisted(() => ({ value: { kind: "none" } as Record<string, unknown> }));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: async () => selection.value }));

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => mockCreateClient() }));
vi.mock("@/lib/cms", () => ({ getCampInfo: () => mockGetCampInfo() }));
vi.mock("@/lib/payments/member-dues-status", () => ({
  getMemberDuesStatus: (...args: unknown[]) => mockGetMemberDuesStatus(...args),
}));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/components/payments/givebutter-widget", () => ({ GivebutterWidget: () => null }));

import PayRvFeesPage from "./page";

function legacyClient() {
  const chain = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve({ data: null }),
    // biome-ignore lint/suspicious/noThenProperty: the widgets query awaits the builder itself
    then: (resolve: (value: { data: unknown[] }) => unknown) => resolve({ data: [] }),
  };
  return {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: "user-1" } } }) },
    from: () => chain,
  };
}

describe("PayRvFeesPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateClient.mockResolvedValue(legacyClient());
    mockGetCampInfo.mockResolvedValue(null);
    mockGetMemberDuesStatus.mockResolvedValue({ data: { has_paid_rv_dues: false }, error: null });
  });

  afterEach(() => {
    backendFlag.backend = "legacy";
    selection.value = { kind: "none" };
    vi.unstubAllEnvs();
  });

  it("legacy: reads the member's dues and shelter from the legacy database", async () => {
    await expect(PayRvFeesPage()).resolves.toBeTruthy();
    expect(mockCreateClient).toHaveBeenCalled();
    expect(mockGetMemberDuesStatus).toHaveBeenCalledWith(expect.anything(), "user-1");
  });

  // The PlayaOS redirect, in the shell's scope, is covered in ../pay-pages-scope.test.tsx.
});
