import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequirePublicAccount = vi.hoisted(() => vi.fn());
const mockCreatePackingCatalogItem = vi.hoisted(() => vi.fn());
const mockVoteOnCatalogItem = vi.hoisted(() => vi.fn());
const mockDashboardPacking = vi.hoisted(() => vi.fn());

vi.mock("@/lib/dashboard/require-public-account", () => ({
  requirePublicAccount: mockRequirePublicAccount,
}));

vi.mock("@/lib/cache/invalidate", () => ({
  invalidate: { dashboardPacking: mockDashboardPacking },
}));

vi.mock("@playa-os/db", () => ({
  createPackingCatalogItem: (...args: unknown[]) => mockCreatePackingCatalogItem(...args),
  voteOnCatalogItem: (...args: unknown[]) => mockVoteOnCatalogItem(...args),
}));

import { submitItem, voteItem } from "./actions";

function itemForm(overrides: Record<string, string> = {}): FormData {
  const formData = new FormData();
  formData.set("name", overrides.name ?? "  Shade cloth  ");
  formData.set("category", overrides.category ?? "shelter");
  formData.set("description", overrides.description ?? "  Keeps the kitchen cool  ");
  formData.set("tags", overrides.tags ?? " shade, kitchen, shade ");
  return formData;
}

describe("dashboard packing actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequirePublicAccount.mockResolvedValue({ id: "account-1" });
  });

  it("submits a bounded catalog item with trimmed fields and tags", async () => {
    await submitItem(itemForm());

    expect(mockCreatePackingCatalogItem).toHaveBeenCalledWith("account-1", {
      name: "Shade cloth",
      category: "shelter",
      description: "Keeps the kitchen cool",
      tags: ["shade", "kitchen", "shade"],
    });
    expect(mockDashboardPacking).toHaveBeenCalledOnce();
  });

  it("rejects huge raw tag payloads before writing to the shared catalog", async () => {
    await submitItem(itemForm({ tags: "x".repeat(501) }));

    expect(mockCreatePackingCatalogItem).not.toHaveBeenCalled();
    expect(mockDashboardPacking).not.toHaveBeenCalled();
  });

  it("rejects invalid vote values before auth or DB writes", async () => {
    await voteItem("catalog-item-1", 2 as 1);

    expect(mockRequirePublicAccount).not.toHaveBeenCalled();
    expect(mockVoteOnCatalogItem).not.toHaveBeenCalled();
    expect(mockDashboardPacking).not.toHaveBeenCalled();
  });
});
