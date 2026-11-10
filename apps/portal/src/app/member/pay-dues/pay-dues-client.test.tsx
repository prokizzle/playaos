// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DuesTier } from "@/lib/content";

import { PayDuesClient } from "./pay-dues-client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

vi.mock("@/components/commitments/commitments-form", () => ({
  CommitmentsForm: () => null,
}));

vi.mock("@/components/payments/dues-tier-selector", () => ({
  DuesTierSelector: () => <div data-testid="dues-tier-selector" />,
}));

vi.mock("@/components/payments/givebutter-widget", () => ({
  GivebutterWidget: ({ widgetId }: { widgetId: string }) => (
    <div data-testid="givebutter-widget" data-widget-id={widgetId} />
  ),
}));

vi.mock("@/components/richtext-html", () => ({
  RichText: () => null,
}));

vi.mock("./actions", () => ({ saveDuesTier: vi.fn() }));

const tiers = [
  { id: "base" as DuesTier, name: "Base", amount: 100, guideline: "", description: "" },
  { id: "standard" as DuesTier, name: "Standard", amount: 200, guideline: "", description: "" },
];

const baseProps = {
  widgets: [],
  givebutterAccountId: "acct-1",
  tiers,
  blockedTiers: {},
  commitments: [],
  commitmentValues: {},
  saveCommitmentsAction: vi.fn(),
  saveDuesTierAction: vi.fn(async () => undefined),
  nonprofitNoteHtml: "<p>note</p>",
};

describe("PayDuesClient payment gating (PLA-218)", () => {
  it("does not mount Givebutter until a tier is selected", () => {
    render(
      <PayDuesClient
        {...baseProps}
        initialTier={null}
        widgets={[
          {
            id: "w1",
            category: "dues",
            tier_key: "default",
            widget_id: "fallback",
            label: null,
            is_active: true,
            year: 2026,
          },
        ]}
      />,
    );

    expect(screen.queryByTestId("givebutter-widget")).toBeNull();
    expect(screen.getByText("Select a tier above to continue to payment.")).toBeTruthy();
  });

  it("mounts Givebutter when a tier is selected and a widget is configured", () => {
    render(
      <PayDuesClient
        {...baseProps}
        initialTier={"base" as DuesTier}
        widgets={[
          {
            id: "w1",
            category: "dues",
            tier_key: "base",
            // Alphanumeric only — production GivebutterWidget strips other chars.
            widget_id: "basewidget",
            label: null,
            is_active: true,
            year: 2026,
          },
        ]}
      />,
    );

    const widget = screen.getByTestId("givebutter-widget");
    expect(widget.getAttribute("data-widget-id")).toBe("basewidget");
  });

  it("shows a tier-specific message when the tier has no payment widget", () => {
    render(<PayDuesClient {...baseProps} initialTier={"base" as DuesTier} widgets={[]} />);

    expect(screen.queryByTestId("givebutter-widget")).toBeNull();
    expect(
      screen.getByText(
        "Payment for this tier is not configured yet. Contact camp leadership for help completing your dues.",
      ),
    ).toBeTruthy();
  });

  it("omits the payment card when there are no tiers and no widget", () => {
    render(<PayDuesClient {...baseProps} initialTier={null} tiers={[]} />);

    expect(screen.queryByText("Complete Payment")).toBeNull();
    expect(screen.queryByTestId("givebutter-widget")).toBeNull();
  });
});
