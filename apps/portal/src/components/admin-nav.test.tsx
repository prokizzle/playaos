// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPathname = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ usePathname: () => mockPathname() }));

import { AdminNav } from "./admin-nav";

// Plain DOM assertions (getAttribute / classList) rather than jest-dom matchers
// so the test passes under both root vitest (jest-dom loaded) and the portal
// filter (node→jsdom override, no jest-dom setup). Mirrors member-nav.test.tsx.
describe("AdminNav", () => {
  beforeEach(() => {
    mockPathname.mockReturnValue("/admin/dashboard");
  });

  it("always shows ungated items (Dashboard, Communications) regardless of roles", () => {
    render(<AdminNav adminRoles={[]} isFullAdmin={false} />);
    expect(screen.getByRole("link", { name: "Dashboard" }).getAttribute("href")).toBe("/admin/dashboard");
    expect(screen.getByRole("link", { name: "Documents" }).getAttribute("href")).toBe("/admin/documents");
  });

  it("hides finance-gated items for a user without the finance role", () => {
    render(<AdminNav adminRoles={["membership"]} isFullAdmin={false} />);
    expect(screen.queryByRole("link", { name: "Payments" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Dues" })).toBeNull();
    // membership-gated items are visible for this user
    expect(screen.getByRole("link", { name: "Members" }).getAttribute("href")).toBe("/admin/members");
  });

  it("shows finance-gated items for a finance-role user", () => {
    render(<AdminNav adminRoles={["finance"]} isFullAdmin={false} />);
    expect(screen.getByRole("link", { name: "Payments" }).getAttribute("href")).toBe("/admin/payments");
    expect(screen.getByRole("link", { name: "Dues" }).getAttribute("href")).toBe("/admin/dues");
    // but NOT membership-gated items
    expect(screen.queryByRole("link", { name: "Members" })).toBeNull();
  });

  it("shows Vendors to a finance delegate and hides it from an operations-only delegate", () => {
    const { unmount } = render(<AdminNav adminRoles={["finance"]} isFullAdmin={false} />);
    expect(screen.getByRole("link", { name: "Vendors" }).getAttribute("href")).toBe("/admin/vendors");
    unmount();

    render(<AdminNav adminRoles={["operations"]} isFullAdmin={false} />);
    expect(screen.queryByRole("link", { name: "Vendors" })).toBeNull();
    expect(screen.getByRole("link", { name: "Logistics" }).getAttribute("href")).toBe("/admin/logistics");
  });

  it("shows every gated item for a full admin / superuser", () => {
    render(<AdminNav adminRoles={[]} isFullAdmin={true} />);
    expect(screen.getByRole("link", { name: "Payments" })).toBeDefined();
    expect(screen.getByRole("link", { name: "Members" })).toBeDefined();
    expect(screen.getByRole("link", { name: "Shelters" })).toBeDefined();
  });

  it("drops a section whose every item is gated away (Finance hidden for membership-only)", () => {
    render(<AdminNav adminRoles={["membership"]} isFullAdmin={false} />);
    // "Finance" is a section title-only string (no link with that label).
    expect(screen.queryByText("Finance")).toBeNull();
    // "Members" section survives — its title is the non-link "Members" occurrence
    // ("Members" is both the section title and an item label).
    const membersTitle = screen.getAllByText("Members").find((el) => el.tagName !== "A");
    expect(membersTitle).toBeDefined();
  });

  it("highlights the active item on a sub-path (prefix match)", () => {
    mockPathname.mockReturnValue("/admin/members/abc-123");
    render(<AdminNav adminRoles={[]} isFullAdmin={true} />);
    expect(screen.getByRole("link", { name: "Members" }).classList.contains("bg-primary")).toBe(true);
  });

  it("does not light the exact-match Dashboard on a sub-route", () => {
    mockPathname.mockReturnValue("/admin/members");
    render(<AdminNav adminRoles={[]} isFullAdmin={true} />);
    expect(screen.getByRole("link", { name: "Dashboard" }).classList.contains("bg-primary")).toBe(false);
  });
});
