import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequirePublicAccount = vi.hoisted(() => vi.fn());
const mockUpdateGlobalAccount = vi.hoisted(() => vi.fn());
const mockDeactivateGlobalAccount = vi.hoisted(() => vi.fn());
const mockRevokeAllPublicApiKeys = vi.hoisted(() => vi.fn());
const mockDashboardSettings = vi.hoisted(() => vi.fn());
const mockLogError = vi.hoisted(() => vi.fn());
const mockRedirect = vi.hoisted(() =>
  vi.fn((..._args: unknown[]) => {
    throw new Error("NEXT_REDIRECT");
  }),
);

vi.mock("@/lib/dashboard/require-public-account", () => ({
  requirePublicAccount: mockRequirePublicAccount,
}));

vi.mock("@/lib/cache/invalidate", () => ({
  invalidate: { dashboardSettings: mockDashboardSettings },
}));

vi.mock("@playa-os/db", () => ({
  deactivateGlobalAccount: (...args: unknown[]) => mockDeactivateGlobalAccount(...args),
  revokeAllPublicApiKeys: (...args: unknown[]) => mockRevokeAllPublicApiKeys(...args),
  updateGlobalAccount: (...args: unknown[]) => mockUpdateGlobalAccount(...args),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
}));

vi.mock("next/navigation", () => ({
  redirect: (...args: unknown[]) => mockRedirect(...args),
}));

import { deleteAccount, updateName } from "./actions";

function nameForm(firstName: string, lastName: string): FormData {
  const formData = new FormData();
  formData.set("firstName", firstName);
  formData.set("lastName", lastName);
  return formData;
}

describe("dashboard settings actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequirePublicAccount.mockResolvedValue({ id: "account-1" });
    mockDeactivateGlobalAccount.mockResolvedValue(undefined);
    mockRevokeAllPublicApiKeys.mockResolvedValue(undefined);
  });

  it("rejects over-length account names without updating the profile", async () => {
    await updateName(nameForm("A".repeat(101), "Burner"));

    expect(mockUpdateGlobalAccount).not.toHaveBeenCalled();
    expect(mockDashboardSettings).not.toHaveBeenCalled();
  });

  it("updates account names after trimming whitespace", async () => {
    await updateName(nameForm("  Dusty  ", "  Camper  "));

    expect(mockUpdateGlobalAccount).toHaveBeenCalledWith("account-1", {
      firstName: "Dusty",
      lastName: "Camper",
    });
    expect(mockDashboardSettings).toHaveBeenCalledOnce();
  });

  it("still deactivates and redirects when public key revocation fails", async () => {
    const revokeError = new Error("revoke failed");
    mockRevokeAllPublicApiKeys.mockRejectedValueOnce(revokeError);

    await expect(deleteAccount()).rejects.toThrow("NEXT_REDIRECT");

    expect(mockDeactivateGlobalAccount).toHaveBeenCalledWith("account-1");
    expect(mockRevokeAllPublicApiKeys).toHaveBeenCalledWith("account-1");
    expect(mockLogError).toHaveBeenCalledWith(revokeError, {
      action: "dashboard/settings/deleteAccount.revokeKeys",
      extra: { accountId: "account-1" },
    });
    expect(mockRedirect).toHaveBeenCalledWith("/");
  });
});
