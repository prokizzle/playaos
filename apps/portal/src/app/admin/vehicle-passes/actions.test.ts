import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetActiveYear, mockUpsertCampYear, mockInvalidateAdminVehiclePasses } = vi.hoisted(
  () => ({
    mockRequireAdminContext: vi.fn(),
    mockGetActiveYear: vi.fn(),
    mockUpsertCampYear: vi.fn(),
    mockInvalidateAdminVehiclePasses: vi.fn(),
  }),
);

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  requireOrgContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminVehiclePasses: mockInvalidateAdminVehiclePasses },
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: mockGetActiveYear,
}));

vi.mock("@playa-os/portal-data/queries/camp-years", () => ({
  upsertCampYear: mockUpsertCampYear,
}));

const { updateVehiclePassStatus } = await import("./actions");

function passForm(overrides?: Record<string, string>) {
  const formData = new FormData();
  formData.set("userId", "11111111-1111-4111-8111-111111111111");
  formData.set("status", "have_pass");
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (value === "") formData.set(key, "");
    else formData.set(key, value);
  }
  return formData;
}

describe("vehicle pass actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1" });
    mockGetActiveYear.mockResolvedValue({ year: 2026, label: "2026" });
    mockUpsertCampYear.mockResolvedValue(undefined);
  });

  it("requires admin context before updating", async () => {
    await updateVehiclePassStatus(passForm());
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockUpsertCampYear).toHaveBeenCalledTimes(1);
  });

  it("upserts with org scope and invalidates cache", async () => {
    const result = await updateVehiclePassStatus(passForm());

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpsertCampYear).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", 2026, "org-1", {
      vehiclePassStatus: "have_pass",
    });
    expect(mockInvalidateAdminVehiclePasses).toHaveBeenCalledTimes(1);
  });

  it("preserves the not-needed status", async () => {
    const result = await updateVehiclePassStatus(passForm({ status: "not_needed" }));

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpsertCampYear).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", 2026, "org-1", {
      vehiclePassStatus: "not_needed",
    });
  });

  it("returns VALIDATION when userId is missing", async () => {
    const result = await updateVehiclePassStatus(passForm({ userId: "" }));
    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });

  it("returns VALIDATION for unknown status", async () => {
    const result = await updateVehiclePassStatus(passForm({ status: "bogus" }));
    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });

  it("allows empty status to clear the field", async () => {
    const result = await updateVehiclePassStatus(passForm({ status: "" }));

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpsertCampYear).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", 2026, "org-1", {
      vehiclePassStatus: null,
    });
  });

  it("returns VALIDATION when no active camp year", async () => {
    mockGetActiveYear.mockResolvedValue(null);
    const result = await updateVehiclePassStatus(passForm());
    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mockUpsertCampYear).not.toHaveBeenCalled();
  });
});
