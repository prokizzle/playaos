import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetActiveYear, mockUpsertCampYear, mockInvalidateAdminTickets } = vi.hoisted(
  () => ({
    mockRequireAdminContext: vi.fn(),
    mockGetActiveYear: vi.fn(),
    mockUpsertCampYear: vi.fn(),
    mockInvalidateAdminTickets: vi.fn(),
  }),
);

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  requireOrgContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminTickets: mockInvalidateAdminTickets },
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: mockGetActiveYear,
}));

vi.mock("@playa-os/portal-data/queries/camp-years", () => ({
  upsertCampYear: mockUpsertCampYear,
}));

const { updateTicketStatus } = await import("./actions");

function ticketForm(overrides?: Record<string, string>) {
  const formData = new FormData();
  formData.set("userId", "11111111-1111-4111-8111-111111111111");
  formData.set("status", "have_ticket");
  formData.set("confirmationNumber", "BM2026-12345");
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (value === "") formData.set(key, "");
    else formData.set(key, value);
  }
  return formData;
}

describe("ticket actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1" });
    mockGetActiveYear.mockResolvedValue({ year: 2026, label: "2026" });
    mockUpsertCampYear.mockResolvedValue(undefined);
  });

  it("requires admin context before updating ticket status", async () => {
    await updateTicketStatus(ticketForm());

    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockUpsertCampYear).toHaveBeenCalledTimes(1);
  });

  it("derives the year from getActiveYear and passes it to upsertCampYear", async () => {
    const result = await updateTicketStatus(ticketForm());

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockGetActiveYear).toHaveBeenCalledWith("org-1");
    expect(mockUpsertCampYear).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", 2026, "org-1", {
      ticketStatus: "have_ticket",
      ticketConfirmationNumber: "BM2026-12345",
    });
    expect(mockInvalidateAdminTickets).toHaveBeenCalledTimes(1);
  });

  it("returns VALIDATION when userId is missing", async () => {
    const result = await updateTicketStatus(ticketForm({ userId: "" }));

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
    expect(mockInvalidateAdminTickets).not.toHaveBeenCalled();
  });

  it("returns VALIDATION when ticket status is unknown", async () => {
    const result = await updateTicketStatus(ticketForm({ status: "bogus_status" }));

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });

  it("allows empty status (Not Set) to clear the ticket status field", async () => {
    const result = await updateTicketStatus(ticketForm({ status: "" }));

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpsertCampYear).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", 2026, "org-1", {
      ticketStatus: null,
      ticketConfirmationNumber: "BM2026-12345",
    });
  });

  it("allows empty confirmation number to clear the field", async () => {
    const result = await updateTicketStatus(ticketForm({ confirmationNumber: "" }));

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpsertCampYear).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", 2026, "org-1", {
      ticketStatus: "have_ticket",
      ticketConfirmationNumber: null,
    });
  });

  it("returns VALIDATION when no active camp year exists", async () => {
    mockGetActiveYear.mockResolvedValue(null);

    const result = await updateTicketStatus(ticketForm());

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });
});
