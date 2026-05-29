import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mockPathname = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ usePathname: () => mockPathname() }));

import { PlatformNav } from "./platform-nav";

const ORG = "00000000-0000-4000-8000-000000000001";

describe("PlatformNav", () => {
  it("renders the global nav outside an org", () => {
    mockPathname.mockReturnValue("/");
    render(<PlatformNav />);
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Organizations" })).toHaveAttribute("href", "/orgs");
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");
    expect(screen.queryByRole("link", { name: /all organizations/i })).not.toBeInTheDocument();
  });

  it("treats /orgs and /orgs/new as global (not org-scoped)", () => {
    mockPathname.mockReturnValue("/orgs/new");
    render(<PlatformNav />);
    expect(screen.getByRole("link", { name: "Organizations" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Admins" })).not.toBeInTheDocument();
  });

  it("swaps to org-scoped nav with a back link inside an org", () => {
    mockPathname.mockReturnValue(`/orgs/${ORG}/integrations`);
    render(<PlatformNav />);

    expect(screen.getByRole("link", { name: /all organizations/i })).toHaveAttribute("href", "/orgs");
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", `/orgs/${ORG}`);
    expect(screen.getByRole("link", { name: "Admins" })).toHaveAttribute("href", `/orgs/${ORG}/admins`);
    expect(screen.getByRole("link", { name: "Integrations" })).toHaveAttribute("href", `/orgs/${ORG}/integrations`);
    expect(screen.getByRole("link", { name: "Developer" })).toHaveAttribute("href", `/orgs/${ORG}/developer`);
    expect(screen.getByRole("link", { name: "Audit" })).toHaveAttribute("href", `/orgs/${ORG}/audit`);
    // no global "Organizations" item while scoped to an org
    expect(screen.queryByRole("link", { name: "Organizations" })).not.toBeInTheDocument();
  });

  it("highlights the active org item", () => {
    mockPathname.mockReturnValue(`/orgs/${ORG}/integrations`);
    render(<PlatformNav />);
    expect(screen.getByRole("link", { name: "Integrations" })).toHaveClass("bg-primary");
    // org dashboard (exact-match) is not active on a sub-route
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveClass("bg-primary");
  });

  it("highlights the org dashboard only on the exact base path", () => {
    mockPathname.mockReturnValue(`/orgs/${ORG}`);
    render(<PlatformNav />);
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveClass("bg-primary");
  });

  describe("mobile drawer close", () => {
    afterEach(() => {
      for (const el of document.querySelectorAll("input.drawer-toggle")) el.remove();
    });

    it("unchecks the drawer-toggle when a nav link is clicked", () => {
      const toggle = document.createElement("input");
      toggle.type = "checkbox";
      toggle.className = "drawer-toggle";
      toggle.checked = true;
      document.body.appendChild(toggle);

      mockPathname.mockReturnValue("/");
      render(<PlatformNav />);
      fireEvent.click(screen.getByRole("link", { name: "Organizations" }));

      expect(toggle.checked).toBe(false);
    });
  });
});
