import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockApplicationsFindFirst, mockApplicationsFindMany, mockUpdateReturning, mockSelect } = vi.hoisted(() => ({
  mockApplicationsFindFirst: vi.fn(),
  mockApplicationsFindMany: vi.fn(),
  mockUpdateReturning: vi.fn(),
  mockSelect: vi.fn(),
}));

function mockUpdateReturningChain() {
  return {
    where: () => ({
      returning: () => mockUpdateReturning(),
    }),
  };
}

function mockDbUpdate() {
  return {
    set: () => mockUpdateReturningChain(),
  };
}

vi.mock("../client", () => ({
  dbAdmin: {
    query: {
      applications: {
        findFirst: mockApplicationsFindFirst,
        findMany: mockApplicationsFindMany,
      },
    },
    update: () => mockDbUpdate(),
    select: mockSelect,
  },
}));

import {
  countApplicationsByStatus,
  countApplicationsByStatusAndYear,
  getApplicationById,
  getApplicationByUserId,
  listApplications,
  updateApplicationStatus,
} from "./applications";

const dialect = new PgDialect();
function rendered(where: SQL): { sql: string; params: unknown[] } {
  const query = dialect.sqlToQuery(where);
  return { sql: query.sql, params: query.params };
}

describe("applications queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getApplicationById", () => {
    it("returns first application for org", async () => {
      mockApplicationsFindFirst.mockResolvedValue({ id: "a1", userId: "u1" });
      const row = await getApplicationById("a1", "org-1");
      expect(row).toEqual({ id: "a1", userId: "u1" });
    });
  });

  describe("getApplicationByUserId", () => {
    it("adds year to conditions when provided", async () => {
      mockApplicationsFindFirst.mockResolvedValue({ id: "a1" });
      await getApplicationByUserId("u1", "org-1", 2026);
      expect(mockApplicationsFindFirst).toHaveBeenCalledOnce();
    });

    it("works without year", async () => {
      mockApplicationsFindFirst.mockResolvedValue(undefined);
      await getApplicationByUserId("u1", "org-1");
      expect(mockApplicationsFindFirst).toHaveBeenCalledOnce();
    });
  });

  describe("listApplications", () => {
    beforeEach(() => {
      mockApplicationsFindMany.mockResolvedValue([]);
    });

    it("lists with only org filter", async () => {
      await listApplications("org-1");
      expect(mockApplicationsFindMany).toHaveBeenCalledOnce();
    });

    it("filters by single status", async () => {
      await listApplications("org-1", { status: "pending" });
      expect(mockApplicationsFindMany).toHaveBeenCalledOnce();
    });

    it("filters by status array", async () => {
      await listApplications("org-1", { status: ["pending", "approved"] });
      expect(mockApplicationsFindMany).toHaveBeenCalledOnce();
    });

    it("filters by year", async () => {
      await listApplications("org-1", { year: 2026 });
      expect(mockApplicationsFindMany).toHaveBeenCalledOnce();
    });

    it("filters by event identity in place of the legacy year", async () => {
      await listApplications("org-1", { eventId: "event-1", year: 2026 });
      const call = mockApplicationsFindMany.mock.calls[0]?.[0] as { where?: SQL };
      const query = rendered(call.where!);
      expect(query.sql).toContain('"applications"."event_id" =');
      expect(query.sql).not.toContain('"applications"."year" =');
      expect(query.params).toEqual(["org-1", "event-1"]);
    });

    it("annualOnly keeps only the year-scoped (event_id IS NULL) applications", async () => {
      await listApplications("org-1", { year: 2019, annualOnly: true });
      const call = mockApplicationsFindMany.mock.calls[0]?.[0] as { where?: SQL };
      const query = rendered(call.where!);
      expect(query.sql).toContain('"applications"."year" =');
      expect(query.sql).toContain('"applications"."event_id" is null');
      expect(query.params).toEqual(["org-1", 2019]);
    });

    it("filters by userId when provided (PLA-1195)", async () => {
      await listApplications("org-1", { userId: "applicant-7" });
      const call = mockApplicationsFindMany.mock.calls[0]?.[0] as { where?: SQL };
      const query = rendered(call.where!);
      expect(query.params).toEqual(expect.arrayContaining(["org-1", "applicant-7"]));
    });

    it("filters virginBurner (maps to burningManBefore)", async () => {
      await listApplications("org-1", { virginBurner: true });
      expect(mockApplicationsFindMany).toHaveBeenCalledOnce();
    });

    it("filters hasReferral true", async () => {
      await listApplications("org-1", { hasReferral: true });
      expect(mockApplicationsFindMany).toHaveBeenCalledOnce();
    });

    it("filters hasReferral false", async () => {
      await listApplications("org-1", { hasReferral: false });
      expect(mockApplicationsFindMany).toHaveBeenCalledOnce();
    });
  });

  describe("countApplicationsByStatus", () => {
    it("returns status rows with optional year", async () => {
      mockApplicationsFindMany.mockResolvedValue([{ status: "approved" }]);
      const rows = await countApplicationsByStatus("org-1", 2026);
      expect(rows).toEqual([{ status: "approved" }]);
    });

    it("works without year", async () => {
      mockApplicationsFindMany.mockResolvedValue([]);
      await countApplicationsByStatus("org-1");
      expect(mockApplicationsFindMany).toHaveBeenCalledOnce();
    });
  });

  describe("countApplicationsByStatusAndYear", () => {
    it("aggregates via select/groupBy", async () => {
      const agg = [{ status: "pending", year: 2026, count: 3 }];
      mockSelect.mockReturnValue({
        from: () => ({
          where: () => ({
            groupBy: () => Promise.resolve(agg),
          }),
        }),
      });
      const result = await countApplicationsByStatusAndYear("org-1");
      expect(result).toEqual(agg);
    });
  });

  describe("updateApplicationStatus", () => {
    it("returns updated application when the row exists in this org", async () => {
      mockUpdateReturning.mockResolvedValueOnce([{ id: "app-1", status: "approved" }]);

      const result = await updateApplicationStatus("org-1", "app-1", "approved");

      expect(result).toEqual({ id: "app-1", status: "approved" });
    });

    it("throws when the application doesn't exist in this org", async () => {
      mockUpdateReturning.mockResolvedValueOnce([]);

      await expect(updateApplicationStatus("org-1", "missing", "approved")).rejects.toThrow("Application not found");
    });
  });
});
