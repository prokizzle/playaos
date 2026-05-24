import { beforeEach, describe, expect, it, vi } from "vitest";

const mockUpdateWhere = vi.hoisted(() => vi.fn());
const mockGetOrg = vi.hoisted(() => vi.fn());
const mockGetChapter = vi.hoisted(() => vi.fn());
const mockCreateOrg = vi.hoisted(() => vi.fn());
const mockCreateChapter = vi.hoisted(() => vi.fn());
const mockSubmitApplication = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({
  db: {
    update: () => ({ set: () => ({ where: mockUpdateWhere }) }),
  },
}));

vi.mock("@playa-os/portal-data/crowded/client", () => ({
  getCrowdedClient: () => ({
    getOrg: mockGetOrg,
    getChapter: mockGetChapter,
    createOrg: mockCreateOrg,
    createChapter: mockCreateChapter,
    submitApplication: mockSubmitApplication,
  }),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "user-1",
    userId: "user-1",
    clerkUserId: "c-1",
    clerkOrgId: "co-1",
    role: "admin",
    email: "a@b.com",
  }),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

import { connectExistingCrowdedAccount, submitBankingApplication } from "../crowded-actions";

describe("connectExistingCrowdedAccount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("validates org and chapter IDs with Crowded API before saving", async () => {
    mockGetOrg.mockResolvedValue({ id: "crowded-org-1" });
    mockGetChapter.mockResolvedValue({ id: "crowded-ch-1", organizationId: "crowded-org-1", status: "active" });

    const result = await connectExistingCrowdedAccount({
      crowdedOrgId: "crowded-org-1",
      crowdedChapterId: "crowded-ch-1",
    });

    expect(result.success).toBe(true);
    expect(mockGetOrg).toHaveBeenCalledWith("crowded-org-1");
    expect(mockGetChapter).toHaveBeenCalledWith("crowded-ch-1");
  });

  it("returns error if Crowded IDs don't match", async () => {
    mockGetOrg.mockResolvedValue({ id: "crowded-org-1" });
    mockGetChapter.mockResolvedValue({ id: "crowded-ch-1", organizationId: "different-org", status: "active" });

    const result = await connectExistingCrowdedAccount({
      crowdedOrgId: "crowded-org-1",
      crowdedChapterId: "crowded-ch-1",
    });

    expect(result.success).toBe(false);
    expect((result as { success: false; error: string }).error).toMatch(/mismatch|not belong/i);
  });
});

describe("submitBankingApplication", () => {
  const validInput = {
    legalName: "Camp LLC",
    ein: "12-3456789",
    addressLine1: "123 Main St",
    city: "Reno",
    state: "NV",
    zip: "89501",
    officerFirstName: "Jane",
    officerLastName: "Doe",
    officerEmail: "jane@camp.com",
    officerPhone: "+15555550100",
    officerDob: "1990-01-01",
    officerAddressLine1: "123 Main St",
    officerCity: "Reno",
    officerState: "NV",
    officerZip: "89501",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
    mockCreateOrg.mockResolvedValue({ id: "crowded-org-new" });
    mockCreateChapter.mockResolvedValue({ id: "crowded-ch-new" });
    mockSubmitApplication.mockResolvedValue(undefined);
  });

  it("creates org, chapter, and submits application, returning Crowded IDs", async () => {
    const result = await submitBankingApplication(validInput);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data?.crowdedOrgId).toBe("crowded-org-new");
      expect(result.data?.crowdedChapterId).toBe("crowded-ch-new");
    }
    expect(mockCreateOrg).toHaveBeenCalledTimes(1);
    expect(mockCreateChapter).toHaveBeenCalledTimes(1);
    expect(mockSubmitApplication).toHaveBeenCalledWith("crowded-ch-new");
  });

  it("does not persist a partial Crowded link when chapter creation fails", async () => {
    mockCreateChapter.mockRejectedValueOnce(new Error("Chapter failed"));

    const result = await submitBankingApplication(validInput);

    expect(result.success).toBe(false);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });
});
