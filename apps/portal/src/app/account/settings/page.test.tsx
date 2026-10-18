import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const { requireContext, redirectMock } = vi.hoisted(() => ({
  requireContext: vi.fn(),
  redirectMock: vi.fn((path: string): never => {
    throw new Error(`redirect:${path}`);
  }),
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: requireContext }));
vi.mock("next/navigation", () => ({ usePathname: () => "/account/settings", redirect: redirectMock }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("@/components/user-menu", () => ({ UserMenu: () => <button type="button">Account menu</button> }));
vi.mock("../../member/settings/account/account-settings", () => ({ default: () => <p>Credential settings</p> }));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { AuthError } from "@playa-os/portal-infra/errors/errors";

import AccountSettingsPage from "./page";

beforeEach(() => {
  requireContext.mockReset().mockResolvedValue({ email: "member@example.com" });
});

it("renders independent credential settings with return navigation and account controls", async () => {
  render(await AccountSettingsPage());
  expect(screen.getByText("Credential settings")).toBeDefined();
  expect(screen.getByRole("link", { name: "Back to camp" }).getAttribute("href")).toBe("/member/dashboard");
  expect(screen.getByRole("button", { name: "Account menu" })).toBeDefined();
  expect(screen.getByRole("link", { name: "Account & Security" }).getAttribute("href")).toBe("/account/settings");
  expect(screen.getByRole("link", { name: "Appearance" }).getAttribute("href")).toBe("/member/settings/theme");
  expect(screen.getByRole("link", { name: "Preferences" }).getAttribute("href")).toBe("/member/settings/preferences");
  expect(requireContext).toHaveBeenCalledOnce();
});

it("rejects authentication failure before rendering settings", async () => {
  requireContext.mockRejectedValueOnce(new Error("Authentication required"));
  await expect(AccountSettingsPage()).rejects.toThrow("Authentication required");
});

it("redirects authenticated users without a camp profile to no-access", async () => {
  requireContext.mockRejectedValueOnce(AuthError.profileNotFound());
  await expect(AccountSettingsPage()).rejects.toThrow("redirect:/no-access");
  expect(redirectMock).toHaveBeenCalledWith("/no-access");
});
