// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPathname = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ usePathname: () => mockPathname() }));
vi.mock("@playaos/ui-kit", async () => ({
  ...(await import("../../../../packages/ui/src/SidebarNav")),
  ...(await import("../../../../packages/ui/src/drawer")),
}));
// The resolver module also exports the db loader; the nav only uses the pure resolver.
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

import { resolveEffectiveEventFeatures } from "@playa-os/portal-data/org/event-features";

import { AdminNav } from "./admin-nav";
import { MemberNav } from "./member-nav";

const NONPROFIT = resolveEffectiveEventFeatures({ preset: "nonprofit", features: {} }, null);
// Production camps store explicit flags for older features only (BikeRentals etc.).
const CAMP = resolveEffectiveEventFeatures(
  { preset: "theme_camp", features: { BikeRentals: false, CrewManagement: false, VehicleRegistration: false } },
  null,
);

const link = (name: string) => screen.queryByRole("link", { name });

beforeEach(() => mockPathname.mockReturnValue("/"));

describe("AdminNav capability filtering", () => {
  it("hides camp-only modules for a nonprofit and keeps shared and generic ones", () => {
    render(<AdminNav adminRoles={[]} isFullAdmin eventFeatures={NONPROFIT} />);
    for (const hidden of ["Shelters", "Packing List", "Kitchen", "Inventory", "Check-In"]) {
      expect(link(hidden), hidden).toBeNull();
    }
    for (const shown of ["Applications", "Shifts", "Dues", "Budget", "Vendors", "Documents", "Tasks", "Meetings"]) {
      expect(link(shown), shown).not.toBeNull();
    }
  });

  it("keeps every camp module for a camp", () => {
    render(<AdminNav adminRoles={[]} isFullAdmin eventFeatures={CAMP} />);
    for (const shown of ["Shelters", "Packing List", "Kitchen", "Inventory", "Check-In", "Shifts", "Meetings"]) {
      expect(link(shown), shown).not.toBeNull();
    }
    // Bike pages follow BikeRentals (playa-0i3qp.11.21); this camp stores it off.
    expect(link("Bike Fleet")).toBeNull();
  });

  it("shows Bike Fleet for a camp with BikeRentals on and an event with no preset", () => {
    const event = { preset: null, featureOverrides: {} };
    const features = resolveEffectiveEventFeatures({ preset: "theme_camp", features: { BikeRentals: true } }, event);
    render(<AdminNav adminRoles={[]} isFullAdmin eventFeatures={features} />);
    expect(link("Bike Fleet")).not.toBeNull();
  });

  it("follows an event override that narrows the camp", () => {
    const event = { preset: null, featureOverrides: { KitchenManagement: false } };
    const features = resolveEffectiveEventFeatures({ preset: "theme_camp", features: {} }, event);
    render(<AdminNav adminRoles={[]} isFullAdmin eventFeatures={features} />);
    expect(link("Kitchen")).toBeNull();
    expect(link("Shelters")).not.toBeNull();
  });
});

describe("MemberNav capability filtering", () => {
  it("hides shelter, packing and playa resources for a nonprofit", () => {
    render(<MemberNav eventFeatures={NONPROFIT} />);
    for (const hidden of ["Shelter", "Packing List", "Playa Resources"]) expect(link(hidden), hidden).toBeNull();
    for (const shown of ["Shifts", "Meetings", "Documents", "Pay Dues"]) expect(link(shown), shown).not.toBeNull();
  });

  it("keeps them for a camp", () => {
    render(<MemberNav eventFeatures={CAMP} />);
    for (const shown of ["Shelter", "Packing List", "Playa Resources", "Shifts", "Meetings"]) {
      expect(link(shown), shown).not.toBeNull();
    }
    expect(link("Bikes")).toBeNull();
  });

  it("shows Bikes when the camp turned bike rentals on", () => {
    const features = resolveEffectiveEventFeatures({ preset: "theme_camp", features: { BikeRentals: true } }, null);
    render(<MemberNav eventFeatures={features} />);
    expect(link("Bikes")).not.toBeNull();
  });
});
