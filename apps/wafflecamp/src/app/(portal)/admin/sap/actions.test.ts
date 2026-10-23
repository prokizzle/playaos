import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/errors/helpers", () => ({ requireAuth: vi.fn() }));
vi.mock("@/lib/cache", () => ({
  invalidate: { adminSap: vi.fn() },
}));

const mockRequireAdminProfile = vi.fn();
vi.mock("@/lib/queries/profiles", () => ({
  requireAdminProfile: (...args: unknown[]) => mockRequireAdminProfile(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(),
}));

import { ActionError, AuthError, ForbiddenError, NotFoundError } from "@/lib/errors/errors";
import { logError } from "@/lib/errors/logger";

import {
  addDayAllocation,
  createAssignment,
  deleteAssignment,
  deleteDayAllocation,
  updateAllocation,
  updateAssignment,
  updateDayAllocation,
} from "./actions";

async function setupAuthedAdmin() {
  const { requireAuth } = await import("@/lib/errors/helpers");
  vi.mocked(requireAuth).mockResolvedValue({ id: "admin-1" } as never);
  mockRequireAdminProfile.mockResolvedValue(undefined);
}

/** Builds a Supabase mock matching SAP action call chains. */
function buildSapMock(results: {
  sap_day_allocations?: {
    insert?: { error: { message: string } | null };
    update?: { error: { message: string } | null };
    delete?: { error: { message: string } | null };
  };
  sap_allocations?: {
    upsert?: { error: { message: string } | null };
  };
  sap_assignments?: {
    insert?: { error: { message: string } | null };
    update?: { error: { message: string } | null };
    delete?: { error: { message: string } | null };
  };
}) {
  const day = results.sap_day_allocations ?? {};
  const alloc = results.sap_allocations ?? {};
  const assign = results.sap_assignments ?? {};

  return {
    from: vi.fn((table: string) => {
      if (table === "sap_day_allocations") {
        return {
          insert: vi.fn().mockResolvedValue(day.insert ?? { error: null }),
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue(day.update ?? { error: null }),
          }),
          delete: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue(day.delete ?? { error: null }),
          }),
        };
      }
      if (table === "sap_allocations") {
        return {
          upsert: vi.fn().mockResolvedValue(alloc.upsert ?? { error: null }),
        };
      }
      if (table === "sap_assignments") {
        return {
          insert: vi.fn().mockResolvedValue(assign.insert ?? { error: null }),
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue(assign.update ?? { error: null }),
          }),
          delete: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue(assign.delete ?? { error: null }),
          }),
        };
      }
      throw new Error(`unexpected table: ${table}`);
    }),
  };
}

describe("SAP admin actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("when requireAuth throws", () => {
    it.each([
      [
        "addDayAllocation",
        async () => {
          const fd = new FormData();
          fd.set("year", "2026");
          fd.set("accessDate", "2026-08-01");
          fd.set("slotsAvailable", "10");
          fd.set("notes", "");
          return addDayAllocation(fd);
        },
      ],
      [
        "updateDayAllocation",
        async () => {
          const fd = new FormData();
          fd.set("allocationId", "a1");
          fd.set("slotsAvailable", "5");
          fd.set("notes", "");
          return updateDayAllocation(fd);
        },
      ],
      [
        "deleteDayAllocation",
        async () => {
          const fd = new FormData();
          fd.set("allocationId", "a1");
          return deleteDayAllocation(fd);
        },
      ],
      [
        "updateAllocation",
        async () => {
          const fd = new FormData();
          fd.set("year", "2026");
          fd.set("totalAllocated", "100");
          fd.set("notes", "");
          return updateAllocation(fd);
        },
      ],
      [
        "createAssignment",
        async () => {
          const fd = new FormData();
          fd.set("userId", "u1");
          fd.set("year", "2026");
          fd.set("sapNumber", "");
          fd.set("vehicleDescription", "");
          fd.set("licensePlate", "");
          fd.set("arrivalDate", "");
          fd.set("notes", "");
          return createAssignment(fd);
        },
      ],
      [
        "updateAssignment",
        async () => {
          const fd = new FormData();
          fd.set("assignmentId", "as1");
          fd.set("sapNumber", "");
          fd.set("vehicleDescription", "");
          fd.set("licensePlate", "");
          fd.set("arrivalDate", "");
          fd.set("notes", "");
          return updateAssignment(fd);
        },
      ],
      [
        "deleteAssignment",
        async () => {
          const fd = new FormData();
          fd.set("assignmentId", "as1");
          return deleteAssignment(fd);
        },
      ],
    ])("does not call requireAdminProfile or createServiceClient for %s", async (_label, invoke) => {
      const { requireAuth } = await import("@/lib/errors/helpers");
      const { createServiceClient } = await import("@/lib/supabase/server");
      vi.mocked(requireAuth).mockRejectedValue(new AuthError());

      await expect(invoke()).resolves.toEqual({ error: "Not authenticated" });
      expect(mockRequireAdminProfile).not.toHaveBeenCalled();
      expect(vi.mocked(createServiceClient)).not.toHaveBeenCalled();
    });
  });

  describe("when requireAdminProfile fails", () => {
    const validAddFd = () => {
      const fd = new FormData();
      fd.set("year", "2026");
      fd.set("accessDate", "2026-08-01");
      fd.set("slotsAvailable", "10");
      fd.set("notes", "");
      return fd;
    };

    beforeEach(async () => {
      const { requireAuth } = await import("@/lib/errors/helpers");
      vi.mocked(requireAuth).mockResolvedValue({ id: "admin-1" } as never);
    });

    it("returns 'Admin access required' on ForbiddenError", async () => {
      mockRequireAdminProfile.mockRejectedValue(new ForbiddenError());
      await expect(addDayAllocation(validAddFd())).resolves.toEqual({ error: "Admin access required" });
    });

    it("returns 'Admin access required' on NotFoundError", async () => {
      mockRequireAdminProfile.mockRejectedValue(new NotFoundError("profile"));
      await expect(addDayAllocation(validAddFd())).resolves.toEqual({ error: "Admin access required" });
    });

    it("returns a generic error and logs on ActionError", async () => {
      mockRequireAdminProfile.mockRejectedValue(new ActionError("internal", "UNKNOWN"));
      await expect(addDayAllocation(validAddFd())).resolves.toEqual({
        error: "Could not verify admin access. Please try again.",
      });
      expect(logError).toHaveBeenCalled();
    });
  });

  describe("FormData validation", () => {
    beforeEach(async () => {
      await setupAuthedAdmin();
    });

    it("addDayAllocation returns validation error when year is not a valid integer", async () => {
      const fd = new FormData();
      fd.set("year", "nope");
      fd.set("accessDate", "2026-08-01");
      fd.set("slotsAvailable", "10");
      fd.set("notes", "");
      await expect(addDayAllocation(fd)).resolves.toEqual({
        error: "year must be between 2000 and 2100",
      });
      expect(mockRequireAdminProfile).toHaveBeenCalledOnce();
    });

    it("updateAllocation returns validation error when totalAllocated is not a non-negative integer", async () => {
      const fd = new FormData();
      fd.set("year", "2026");
      fd.set("totalAllocated", "");
      fd.set("notes", "");
      await expect(updateAllocation(fd)).resolves.toEqual({
        error: "totalAllocated is required",
      });
      expect(mockRequireAdminProfile).toHaveBeenCalledOnce();
    });

    it("createAssignment returns validation error when userId is blank", async () => {
      const fd = new FormData();
      fd.set("userId", "   ");
      fd.set("year", "2026");
      fd.set("sapNumber", "");
      fd.set("vehicleDescription", "");
      fd.set("licensePlate", "");
      fd.set("arrivalDate", "");
      fd.set("notes", "");
      await expect(createAssignment(fd)).resolves.toEqual({ error: "userId is required" });
      expect(mockRequireAdminProfile).toHaveBeenCalledOnce();
    });
  });

  describe("invalidate only after successful writes", () => {
    beforeEach(async () => {
      await setupAuthedAdmin();
    });

    it("does not invalidate when addDayAllocation insert fails", async () => {
      const { createServiceClient } = await import("@/lib/supabase/server");
      const { invalidate } = await import("@/lib/cache");
      vi.mocked(createServiceClient).mockReturnValue(
        buildSapMock({
          sap_day_allocations: { insert: { error: { message: "db error" } } },
        }) as never,
      );
      const fd = new FormData();
      fd.set("year", "2026");
      fd.set("accessDate", "2026-08-01");
      fd.set("slotsAvailable", "10");
      fd.set("notes", "");

      await expect(addDayAllocation(fd)).resolves.toEqual({
        error: "Could not add day allocation. Please try again.",
      });
      expect(invalidate.adminSap).not.toHaveBeenCalled();
      expect(logError).toHaveBeenCalled();
    });

    it("invalidates when addDayAllocation succeeds", async () => {
      const { createServiceClient } = await import("@/lib/supabase/server");
      const { invalidate } = await import("@/lib/cache");
      vi.mocked(createServiceClient).mockReturnValue(buildSapMock({}) as never);

      const fd = new FormData();
      fd.set("year", "2026");
      fd.set("accessDate", "2026-08-01");
      fd.set("slotsAvailable", "10");
      fd.set("notes", "");

      await addDayAllocation(fd);
      expect(invalidate.adminSap).toHaveBeenCalledOnce();
    });

    it("does not invalidate when updateDayAllocation fails", async () => {
      const { createServiceClient } = await import("@/lib/supabase/server");
      const { invalidate } = await import("@/lib/cache");
      vi.mocked(createServiceClient).mockReturnValue(
        buildSapMock({
          sap_day_allocations: { update: { error: { message: "e" } } },
        }) as never,
      );
      const fd = new FormData();
      fd.set("allocationId", "a1");
      fd.set("slotsAvailable", "5");
      fd.set("notes", "");
      await expect(updateDayAllocation(fd)).resolves.toEqual({
        error: "Could not update day allocation. Please try again.",
      });
      expect(invalidate.adminSap).not.toHaveBeenCalled();
    });

    it("invalidates when updateDayAllocation succeeds", async () => {
      const { createServiceClient } = await import("@/lib/supabase/server");
      const { invalidate } = await import("@/lib/cache");
      vi.mocked(createServiceClient).mockReturnValue(buildSapMock({}) as never);
      const fd = new FormData();
      fd.set("allocationId", "a1");
      fd.set("slotsAvailable", "5");
      fd.set("notes", "x");
      await updateDayAllocation(fd);
      expect(invalidate.adminSap).toHaveBeenCalledOnce();
    });

    it("does not invalidate when deleteDayAllocation fails", async () => {
      const { createServiceClient } = await import("@/lib/supabase/server");
      const { invalidate } = await import("@/lib/cache");
      vi.mocked(createServiceClient).mockReturnValue(
        buildSapMock({
          sap_day_allocations: { delete: { error: { message: "e" } } },
        }) as never,
      );
      const fd = new FormData();
      fd.set("allocationId", "a1");
      await expect(deleteDayAllocation(fd)).resolves.toEqual({
        error: "Could not remove day allocation. Please try again.",
      });
      expect(invalidate.adminSap).not.toHaveBeenCalled();
    });

    it("invalidates when deleteDayAllocation succeeds", async () => {
      const { createServiceClient } = await import("@/lib/supabase/server");
      const { invalidate } = await import("@/lib/cache");
      vi.mocked(createServiceClient).mockReturnValue(buildSapMock({}) as never);
      const fd = new FormData();
      fd.set("allocationId", "a1");
      await deleteDayAllocation(fd);
      expect(invalidate.adminSap).toHaveBeenCalledOnce();
    });

    it("does not invalidate when updateAllocation fails", async () => {
      const { createServiceClient } = await import("@/lib/supabase/server");
      const { invalidate } = await import("@/lib/cache");
      vi.mocked(createServiceClient).mockReturnValue(
        buildSapMock({
          sap_allocations: { upsert: { error: { message: "e" } } },
        }) as never,
      );
      const fd = new FormData();
      fd.set("year", "2026");
      fd.set("totalAllocated", "100");
      fd.set("notes", "");
      await expect(updateAllocation(fd)).resolves.toEqual({
        error: "Could not update overall allocation. Please try again.",
      });
      expect(invalidate.adminSap).not.toHaveBeenCalled();
    });

    it("invalidates when updateAllocation succeeds", async () => {
      const { createServiceClient } = await import("@/lib/supabase/server");
      const { invalidate } = await import("@/lib/cache");
      vi.mocked(createServiceClient).mockReturnValue(buildSapMock({}) as never);
      const fd = new FormData();
      fd.set("year", "2026");
      fd.set("totalAllocated", "100");
      fd.set("notes", "");
      await updateAllocation(fd);
      expect(invalidate.adminSap).toHaveBeenCalledOnce();
    });

    it("does not invalidate when createAssignment fails", async () => {
      const { createServiceClient } = await import("@/lib/supabase/server");
      const { invalidate } = await import("@/lib/cache");
      vi.mocked(createServiceClient).mockReturnValue(
        buildSapMock({
          sap_assignments: { insert: { error: { message: "e" } } },
        }) as never,
      );
      const fd = new FormData();
      fd.set("userId", "u1");
      fd.set("year", "2026");
      fd.set("sapNumber", "");
      fd.set("vehicleDescription", "");
      fd.set("licensePlate", "");
      fd.set("arrivalDate", "");
      fd.set("notes", "");
      await expect(createAssignment(fd)).resolves.toEqual({
        error: "Could not create assignment. Please try again.",
      });
      expect(invalidate.adminSap).not.toHaveBeenCalled();
    });

    it("invalidates when createAssignment succeeds", async () => {
      const { createServiceClient } = await import("@/lib/supabase/server");
      const { invalidate } = await import("@/lib/cache");
      vi.mocked(createServiceClient).mockReturnValue(buildSapMock({}) as never);
      const fd = new FormData();
      fd.set("userId", "u1");
      fd.set("year", "2026");
      fd.set("sapNumber", "SN");
      fd.set("vehicleDescription", "van");
      fd.set("licensePlate", "ABC");
      fd.set("arrivalDate", "2026-08-01");
      fd.set("notes", "");
      await createAssignment(fd);
      expect(invalidate.adminSap).toHaveBeenCalledOnce();
    });

    it("does not invalidate when updateAssignment fails", async () => {
      const { createServiceClient } = await import("@/lib/supabase/server");
      const { invalidate } = await import("@/lib/cache");
      vi.mocked(createServiceClient).mockReturnValue(
        buildSapMock({
          sap_assignments: { update: { error: { message: "e" } } },
        }) as never,
      );
      const fd = new FormData();
      fd.set("assignmentId", "as1");
      fd.set("sapNumber", "");
      fd.set("vehicleDescription", "");
      fd.set("licensePlate", "");
      fd.set("arrivalDate", "");
      fd.set("notes", "");
      await expect(updateAssignment(fd)).resolves.toEqual({
        error: "Could not update assignment. Please try again.",
      });
      expect(invalidate.adminSap).not.toHaveBeenCalled();
    });

    it("invalidates when updateAssignment succeeds", async () => {
      const { createServiceClient } = await import("@/lib/supabase/server");
      const { invalidate } = await import("@/lib/cache");
      vi.mocked(createServiceClient).mockReturnValue(buildSapMock({}) as never);
      const fd = new FormData();
      fd.set("assignmentId", "as1");
      fd.set("sapNumber", "1");
      fd.set("vehicleDescription", "2");
      fd.set("licensePlate", "3");
      fd.set("arrivalDate", "2026-01-01");
      fd.set("notes", "");
      await updateAssignment(fd);
      expect(invalidate.adminSap).toHaveBeenCalledOnce();
    });

    it("does not invalidate when deleteAssignment fails", async () => {
      const { createServiceClient } = await import("@/lib/supabase/server");
      const { invalidate } = await import("@/lib/cache");
      vi.mocked(createServiceClient).mockReturnValue(
        buildSapMock({
          sap_assignments: { delete: { error: { message: "e" } } },
        }) as never,
      );
      const fd = new FormData();
      fd.set("assignmentId", "as1");
      await expect(deleteAssignment(fd)).resolves.toEqual({
        error: "Could not remove assignment. Please try again.",
      });
      expect(invalidate.adminSap).not.toHaveBeenCalled();
    });

    it("invalidates when deleteAssignment succeeds", async () => {
      const { createServiceClient } = await import("@/lib/supabase/server");
      const { invalidate } = await import("@/lib/cache");
      vi.mocked(createServiceClient).mockReturnValue(buildSapMock({}) as never);
      const fd = new FormData();
      fd.set("assignmentId", "as1");
      await deleteAssignment(fd);
      expect(invalidate.adminSap).toHaveBeenCalledOnce();
    });
  });
});
