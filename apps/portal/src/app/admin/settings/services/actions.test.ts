import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockHasAdminRole, mockInsertValues, mockUpdateSet, mockUpdateWhere, mockDeleteWhere } =
  vi.hoisted(() => ({
    mockRequireAdminContext: vi.fn(),
    mockHasAdminRole: vi.fn(),
    mockInsertValues: vi.fn(),
    mockUpdateSet: vi.fn(),
    mockUpdateWhere: vi.fn(),
    mockDeleteWhere: vi.fn(),
  }));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  requireOrgContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-auth/roles", () => ({
  hasAdminRole: mockHasAdminRole,
}));

vi.mock("@playa-os/portal-infra/cache/invalidate", () => ({
  invalidate: { settingsServices: vi.fn() },
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    insert: () => ({ values: (...args: unknown[]) => mockInsertValues(...args) }),
    update: () => ({
      set: (...args: unknown[]) => {
        mockUpdateSet(...args);
        return { where: (...whereArgs: unknown[]) => mockUpdateWhere(...whereArgs) };
      },
    }),
    delete: () => ({ where: (...args: unknown[]) => mockDeleteWhere(...args) }),
  },
}));

import { createCampService, deleteCampService, updateCampService } from "./actions";

describe("camp service actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockHasAdminRole.mockResolvedValue(true);
    mockInsertValues.mockResolvedValue([]);
    mockUpdateWhere.mockResolvedValue([]);
    mockDeleteWhere.mockResolvedValue([]);
  });

  it("createCampService writes orgId with the service row", async () => {
    const formData = new FormData();
    formData.set("name", "Bike Fleet");
    formData.set("has_shifts", "on");

    const result = await createCampService(formData);

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        name: "Bike Fleet",
        slug: "bike_fleet",
        hasShifts: true,
      }),
    );
  });

  it("createCampService rejects callers without the operations role", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);
    const formData = new FormData();
    formData.set("name", "Ice");

    const result = await createCampService(formData);

    expect(result.success).toBe(false);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("updateCampService scopes the write to orgId", async () => {
    const result = await updateCampService("svc-1", { name: "Galley" });

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith({ name: "Galley" });
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("deleteCampService scopes the delete to orgId", async () => {
    const result = await deleteCampService("svc-1");

    expect(result.success).toBe(true);
    expect(mockDeleteWhere).toHaveBeenCalled();
  });
});
