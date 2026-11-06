import type { ReactElement, ReactNode } from "react";

import { ApiClientError } from "@playaos/api-client";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getConfiguredActiveYear: vi.fn(),
  getAdminPageData: vi.fn(),
  publishShiftAssignments: vi.fn(),
  fetchRosterWithQuotas: vi.fn(),
  stub: () => () => null,
}));

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/components/admin/bulk-create-shifts-dialog", () => ({ BulkCreateShiftsDialog: mocks.stub() }));
vi.mock("@/components/admin/bulk-edit-shifts-dialog", () => ({ BulkEditShiftsDialog: mocks.stub() }));
vi.mock("@/components/admin/create-shift-dialog", () => ({ CreateShiftDialog: mocks.stub() }));
vi.mock("@/components/admin/export-shifts-button", () => ({ ExportShiftsButton: mocks.stub() }));
vi.mock("@/components/admin/manage-shift-types-dialog", () => ({ ManageShiftTypesDialog: mocks.stub() }));
vi.mock("@/components/admin/publish-shifts-button", () => ({ PublishShiftsButton: mocks.stub() }));
vi.mock("@/components/admin/shift-day-planner-view", () => ({ ShiftDayPlannerView: mocks.stub() }));
vi.mock("@/components/admin/shift-spreadsheet-view", () => ({ ShiftSpreadsheetView: mocks.stub() }));
vi.mock("@/components/page-header", () => ({ PageHeader: mocks.stub() }));
vi.mock("@/lib/playaos/current-member", () => ({ getCurrentMember: vi.fn().mockResolvedValue({ id: "admin" }) }));
vi.mock("@/lib/playaos/token", () => ({ getMemberToken: vi.fn().mockResolvedValue("token") }));
vi.mock("@/lib/playaos", () => ({
  getPlayaos: () => ({
    importantDates: { getConfiguredActiveYear: mocks.getConfiguredActiveYear },
    shifts: { getAdminPageData: mocks.getAdminPageData },
  }),
}));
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
  fetchRosterWithQuotas: mocks.fetchRosterWithQuotas,
  getAvailableMembersForShift: vi.fn(),
  getAvailableSheltersForShift: vi.fn(),
  publishShiftAssignments: mocks.publishShiftAssignments,
  removeShiftSignup: vi.fn(),
  updateShift: vi.fn(),
  updateShiftType: vi.fn(),
  updateSignupRole: vi.fn(),
}));

import AdminShiftsPage from "./page";

type Props = Record<string, unknown> & { children?: ReactNode };

/** Every prop object in the rendered (not mounted) element tree, including JSX passed through props. */
function propsIn(node: unknown, found: Props[] = []): Props[] {
  if (Array.isArray(node)) {
    for (const child of node) propsIn(child, found);
  } else if (node && typeof node === "object" && "props" in node) {
    const props = (node as ReactElement<Props>).props;
    found.push(props);
    for (const value of Object.values(props)) propsIn(value, found);
  }
  return found;
}

describe("admin shifts page year (ADR-132)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
    mocks.getConfiguredActiveYear.mockReset().mockResolvedValue(2031);
    mocks.getAdminPageData.mockReset().mockResolvedValue({
      eventStartDate: null,
      eventEndDate: null,
      shiftTypes: [],
      shifts: [],
      memberTagsMap: {},
    });
    mocks.publishShiftAssignments.mockReset();
    mocks.fetchRosterWithQuotas.mockReset();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it.each([
    "planner",
    "spreadsheet",
  ])("lists, publishes and rosters the configured camp year, not the clock (%s)", async (view) => {
    const element = await AdminShiftsPage({ searchParams: Promise.resolve({ view }) });
    expect(mocks.getAdminPageData).toHaveBeenCalledExactlyOnceWith(2031);

    const props = propsIn(element);
    const onPublish = props.find((p) => typeof p.onPublish === "function")?.onPublish as () => unknown;
    const fetchRoster = props
      .map((p) => p.actions as { fetchRoster?: () => unknown } | undefined)
      .find((actions) => typeof actions?.fetchRoster === "function")?.fetchRoster;
    onPublish();
    fetchRoster?.();
    expect(mocks.publishShiftAssignments).toHaveBeenCalledExactlyOnceWith(2031);
    expect(mocks.fetchRosterWithQuotas).toHaveBeenCalledExactlyOnceWith(2031);
  });

  it("sends no year and shows the unconfigured state when the camp has no active year", async () => {
    mocks.getConfiguredActiveYear.mockResolvedValue(null);
    render(await AdminShiftsPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("alert")).toHaveTextContent("No active camp year is configured");
    expect(mocks.getAdminPageData).not.toHaveBeenCalled();
    expect(mocks.publishShiftAssignments).not.toHaveBeenCalled();
    expect(mocks.fetchRosterWithQuotas).not.toHaveBeenCalled();
  });

  it("shows a choose-an-event state instead of throwing when the year has several events", async () => {
    mocks.getAdminPageData.mockRejectedValue(
      new ApiClientError(409, "EVENT_REQUIRED", "Year 2031 matches more than one event; specify eventId"),
    );
    render(await AdminShiftsPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("alert")).toHaveTextContent("2031 has more than one camp event");
    expect(mocks.publishShiftAssignments).not.toHaveBeenCalled();
  });

  it("still propagates other read failures to the error boundary", async () => {
    mocks.getAdminPageData.mockRejectedValue(new ApiClientError(500, "INTERNAL", "boom"));
    await expect(AdminShiftsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("boom");
  });
});
