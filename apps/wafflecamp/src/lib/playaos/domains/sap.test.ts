import type { PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { buildSapDomain } from "./sap";

function setup() {
  const sap = {
    allocation: { get: vi.fn().mockResolvedValue({ year: 2025, totalAllocated: 99, notes: null }), update: vi.fn() },
    dayAllocations: {
      list: vi.fn().mockResolvedValue({
        items: [{ id: "day", year: 2025, accessDate: "2025-08-20", slotsAvailable: 2, notes: null }],
      }),
      upsert: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
    },
    assignments: {
      list: vi.fn().mockResolvedValue({
        items: [
          {
            id: "assignment",
            userId: "inactive",
            year: 2025,
            arrivalDate: "2025-08-20",
            sapNumber: null,
            vehicleDescription: null,
            licensePlate: null,
            notes: null,
          },
        ],
      }),
      create: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
    },
    roster: vi.fn().mockResolvedValue([
      {
        id: "inactive",
        name: "Prior Member",
        email: "prior@example.com",
        role: "member",
        status: "inactive",
        buildArrivalDate: null,
      },
      {
        id: "builder",
        name: "Builder",
        email: "builder@example.com",
        role: "member",
        status: "active",
        buildArrivalDate: "2025-08-21",
      },
      {
        id: "applicant",
        name: "Applicant",
        email: "applicant@example.com",
        role: "applicant",
        status: "pending",
        buildArrivalDate: null,
      },
    ]),
  };
  return { sap, domain: buildSapDomain(() => ({ sap }) as unknown as PlayaOSClient) };
}
describe("SAP REST facade", () => {
  it("keeps selected camp year, assigned inactive members, and per-day capacity", async () => {
    const { sap, domain } = setup();
    const page = await domain.getPageData();
    expect(sap.roster).toHaveBeenCalledWith({ year: 2025 });
    expect(sap.dayAllocations.list).toHaveBeenCalledWith({ year: 2025 });
    expect(sap.assignments.list).toHaveBeenCalledWith({ year: 2025 });
    expect(page.totalAllocated).toBe(2);
    expect(page.remaining).toBe(1);
    expect(page.unassignedMembers.map((row) => row.id)).toEqual(["builder"]);
    expect(page.gridMembers.map((row) => [row.id, row.sapStatus])).toEqual([
      ["inactive", "allocated"],
      ["builder", "needs"],
    ]);
    expect(page.gridDates).toEqual(["2025-08-20", "2025-08-21", "2025-08-22", "2025-08-23", "2025-08-24"]);
  });
  it("passes form year on allocation changes instead of server clock", async () => {
    const { sap, domain } = setup();
    const form = new FormData();
    form.set("year", "2025");
    form.set("totalAllocated", "8");
    await domain.execute("updateAllocation", form);
    expect(sap.allocation.update).toHaveBeenCalledWith({ year: 2025, totalAllocated: 8, notes: null });
  });
  it("rejects fractional capacity before writing", async () => {
    const { sap, domain } = setup();
    const form = new FormData();
    form.set("allocationId", "day");
    form.set("slotsAvailable", "1.5");
    await expect(domain.execute("updateDayAllocation", form)).rejects.toThrow("Invalid slotsAvailable");
    expect(sap.dayAllocations.update).not.toHaveBeenCalled();
  });
});
