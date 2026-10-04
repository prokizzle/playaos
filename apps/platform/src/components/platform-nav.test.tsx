import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mockPathname = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ usePathname: () => mockPathname() }));

const mockGetOrgName = vi.hoisted(() => vi.fn().mockResolvedValue("Acme Camp"));
vi.mock("./platform-nav-actions", () => ({ getPlatformOrgName: (...a: unknown[]) => mockGetOrgName(...a) }));

import { PlatformNav } from "./platform-nav";

const ORG = "00000000-0000-4000-8000-000000000001";

describe("PlatformNav", () => {
  it("renders the global nav outside an org", () => {
    mockPathname.mockReturnValue("/");
    render(<PlatformNav />);
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Organizations" })).toHaveAttribute("href", "/orgs");
    // No global Settings link — the platform account page was an empty placeholder (impeccable P2).
    expect(screen.queryByRole("link", { name: "Settings" })).not.toBeInTheDocument();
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
    expect(screen.getByRole("link", { name: "Migration" })).toHaveAttribute("href", `/orgs/${ORG}/migration`);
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

  it("fetches and shows the active org's name in the header", async () => {
    mockGetOrgName.mockResolvedValueOnce("Acme Camp");
    mockPathname.mockReturnValue(`/orgs/${ORG}/integrations`);
    render(<PlatformNav />);
    await waitFor(() => expect(mockGetOrgName).toHaveBeenCalledWith(ORG));
    expect(await screen.findByText("Acme Camp")).toBeInTheDocument();
  });

  it("falls back to a generic label before the name loads / when unavailable", async () => {
    mockGetOrgName.mockResolvedValueOnce(null);
    mockPathname.mockReturnValue(`/orgs/${ORG}`);
    render(<PlatformNav />);
    expect(screen.getByText("Organization")).toBeInTheDocument();
  });

  it("does not show the previous org's name while switching to another org", async () => {
    mockGetOrgName.mockResolvedValueOnce("Acme Camp");
    mockPathname.mockReturnValue(`/orgs/${ORG}/integrations`);
    const { rerender } = render(<PlatformNav />);
    expect(await screen.findByText("Acme Camp")).toBeInTheDocument();

    // Switch to a different org whose name fetch is still in flight (never resolves this tick).
    mockGetOrgName.mockReturnValueOnce(new Promise<string>(() => undefined));
    mockPathname.mockReturnValue("/orgs/22222222-2222-4222-8222-222222222222/integrations");
    rerender(<PlatformNav />);

    expect(screen.queryByText("Acme Camp")).not.toBeInTheDocument();
    expect(screen.getByText("Organization")).toBeInTheDocument();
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
