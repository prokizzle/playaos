import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AdminShellLayout } from "./AdminShellLayout";

// next/link renders as <a> in jsdom — no explicit mock needed.

const NAV_ITEMS = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/members", label: "Members" },
];

describe("AdminShellLayout", () => {
  it("renders org name and profile name in the sidebar", () => {
    render(
      <AdminShellLayout navItems={NAV_ITEMS} orgName="Test Camp" profileName="Alice">
        <div>page content</div>
      </AdminShellLayout>,
    );

    expect(screen.getAllByText("Test Camp").length).toBeGreaterThan(0);
    expect(screen.getByText("Alice")).toBeInTheDocument();
  });

  it("renders all nav items as links", () => {
    render(
      <AdminShellLayout navItems={NAV_ITEMS} orgName="Camp" profileName="Bob">
        <div>content</div>
      </AdminShellLayout>,
    );

    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/admin");
    expect(screen.getByRole("link", { name: "Members" })).toHaveAttribute("href", "/admin/members");
  });

  it("renders children inside main", () => {
    render(
      <AdminShellLayout navItems={NAV_ITEMS} orgName="Camp" profileName="Bob">
        <p>Hello world</p>
      </AdminShellLayout>,
    );

    const main = screen.getByRole("main");
    expect(main).toContainElement(screen.getByText("Hello world"));
  });

  it("renders a mobile hamburger trigger", () => {
    render(
      <AdminShellLayout navItems={NAV_ITEMS} orgName="Camp" profileName="Bob">
        <div>content</div>
      </AdminShellLayout>,
    );

    // DaisyUI drawer uses a label as the hamburger toggle
    expect(screen.getByLabelText("open sidebar")).toBeInTheDocument();
  });

  it("renders org name in mobile navbar", () => {
    render(
      <AdminShellLayout navItems={NAV_ITEMS} orgName="My Camp" profileName="Bob">
        <div>content</div>
      </AdminShellLayout>,
    );

    // Org name appears in both mobile navbar and sidebar header
    const orgNames = screen.getAllByText("My Camp");
    expect(orgNames.length).toBeGreaterThanOrEqual(2);
  });
});
