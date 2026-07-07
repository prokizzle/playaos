import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  requirePlatformUser,
  requireOrgAccess,
  orgFindFirst,
  updateWhere,
  getOrg,
  getChapter,
  createOrg,
  createChapter,
  submitApplication,
} = vi.hoisted(() => ({
  requirePlatformUser: vi.fn(),
  requireOrgAccess: vi.fn(),
  orgFindFirst: vi.fn(),
  updateWhere: vi.fn(),
  getOrg: vi.fn(),
  getChapter: vi.fn(),
  createOrg: vi.fn(),
  createChapter: vi.fn(),
  submitApplication: vi.fn(),
}));

vi.mock("@/lib/platform-auth", () => ({ requirePlatformUser, requireOrgAccess }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    query: { organizations: { findFirst: (...a: unknown[]) => orgFindFirst(...a) } },
    update: vi.fn(() => ({ set: vi.fn(() => ({ where: (...a: unknown[]) => updateWhere(...a) })) })),
  },
  organizations: {},
}));
vi.mock("drizzle-orm", () => ({ eq: vi.fn() }));
vi.mock("@playa-os/portal-data/crowded/client", () => ({
  getCrowdedClient: () => ({ getOrg, getChapter, createOrg, createChapter, submitApplication }),
}));
vi.mock("@playa-os/portal-data/crowded/errors", () => ({
  CrowdedApiError: class CrowdedApiError extends Error {
    status: number;
    body: unknown;
    constructor(m: string, status: number, body?: unknown) {
      super(m);
      this.status = status;
      this.body = body;
    }
  },
}));

import { CrowdedApiError } from "@playa-os/portal-data/crowded/errors";

import {
  connectExistingCrowdedAction,
  getCrowdedStatusAction,
  submitCrowdedApplicationAction,
} from "./crowded-actions";

const ORG = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  vi.clearAllMocks();
  updateWhere.mockResolvedValue(undefined);
  requirePlatformUser.mockResolvedValue({ id: "caller-supa" });
  requireOrgAccess.mockResolvedValue({ id: ORG, name: "BRC", slug: "brc" });
});

describe("getCrowdedStatusAction", () => {
  it("returns the org's crowded fields", async () => {
    orgFindFirst.mockResolvedValue({
      crowdedOrgId: "co1",
      crowdedChapterId: "cc1",
      financialProvider: "crowded",
      crowdedStatus: "active",
    });
    const result = await getCrowdedStatusAction(ORG);
    expect(result).toMatchObject({ success: true });
    if (result.success) expect(result.data.crowdedStatus).toBe("active");
  });

  it("returns not_authorized when requireOrgAccess returns null", async () => {
    requireOrgAccess.mockResolvedValue(null);
    await expect(getCrowdedStatusAction(ORG)).resolves.toEqual({ success: false, error: "not_authorized" });
  });
});

describe("connectExistingCrowdedAction", () => {
  it("links org + chapter when the chapter belongs to the org", async () => {
    getOrg.mockResolvedValue({ id: "co1" });
    getChapter.mockResolvedValue({ organizationId: "co1", status: "active" });
    const result = await connectExistingCrowdedAction(ORG, { crowdedOrgId: "co1", crowdedChapterId: "cc1" });
    expect(result).toEqual({ success: true });
    expect(updateWhere).toHaveBeenCalledTimes(1);
  });

  it("maps a 404 CrowdedApiError to a friendly not-found error", async () => {
    getOrg.mockRejectedValue(new CrowdedApiError("nope", 404, null));
    const result = await connectExistingCrowdedAction(ORG, { crowdedOrgId: "co1", crowdedChapterId: "cc1" });
    expect(result.success).toBe(false);
    expect(result.success ? "" : result.error).toMatch(/not found/i);
  });
});

const COMPLETE_BANKING = {
  legalName: "Acme Camp",
  ein: "12-3456789",
  addressLine1: "1 Playa Rd",
  addressLine2: "",
  city: "Black Rock City",
  state: "NV",
  zip: "89412",
  officerFirstName: "Ada",
  officerLastName: "Lovelace",
  officerEmail: "ada@example.com",
  officerPhone: "555-0100",
  officerDob: "1990-01-01",
  officerAddressLine1: "2 Esplanade",
  officerCity: "Reno",
  officerState: "NV",
  officerZip: "89501",
};

describe("submitCrowdedApplicationAction", () => {
  it("links the org and returns crowded ids on a complete application", async () => {
    createOrg.mockResolvedValue({ id: "co1" });
    createChapter.mockResolvedValue({ id: "cc1" });
    submitApplication.mockResolvedValue(undefined);
    const result = await submitCrowdedApplicationAction(ORG, COMPLETE_BANKING);
    expect(result).toEqual({ success: true, data: { crowdedOrgId: "co1", crowdedChapterId: "cc1" } });
    expect(submitApplication).toHaveBeenCalledWith("cc1");
    expect(updateWhere).toHaveBeenCalledTimes(1);
  });

  it("maps a CrowdedApiError to a friendly crowded error", async () => {
    createOrg.mockRejectedValue(new CrowdedApiError("bad ein", 422, null));
    const result = await submitCrowdedApplicationAction(ORG, COMPLETE_BANKING);
    expect(result.success).toBe(false);
    expect(result.success ? "" : result.error).toMatch(/crowded error: bad ein/i);
    expect(updateWhere).not.toHaveBeenCalled();
  });

  it("returns a generic error for non-Crowded failures", async () => {
    createOrg.mockRejectedValue(new Error("network down"));
    const result = await submitCrowdedApplicationAction(ORG, COMPLETE_BANKING);
    expect(result.success).toBe(false);
    expect(result.success ? "" : result.error).toMatch(/submission failed/i);
  });

  it("rejects an incomplete application before calling Crowded", async () => {
    const result = await submitCrowdedApplicationAction(ORG, {
      legalName: "Acme Camp",
      ein: "12-3456789",
      addressLine1: "",
      city: "",
      state: "",
      zip: "",
      officerFirstName: "",
      officerLastName: "",
      officerEmail: "",
      officerPhone: "",
      officerDob: "",
      officerAddressLine1: "",
      officerCity: "",
      officerState: "",
      officerZip: "",
    });
    expect(result.success).toBe(false);
    expect(result.success ? "" : result.error).toMatch(/required fields/i);
    expect(createOrg).not.toHaveBeenCalled();
    expect(updateWhere).not.toHaveBeenCalled();
  });
});
