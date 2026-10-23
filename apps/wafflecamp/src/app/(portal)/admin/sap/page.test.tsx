import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAdminSapPageData: vi.fn(),
  addDayAllocation: vi.fn(),
  createAssignment: vi.fn(),
  deleteAssignment: vi.fn(),
  deleteDayAllocation: vi.fn(),
  updateAllocation: vi.fn(),
  updateAssignment: vi.fn(),
  updateDayAllocation: vi.fn(),
}));

vi.mock("./data", () => ({
  getAdminSapPageData: mocks.getAdminSapPageData,
}));

vi.mock("./actions", () => ({
  addDayAllocation: mocks.addDayAllocation,
  createAssignment: mocks.createAssignment,
  deleteAssignment: mocks.deleteAssignment,
  deleteDayAllocation: mocks.deleteDayAllocation,
  updateAllocation: mocks.updateAllocation,
  updateAssignment: mocks.updateAssignment,
  updateDayAllocation: mocks.updateDayAllocation,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

import type { AdminSapPageData } from "./data";
import AdminSapPage from "./page";

function buildData(overrides: Partial<AdminSapPageData> = {}): AdminSapPageData {
  return {
    currentYear: 2026,
    allocation: { year: 2026, total_allocated: 5, notes: null },
    dayAllocationData: [],
    hasDayAllocations: false,
    totalAllocated: 5,
    assignedCount: 0,
    remaining: 5,
    availableDays: [],
    unassignedMembers: [{ id: "u1", name: "Alice Smith", email: "alice@test.com" }],
    gridMembers: [],
    gridDates: [],
    tableAssignments: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getAdminSapPageData.mockResolvedValue(buildData());
});

describe("AdminSapPage", () => {
  it("renders the page header and stat cards", async () => {
    render(await AdminSapPage());
    expect(screen.getByText("Early Arrival Passes")).toBeInTheDocument();
    expect(screen.getByText("Total Allocated")).toBeInTheDocument();
    expect(screen.getByText("Assigned")).toBeInTheDocument();
    expect(screen.getByText("Remaining")).toBeInTheDocument();
  });

  it("shows overall allocation form when no day allocations exist", async () => {
    render(await AdminSapPage());
    expect(screen.getByText("Overall Allocation")).toBeInTheDocument();
    expect(screen.getByLabelText("Total SAPs Allocated")).toBeInTheDocument();
  });

  it("hides overall allocation form when day allocations exist", async () => {
    mocks.getAdminSapPageData.mockResolvedValueOnce(
      buildData({
        hasDayAllocations: true,
        dayAllocationData: [
          {
            id: "da1",
            accessDate: "2026-08-27",
            slotsAvailable: 5,
            assignedCount: 0,
            remaining: 5,
            notes: null,
          },
        ],
      }),
    );

    render(await AdminSapPage());
    expect(screen.queryByText("Overall Allocation")).not.toBeInTheDocument();
  });

  it("shows the assignment form when slots remain and unassigned members exist", async () => {
    render(await AdminSapPage());
    expect(screen.getByRole("button", { name: /Assign SAP/i })).toBeInTheDocument();
  });

  it("shows the all-used warning when remaining slots drop to zero", async () => {
    mocks.getAdminSapPageData.mockResolvedValueOnce(
      buildData({
        totalAllocated: 1,
        assignedCount: 1,
        remaining: 0,
        unassignedMembers: [],
        tableAssignments: [
          {
            id: "a1",
            userId: "u1",
            sapNumber: null,
            memberName: "Alice Smith",
            memberEmail: "alice@test.com",
            vehicleDescription: "Build Crew",
            licensePlate: null,
            arrivalDate: "2026-08-27",
            memberArrivalDate: null,
            notes: null,
          },
        ],
      }),
    );

    render(await AdminSapPage());
    expect(screen.getByText(/All SAPs have been assigned/)).toBeInTheDocument();
  });

  it("renders the arrival grid and assignments table when build members are present", async () => {
    mocks.getAdminSapPageData.mockResolvedValueOnce(
      buildData({
        gridDates: ["2026-08-27"],
        gridMembers: [
          {
            id: "u1",
            name: "Alice Smith",
            email: "alice@test.com",
            buildArrivalDate: "2026-08-27",
            sapStatus: "allocated",
            sapArrivalDate: "2026-08-27",
            vehicleDescription: "Build Crew",
          },
        ],
        tableAssignments: [
          {
            id: "a1",
            userId: "u1",
            sapNumber: null,
            memberName: "Alice Smith",
            memberEmail: "alice@test.com",
            vehicleDescription: "Build Crew",
            licensePlate: null,
            arrivalDate: "2026-08-27",
            memberArrivalDate: "2026-08-27",
            notes: null,
          },
        ],
      }),
    );

    render(await AdminSapPage());
    expect(screen.getByText("Build Week Arrival Grid")).toBeInTheDocument();
    expect(screen.getByText("Current Assignments")).toBeInTheDocument();
    expect(screen.getAllByText("Alice Smith").length).toBeGreaterThan(0);
  });
});
