import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  unstable_cache: (fn: () => unknown) => fn,
}));

const mockSelect = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: (...args: unknown[]) => mockSelect(...args),
  },
}));

import { type CampService, getCampServices, getServicesWithFeature } from "./index";

function service(overrides: Partial<CampService> = {}): CampService {
  return {
    id: "svc-1",
    slug: "kitchen",
    name: "Kitchen",
    description: null,
    sort_order: 0,
    is_active: true,
    has_shifts: true,
    has_inventory: false,
    has_planning: true,
    has_tasks: false,
    nav_label: "Kitchen",
    ...overrides,
  };
}

describe("getServicesWithFeature", () => {
  it("keeps only active services with the requested flag", () => {
    expect(
      getServicesWithFeature(
        [
          service({ id: "a", has_shifts: true }),
          service({ id: "b", has_shifts: false, has_inventory: true }),
          service({ id: "c", is_active: false, has_shifts: true }),
        ],
        "has_shifts",
      ).map((s) => s.id),
    ).toEqual(["a"]);
  });
});

describe("getCampServices", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("maps org-scoped rows into the CampService view", async () => {
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => ({
          orderBy: () =>
            Promise.resolve([
              {
                id: "svc-1",
                slug: "kitchen",
                name: "Kitchen",
                description: null,
                sortOrder: 1,
                isActive: true,
                hasShifts: true,
                hasInventory: false,
                hasPlanning: false,
                hasTasks: false,
                navLabel: "Galley",
                createdAt: "2026-01-01T00:00:00Z",
                updatedAt: "2026-01-01T00:00:00Z",
              },
            ]),
        }),
      }),
    });

    await expect(getCampServices("org-1")).resolves.toEqual([
      {
        id: "svc-1",
        slug: "kitchen",
        name: "Kitchen",
        description: null,
        sort_order: 1,
        is_active: true,
        has_shifts: true,
        has_inventory: false,
        has_planning: false,
        has_tasks: false,
        nav_label: "Galley",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ]);
  });

  it("surfaces a failing query instead of returning an empty list", async () => {
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => ({
          orderBy: () => Promise.reject(new Error("relation camp_services does not exist")),
        }),
      }),
    });

    await expect(getCampServices("org-1")).rejects.toThrow(/camp_services does not exist/);
  });
});
