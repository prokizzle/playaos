// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPathname = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ usePathname: () => mockPathname() }));

import { SettingsNav } from "./settings-nav";

// Plain DOM assertions rather than jest-dom matchers — mirrors admin-nav.test.tsx.
describe("SettingsNav", () => {
  beforeEach(() => {
    mockPathname.mockReturnValue("/admin/settings");
  });

  it("hides super-admin-only pages (Sign-in Options, Cron, Queues) for a non-super-admin", () => {
    render(<SettingsNav adminRoles={[]} isFullAdmin={true} isSuperAdmin={false} />);
    expect(screen.queryByRole("link", { name: "Sign-in Options" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Cron & Reminders" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Queues" })).toBeNull();
  });

  it("shows super-admin-only pages for a super admin", () => {
    render(<SettingsNav adminRoles={[]} isFullAdmin={true} isSuperAdmin={true} />);
    expect(screen.getByRole("link", { name: "Sign-in Options" }).getAttribute("href")).toBe("/admin/settings/auth");
    expect(screen.getByRole("link", { name: "Cron & Reminders" }).getAttribute("href")).toBe("/admin/settings/cron");
    expect(screen.getByRole("link", { name: "Queues" }).getAttribute("href")).toBe("/admin/settings/queues");
  });

  it("hides finance-gated items for a non-full-admin without the finance role", () => {
    render(<SettingsNav adminRoles={["membership"]} isFullAdmin={false} isSuperAdmin={false} />);
    expect(screen.queryByRole("link", { name: "Dues Tiers" })).toBeNull();
  });

  it("shows finance-gated items for a finance-role user", () => {
    render(<SettingsNav adminRoles={["finance"]} isFullAdmin={false} isSuperAdmin={false} />);
    expect(screen.getByRole("link", { name: "Dues Tiers" }).getAttribute("href")).toBe("/admin/settings/fees");
  });

  it("keeps the Integrations item but drops its super-admin-only siblings (Cron, Queues) for a non-super-admin", () => {
    render(<SettingsNav adminRoles={[]} isFullAdmin={true} isSuperAdmin={false} />);
    expect(screen.getByRole("link", { name: "Integrations" }).getAttribute("href")).toBe(
      "/admin/settings/integrations",
    );
    expect(screen.queryByRole("link", { name: "Cron & Reminders" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Queues" })).toBeNull();
  });
});
