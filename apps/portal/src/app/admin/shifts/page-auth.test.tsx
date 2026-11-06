import type { ReactNode } from "react";

import { describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
}));

// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeature: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: new Proxy(
    {},
    {
      get() {
        throw new Error("db should not be touched in gate-only tests");
      },
    },
  ),
}));

vi.mock("@playa-os/db/schema", () => ({
  importantDates: {},
  memberTagAssignments: {},
  memberTags: {},
  profiles: {},
  shiftSignups: {},
  shifts: {},
  shiftTypes: {},
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: vi.fn(),
}));

vi.mock("@playa-os/portal-data/shifts/roles", () => ({
  getShiftRoles: vi.fn().mockResolvedValue([]),
}));

vi.mock("@playa-os/portal-data/camp-services", () => ({
  getCampServices: vi.fn().mockResolvedValue([]),
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));
vi.mock("@playa-os/portal-ui/admin/bulk-create-shifts-dialog", () => ({ BulkCreateShiftsDialog: () => null }));
vi.mock("@playa-os/portal-ui/admin/bulk-edit-shifts-dialog", () => ({ BulkEditShiftsDialog: () => null }));
vi.mock("@playa-os/portal-ui/admin/create-shift-dialog", () => ({ CreateShiftDialog: () => null }));
vi.mock("@playa-os/portal-ui/admin/export-shifts-button", () => ({ ExportShiftsButton: () => null }));
vi.mock("@playa-os/portal-ui/admin/manage-shift-types-dialog", () => ({ ManageShiftTypesDialog: () => null }));
vi.mock("@playa-os/portal-ui/admin/notify-members-button", () => ({ NotifyMembersButton: () => null }));
vi.mock("@playa-os/portal-ui/admin/shift-day-planner-view", () => ({ ShiftDayPlannerView: () => null }));
vi.mock("@playa-os/portal-ui/admin/shift-spreadsheet-view", () => ({ ShiftSpreadsheetView: () => null }));
vi.mock("./actions", () => ({
  assignShelterToShift: vi.fn(),
  assignUserToShift: vi.fn(),
  bulkCreateShifts: vi.fn(),
  clearShiftsForDate: vi.fn(),
  copyShiftDay: vi.fn(),
  createShift: vi.fn(),
  createShiftType: vi.fn(),
  deleteShift: vi.fn(),
  deleteShiftType: vi.fn(),
  fetchRosterWithQuotas: vi.fn(),
  getAvailableMembersForShift: vi.fn(),
  getAvailableSheltersForShift: vi.fn(),
  notifyAssignedMembers: vi.fn(),
  removeShiftSignup: vi.fn(),
  updateShift: vi.fn(),
  updateShiftType: vi.fn(),
  updateSignupRole: vi.fn(),
}));

describe("AdminShiftsPage auth gate (V2)", () => {
  it("calls requireAdminContext before doing any work", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new Error("admin only"));
    const { default: AdminShiftsPage } = await import("./page");

    await expect(AdminShiftsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("admin only");

    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });
});
