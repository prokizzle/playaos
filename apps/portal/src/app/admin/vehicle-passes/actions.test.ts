import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockWrite, mockHasAdminRole, mockInvalidateAdminVehiclePasses } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockWrite: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockInvalidateAdminVehiclePasses: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  requireOrgContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mockHasAdminRole }));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminVehiclePasses: mockInvalidateAdminVehiclePasses },
}));

vi.mock("@/lib/write-rendered-scope", () => ({ writeRenderedScopeFields: mockWrite }));

const { updateVehiclePassStatus } = await import("./actions");

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ACTOR = { orgId: "org-1", profileId: "admin-1", role: "admin" };

function passForm(overrides?: Record<string, string>) {
  const formData = new FormData();
  formData.set("userId", USER_ID);
  formData.set("status", "have_pass");
  formData.set("scope", "event-a");
  for (const [key, value] of Object.entries(overrides ?? {})) formData.set(key, value);
  return formData;
}

describe("vehicle pass actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue(ACTOR);
    mockHasAdminRole.mockReset().mockResolvedValue(true);
    mockWrite.mockReset().mockResolvedValue(undefined);
  });

  it("requires admin context and writes the scope the page rendered", async () => {
    const result = await updateVehiclePassStatus(passForm());

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockWrite).toHaveBeenCalledWith(ACTOR, "event-a", USER_ID, { vehiclePassStatus: "have_pass" });
    expect(mockInvalidateAdminVehiclePasses).toHaveBeenCalledTimes(1);
  });

  it("preserves the not-needed status", async () => {
    await updateVehiclePassStatus(passForm({ status: "not_needed" }));
    expect(mockWrite).toHaveBeenCalledWith(ACTOR, "event-a", USER_ID, { vehiclePassStatus: "not_needed" });
  });

  it("allows empty status to clear the field", async () => {
    await updateVehiclePassStatus(passForm({ status: "" }));
    expect(mockWrite).toHaveBeenCalledWith(ACTOR, "event-a", USER_ID, { vehiclePassStatus: null });
  });

  it("returns VALIDATION for a missing userId or unknown status without writing", async () => {
    expect(await updateVehiclePassStatus(passForm({ userId: "" }))).toMatchObject({ code: "VALIDATION" });
    expect(await updateVehiclePassStatus(passForm({ status: "nope" }))).toMatchObject({ code: "VALIDATION" });
    expect(mockWrite).not.toHaveBeenCalled();
  });

  it("returns NOT_FOUND when the member has no participation in the event", async () => {
    const { NotFoundError } = await import("@playa-os/portal-infra/errors/errors");
    mockWrite.mockRejectedValue(new NotFoundError("Event participation", USER_ID));

    const result = await updateVehiclePassStatus(passForm());

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(mockInvalidateAdminVehiclePasses).not.toHaveBeenCalled();
  });

  it("scopes a verified operations delegate as an organizer for the write", async () => {
    mockRequireAdminContext.mockResolvedValue({ ...ACTOR, profileId: "delegate-1", role: "member" });

    const result = await updateVehiclePassStatus(passForm());

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockHasAdminRole).toHaveBeenCalledWith("operations");
    expect(mockWrite).toHaveBeenCalledWith(
      { ...ACTOR, profileId: "delegate-1", role: "admin" },
      "event-a",
      USER_ID,
      expect.any(Object),
    );
  });

  it("returns FORBIDDEN without writing when the caller lacks the operations role", async () => {
    mockRequireAdminContext.mockResolvedValue({ ...ACTOR, profileId: "delegate-1", role: "member" });
    mockHasAdminRole.mockResolvedValue(false);

    const result = await updateVehiclePassStatus(passForm());

    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(mockWrite).not.toHaveBeenCalled();
    expect(mockInvalidateAdminVehiclePasses).not.toHaveBeenCalled();
  });
});
