import { describe, expect, it, vi } from "vitest";

const { mockFindMany } = vi.hoisted(() => ({ mockFindMany: vi.fn() }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      campSettings: { findMany: (...args: unknown[]) => mockFindMany(...args) },
    },
  },
}));

vi.mock("@playa-os/db/schema", () => ({ campSettings: { key: "key", value: "value", orgId: "org_id" } }));

import { getOrgBrandingExtras } from "./org-branding-extras";

const ORG_ID = "55555555-5555-4555-8555-555555555555";

describe("getOrgBrandingExtras", () => {
  it("returns null for fields with no camp_settings row", async () => {
    mockFindMany.mockResolvedValue([]);
    const result = await getOrgBrandingExtras(ORG_ID);
    expect(result).toEqual({ budgetEmail: null, classifiedsUrl: null, instagramHandle: null });
  });

  it("maps camp_settings rows to their typed fields", async () => {
    mockFindMany.mockResolvedValue([
      { key: "budget_email", value: "budget@test.com" },
      { key: "classifieds_url", value: "https://classifieds.test.com" },
      { key: "instagram_handle", value: "testcamp" },
    ]);
    const result = await getOrgBrandingExtras(ORG_ID);
    expect(result).toEqual({
      budgetEmail: "budget@test.com",
      classifiedsUrl: "https://classifieds.test.com",
      instagramHandle: "testcamp",
    });
  });

  it("returns null for fields missing from a partial row set", async () => {
    mockFindMany.mockResolvedValue([{ key: "budget_email", value: "budget@test.com" }]);
    const result = await getOrgBrandingExtras(ORG_ID);
    expect(result).toEqual({ budgetEmail: "budget@test.com", classifiedsUrl: null, instagramHandle: null });
  });
});
