import { describe, expect, it, vi } from "vitest";

// Mock Drizzle
const mockUpdate = vi.hoisted(() => vi.fn());

vi.mock("@/lib/drizzle", () => ({
  db: {
    update: mockUpdate,
  },
}));

// Mock Vercel domains
vi.mock("@/lib/vercel/domains", () => ({
  addVercelDomain: vi.fn().mockResolvedValue(undefined),
}));

// Mock plan limits
const mockCheckPlanLimit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/gates/plan-limits", () => ({
  checkPlanLimit: mockCheckPlanLimit,
}));

import { saveCustomDomain } from "./actions";

describe("saveCustomDomain", () => {
  it("rejects custom domain on free plan", async () => {
    const { PlanLimitError } = await import("@playa-os/portal-infra/errors/errors");
    mockCheckPlanLimit.mockRejectedValueOnce(
      new PlanLimitError({ limitName: "customDomain", currentCount: 0, maxAllowed: 0, planName: "Free" }),
    );

    const fd = new FormData();
    fd.set("orgId", "550e8400-e29b-41d4-a716-446655440000");
    fd.set("customDomain", "mycamp.com");

    const result = await saveCustomDomain(fd);
    expect(result.success).toBe(false);
  });

  it("saves custom domain on pro plan", async () => {
    mockCheckPlanLimit.mockResolvedValue(undefined);
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    });

    const fd = new FormData();
    fd.set("orgId", "550e8400-e29b-41d4-a716-446655440000");
    fd.set("customDomain", "mycamp.com");

    const result = await saveCustomDomain(fd);
    expect(result.success).toBe(true);
  });
});
