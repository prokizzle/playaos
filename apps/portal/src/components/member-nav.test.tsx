// @vitest-environment jsdom

import type { ComponentType } from "react";

import type { MemberFeatureAccess } from "@playa-os/portal-data/settings/member-features";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mockPathname = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ usePathname: () => mockPathname() }));

// Exercise the real navigation components without importing unrelated UI-kit modules.
vi.mock("@playaos/ui-kit", async () => ({
  ...(await import("../../../../packages/ui/src/SidebarNav")),
  ...(await import("../../../../packages/ui/src/drawer")),
}));

type MemberNavProps = {
  access?: MemberFeatureAccess;
  inGroup?: boolean;
  unreadNotifications?: number;
};

// MemberNav captures NEXT_PUBLIC_MARKETPLACE_URL at module-eval, so the env must
// be set BEFORE the dynamic import or the Marketplace cases flake when CI has the
// var set.
//
// vi.resetModules() tears down and re-imports the whole module graph, so calling
// it per test made the first test in this file cost 6-7s against a 10s timeout
// (PLA-503). Only the Marketplace-URL cases actually need a different env value;
// every other test shares the single default-env instance loaded in beforeAll.
async function loadMemberNav(marketplaceUrl?: string): Promise<ComponentType<MemberNavProps>> {
  vi.resetModules();
  if (marketplaceUrl === undefined) {
    vi.stubEnv("NEXT_PUBLIC_MARKETPLACE_URL", "");
  } else {
    vi.stubEnv("NEXT_PUBLIC_MARKETPLACE_URL", marketplaceUrl);
  }
  return (await import("./member-nav")).MemberNav;
}

// Uses plain DOM assertions (getAttribute / classList) rather than jest-dom
// matchers so the test passes under both root vitest (jest-dom loaded) and the
// portal filter (node→jsdom override, no jest-dom setup).
describe("MemberNav", () => {
  // Loaded once with the default (unset) Marketplace URL and reused by every test
  // that doesn't need a different one. Re-importing later for a Marketplace case
  // doesn't invalidate this reference — it points at the already-evaluated module.
  let MemberNav: ComponentType<MemberNavProps>;

  beforeAll(async () => {
    MemberNav = await loadMemberNav();
  });

  beforeEach(() => {
    mockPathname.mockReturnValue("/member/dashboard");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("always shows Notifications — it is core, not feature-gated", () => {
    // Every member feature disabled: the inbox must survive, like Dashboard/Profile/Settings.
    // /member/notifications maps to no MEMBER_FEATURES prefix, so featureKeyForPath is null.
    render(<MemberNav access={{ shifts: false, payments: false, documents: false }} />);
    expect(screen.getByRole("link", { name: /Notifications/ })).toBeTruthy();
  });

  it("badges the Notifications link with the unread count", () => {
    render(<MemberNav unreadNotifications={4} />);
    expect(screen.getByTestId("nav-badge-/member/notifications").textContent).toContain("4");
  });

  it("shows no badge when nothing is unread", () => {
    render(<MemberNav unreadNotifications={0} />);
    expect(screen.queryByTestId("nav-badge-/member/notifications")).toBeNull();
  });

  it("shows no badge when the count is not supplied", () => {
    // Default is 0 — a caller that forgets to pass the count must not render a stray badge.
    render(<MemberNav />);
    expect(screen.queryByTestId("nav-badge-/member/notifications")).toBeNull();
  });

  it("renders the flat section labels (no accordion)", () => {
    render(<MemberNav />);
    // Section titles are plain text divs, not links. "Camp"/"Resources" are
    // title-only; "Payments" is both a section title and an item label, so the
    // title is the non-link occurrence.
    expect(screen.getByText("Camp")).toBeDefined();
    expect(screen.getByText("Resources")).toBeDefined();
    const paymentsTitle = screen.getAllByText("Payments").find((el) => el.tagName !== "A");
    expect(paymentsTitle).toBeDefined();
  });

  it("hides My Group for a member who leads no group (no dead link)", () => {
    render(<MemberNav />);
    expect(screen.queryByText("My Group")).toBeNull();
  });

  it("shows My Group for anyone in a group — leader or managed member", () => {
    render(<MemberNav inGroup />);
    const link = screen.getByText("My Group").closest("a");
    expect(link?.getAttribute("href")).toBe("/member/group");
  });

  it("always shows Events — registration is core, not feature-gated", () => {
    render(<MemberNav access={{ shifts: false, meetings: false, "important-dates": false }} />);
    expect(screen.getByRole("link", { name: "Events" }).getAttribute("href")).toBe("/member/events");
  });

  it("renders the expected item hrefs", () => {
    render(<MemberNav />);
    expect(screen.getByRole("link", { name: "Dashboard" }).getAttribute("href")).toBe("/member/dashboard");
    expect(screen.getByRole("link", { name: "Profile" }).getAttribute("href")).toBe("/member/profile");
    expect(screen.getByRole("link", { name: "Shifts" }).getAttribute("href")).toBe("/member/shifts");
    expect(screen.getByRole("link", { name: "Payments" }).getAttribute("href")).toBe("/member/payments");
    expect(screen.getByRole("link", { name: "Pay Dues" }).getAttribute("href")).toBe("/member/pay-dues");
    expect(screen.getByRole("link", { name: "Directory" }).getAttribute("href")).toBe("/member/directory");
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/member/settings");
  });

  it("highlights the active item on its exact path", () => {
    mockPathname.mockReturnValue("/member/payments");
    render(<MemberNav />);
    expect(screen.getByRole("link", { name: "Payments" }).classList.contains("bg-primary")).toBe(true);
    expect(screen.getByRole("link", { name: "Dashboard" }).classList.contains("bg-primary")).toBe(false);
  });

  it("highlights the active item on a sub-path (prefix match)", () => {
    mockPathname.mockReturnValue("/member/payments/abc-123");
    render(<MemberNav />);
    expect(screen.getByRole("link", { name: "Payments" }).classList.contains("bg-primary")).toBe(true);
  });

  it("does not render the Marketplace item when NEXT_PUBLIC_MARKETPLACE_URL is unset", () => {
    render(<MemberNav />);
    expect(screen.queryByRole("link", { name: "Marketplace" })).toBeNull();
  });

  it("renders the Marketplace item when NEXT_PUBLIC_MARKETPLACE_URL is set", async () => {
    const MemberNav = await loadMemberNav("https://marketplace.example.com");
    render(<MemberNav />);
    const marketplace = screen.getByRole("link", { name: "Marketplace" });
    expect(marketplace.getAttribute("href")).toBe("https://marketplace.example.com");
    expect(marketplace.getAttribute("target")).toBe("_blank");
  });

  describe("feature ACL filtering", () => {
    // Reuses the outer default-env instance — these cases vary only by `access`.
    it("hides a disabled feature and preserves its section when other items remain", () => {
      render(<MemberNav access={{ shifts: false }} />);
      expect(screen.queryByRole("link", { name: "Shifts" })).toBeNull();
      // Camp section still visible — shelter, meetings etc. still present
      expect(screen.getByText("Camp")).toBeDefined();
    });

    it("drops an entire section when all its items are disabled", () => {
      // Disable all Payments features
      render(<MemberNav access={{ payments: false, "pay-dues": false, "pay-rv-fees": false }} />);
      expect(screen.queryByText("Payments")).toBeNull();
    });

    it("always renders core items regardless of access map", () => {
      render(<MemberNav access={{ dashboard: false, profile: false, settings: false }} />);
      expect(screen.getByRole("link", { name: "Dashboard" })).toBeDefined();
      expect(screen.getByRole("link", { name: "Profile" })).toBeDefined();
      expect(screen.getByRole("link", { name: "Settings" })).toBeDefined();
    });

    it("hides Marketplace when disabled via access even when env var is set", async () => {
      const MemberNavWithMarketplace = await loadMemberNav("https://marketplace.example.com");
      render(<MemberNavWithMarketplace access={{ marketplace: false }} />);
      expect(screen.queryByRole("link", { name: "Marketplace" })).toBeNull();
    });
  });

  describe("mobile drawer close", () => {
    afterEach(() => {
      for (const el of document.querySelectorAll("input.drawer-toggle")) el.remove();
    });

    it("unchecks the drawer-toggle when an internal nav link is clicked", () => {
      const toggle = document.createElement("input");
      toggle.type = "checkbox";
      toggle.className = "drawer-toggle";
      toggle.checked = true;
      document.body.appendChild(toggle);

      render(<MemberNav />);
      fireEvent.click(screen.getByRole("link", { name: "Profile" }));

      expect(toggle.checked).toBe(false);
    });
  });
});
