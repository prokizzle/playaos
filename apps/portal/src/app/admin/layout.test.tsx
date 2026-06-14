import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { describe, expect, it, vi } from "vitest";

const redirectMock = vi.hoisted(() =>
  vi.fn((href: string) => {
    throw new Error(`redirect:${href}`);
  }),
);
const requireAdminContextMock = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: requireAdminContextMock,
}));

vi.mock("@/components/admin-nav", () => ({
  AdminNav: () => null,
}));

vi.mock("./admin-providers", () => ({
  AdminProviders: ({ children }: { children: React.ReactNode }) => children,
}));

import AdminLayout from "./layout";

describe("AdminLayout", () => {
  it("redirects signed-in users without a camp profile to no-access", async () => {
    requireAdminContextMock.mockRejectedValueOnce(AuthError.profileNotFound());

    await expect(AdminLayout({ children: <div /> })).rejects.toThrow("redirect:/no-access");

    expect(redirectMock).toHaveBeenCalledWith("/no-access");
  });
});
