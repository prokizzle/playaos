import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AdminShellLayout } from "./AdminShellLayout";

// next/link renders as <a> in jsdom — no explicit mock needed.

const NAV_ITEMS = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/members", label: "Members" },
];

describe("AdminShellLayout", () => {
  describe("default chrome (existing API)", () => {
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

      expect(screen.getByLabelText("open sidebar")).toBeInTheDocument();
    });

    it("keeps the persistent sidebar visible from the md breakpoint up", () => {
      const { container } = render(
        <AdminShellLayout navItems={NAV_ITEMS} orgName="Camp" profileName="Bob">
          <div>content</div>
        </AdminShellLayout>,
      );

      expect(container.firstElementChild).toHaveClass("drawer", "md:drawer-open");
      expect(container.querySelector(".navbar")).toHaveClass("md:hidden");
    });

    it("closes the mobile drawer when a default nav link is clicked", () => {
      const { container } = render(
        <AdminShellLayout navItems={NAV_ITEMS} orgName="Camp" profileName="Bob">
          <div>content</div>
        </AdminShellLayout>,
      );
      const drawerToggle = container.querySelector(".drawer-toggle") as HTMLInputElement;
      drawerToggle.checked = true;

      fireEvent.click(screen.getByRole("link", { name: "Dashboard" }));

      expect(drawerToggle.checked).toBe(false);
    });

    it("renders org name in mobile navbar", () => {
      render(
        <AdminShellLayout navItems={NAV_ITEMS} orgName="My Camp" profileName="Bob">
          <div>content</div>
        </AdminShellLayout>,
      );

      const orgNames = screen.getAllByText("My Camp");
      expect(orgNames.length).toBeGreaterThanOrEqual(2);
    });

    it("hamburger's aria-controls matches the sidebar <aside> id (disclosure pattern wired correctly)", () => {
      const { container } = render(
        <AdminShellLayout navItems={NAV_ITEMS} orgName="Camp" profileName="Bob">
          <div>content</div>
        </AdminShellLayout>,
      );
      // The shell generates a useId-derived sidebar id and assigns it to
      // <aside>; DrawerHamburger should reference the same id via aria-controls.
      const trigger = screen.getByRole("button", { name: "open sidebar" });
      const ariaControls = trigger.getAttribute("aria-controls");
      expect(ariaControls).toBeTruthy();
      const referencedRegion = container.querySelector(`#${CSS.escape(ariaControls!)}`);
      expect(referencedRegion?.tagName).toBe("ASIDE");
    });

    it("renders the default Member View link to /member", () => {
      render(
        <AdminShellLayout navItems={NAV_ITEMS} orgName="Camp" profileName="Bob">
          <div>content</div>
        </AdminShellLayout>,
      );

      const memberViewLink = screen.getByRole("link", { name: /member view/i });
      expect(memberViewLink).toHaveAttribute("href", "/member");
    });
  });

  describe("extended slots", () => {
    it("renders `sidebarHeaderExtra` after the profile name in the sidebar header", () => {
      render(
        <AdminShellLayout
          navItems={NAV_ITEMS}
          orgName="Camp"
          profileName="Bob"
          sidebarHeaderExtra={<span data-testid="badge">Super Admin</span>}
        >
          <div>content</div>
        </AdminShellLayout>,
      );

      const badge = screen.getByTestId("badge");
      const profileName = screen.getByText("Bob");
      // Badge sits AFTER profile name in document order — header's vertical-stack contract.
      expect(profileName.compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("renders `navSlot` when only `navSlot` is provided (the new optional-navItems surface)", () => {
      // Pins the new API surface: `navItems` was made optional in this
      // PR so consumers like the portal can pass `navSlot={<AdminNav/>}`
      // without a placeholder navItems array.
      render(
        <AdminShellLayout
          navSlot={
            <nav data-testid="custom-nav">
              <a href="/custom">Custom Link</a>
            </nav>
          }
          orgName="Camp"
          profileName="Bob"
        >
          <div>content</div>
        </AdminShellLayout>,
      );

      expect(screen.getByTestId("custom-nav")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Custom Link" })).toHaveAttribute("href", "/custom");
    });

    it("falls back to default `navItems` rendering when `navSlot` is falsy (e.g. `false` from `cond && <Nav/>`)", () => {
      // Without the truthy check, `navSlot ?? <default>` would keep
      // `false` and leave the sidebar with no nav. Pin the fallback so
      // the common conditional pattern works as expected.
      render(
        <AdminShellLayout navItems={NAV_ITEMS} navSlot={false} orgName="Camp" profileName="Bob">
          <div>content</div>
        </AdminShellLayout>,
      );

      // Default nav items render — the falsy navSlot didn't suppress them.
      expect(screen.getByRole("link", { name: "Dashboard" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Members" })).toBeInTheDocument();
    });

    it("renders `navSlot` instead of the default nav when both are provided", () => {
      render(
        <AdminShellLayout
          navItems={NAV_ITEMS}
          navSlot={
            <nav data-testid="custom-nav">
              <a href="/custom">Custom Link</a>
            </nav>
          }
          orgName="Camp"
          profileName="Bob"
        >
          <div>content</div>
        </AdminShellLayout>,
      );

      expect(screen.getByTestId("custom-nav")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Custom Link" })).toHaveAttribute("href", "/custom");
      // Default nav items don't render — `navSlot` wins.
      expect(screen.queryByRole("link", { name: "Dashboard" })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Members" })).not.toBeInTheDocument();
    });

    it("renders `sidebarSections` between the main nav and the Member View link", () => {
      render(
        <AdminShellLayout
          navItems={NAV_ITEMS}
          orgName="Camp"
          profileName="Bob"
          sidebarSections={
            <div data-testid="extra-sections">
              <a href="/admin/settings">Advanced Settings</a>
            </div>
          }
        >
          <div>content</div>
        </AdminShellLayout>,
      );

      const extraSections = screen.getByTestId("extra-sections");
      const navDashboard = screen.getByRole("link", { name: "Dashboard" });
      const memberView = screen.getByRole("link", { name: /member view/i });

      // Order: Dashboard → extraSections → Member View
      expect(navDashboard.compareDocumentPosition(extraSections) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(extraSections.compareDocumentPosition(memberView) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("renders `sidebarFooter` at the very bottom of the sidebar", () => {
      render(
        <AdminShellLayout
          navItems={NAV_ITEMS}
          orgName="Camp"
          profileName="Bob"
          sidebarFooter={
            <button type="button" data-testid="signout">
              Sign Out
            </button>
          }
        >
          <div>content</div>
        </AdminShellLayout>,
      );

      const footer = screen.getByTestId("signout");
      const memberView = screen.getByRole("link", { name: /member view/i });
      // Footer sits BELOW Member View — terminal-actions contract.
      expect(memberView.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("respects `memberViewHref` and `memberViewLabel` overrides", () => {
      render(
        <AdminShellLayout
          navItems={NAV_ITEMS}
          orgName="Camp"
          profileName="Bob"
          memberViewHref="/member/dashboard"
          memberViewLabel="Switch to Member"
        >
          <div>content</div>
        </AdminShellLayout>,
      );

      const link = screen.getByRole("link", { name: /switch to member/i });
      expect(link).toHaveAttribute("href", "/member/dashboard");
      // Default label is gone.
      expect(screen.queryByRole("link", { name: /^member view$/i })).not.toBeInTheDocument();
    });

    it("hides the Member View link when `hideMemberView` is true", () => {
      render(
        <AdminShellLayout navItems={NAV_ITEMS} orgName="Camp" profileName="Bob" hideMemberView>
          <div>content</div>
        </AdminShellLayout>,
      );

      expect(screen.queryByRole("link", { name: /member view/i })).not.toBeInTheDocument();
    });

    it("renders `NavItem.icon` before the label inside each nav link", () => {
      render(
        <AdminShellLayout
          navItems={[{ href: "/admin", label: "Dashboard", icon: <span data-testid="dash-icon">★</span> }]}
          orgName="Camp"
          profileName="Bob"
        >
          <div>content</div>
        </AdminShellLayout>,
      );

      const link = screen.getByRole("link", { name: /dashboard/i });
      const icon = screen.getByTestId("dash-icon");
      // Icon is a child of the link AND appears before the label text in document order.
      expect(link).toContainElement(icon);
      expect(icon.compareDocumentPosition(link.lastChild!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });
});

it("supports a host-owned main landmark without nesting another main", () => {
  render(
    <main>
      <AdminShellLayout orgName="Camp" profileName="Admin" contentAs="div">
        <p>Content</p>
      </AdminShellLayout>
    </main>,
  );
  expect(screen.getAllByRole("main")).toHaveLength(1);
});
