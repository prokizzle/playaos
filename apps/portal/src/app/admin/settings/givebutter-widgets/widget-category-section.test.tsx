// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { TierOption } from "./build-dues-tier-options";
import type { WidgetSection, WidgetTableRow } from "./build-widget-sections";
import { WidgetCategorySection } from "./widget-category-section";

vi.mock("./actions", () => ({
  upsertWidget: vi.fn(),
  toggleWidget: vi.fn(),
  deleteWidget: vi.fn(),
}));

const tierOptions: TierOption[] = [
  { key: "base", label: "Base Dues ($995)" },
  { key: "default", label: "Default (fallback)" },
];

const baseSection: WidgetSection = {
  category: "dues",
  title: "Dues Widgets",
  description: "Assign a different Givebutter widget per dues tier.",
  tierOptions,
  rows: [],
  configuredKeys: new Set(),
  duesZeroState: false,
};

const section = (overrides: Partial<WidgetSection> = {}): WidgetSection => ({ ...baseSection, ...overrides });

const tableRow: WidgetTableRow = {
  id: "w1",
  category: "dues",
  tier_key: "base",
  widget_id: "abc123",
  label: "Base widget",
  is_active: true,
  year: 2026,
  tierLabel: "Base Dues ($995)",
};

describe("WidgetCategorySection", () => {
  it("renders the heading and description", () => {
    render(<WidgetCategorySection scope={{ eventId: null, year: 2026 }} section={section()} />);
    expect(screen.getByRole("heading", { name: "Dues Widgets" })).toBeTruthy();
    expect(screen.getByText("Assign a different Givebutter widget per dues tier.")).toBeTruthy();
  });

  it("renders the dues zero state (and no form) when duesZeroState is set", () => {
    render(
      <WidgetCategorySection
        scope={{ eventId: null, year: 2026 }}
        section={section({ tierOptions: [], duesZeroState: true })}
      />,
    );
    expect(screen.getByText("No dues tiers are configured for this camp yet.")).toBeTruthy();
    const link = screen.getByRole("link", { name: /Set up dues tiers first/ }) as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("/admin/settings/fees");
    expect(screen.queryByLabelText("Widget ID")).toBeNull();
  });

  it("renders the form but no table when there are no configured rows", () => {
    render(<WidgetCategorySection scope={{ eventId: null, year: 2026 }} section={section()} />);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByLabelText("Widget ID")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Add Widget" })).toBeTruthy();
  });

  it("renders the table and form when rows are present", () => {
    render(
      <WidgetCategorySection
        scope={{ eventId: null, year: 2026 }}
        section={section({ rows: [tableRow], configuredKeys: new Set(["base"]) })}
      />,
    );
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.getByText("abc123")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Add or Update Widget" })).toBeTruthy();
    // configured key gets the "(update)" suffix in the select
    expect(screen.getByRole("option", { name: /Base Dues \(\$995\) \(update\)/ })).toBeTruthy();
  });
});
