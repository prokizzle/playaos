import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const { getCampYearFinanceSummary } = vi.hoisted(() => ({ getCampYearFinanceSummary: vi.fn() }));
vi.mock("@playa-os/portal-data/queries/year-financial-summary", () => ({ getCampYearFinanceSummary }));

import { UnplacedEventsNote, YearSummaryCards } from "./year-summary-cards";

const summary = {
  year: 2026,
  revenue: 450,
  paymentCount: 3,
  budgetTotal: 0,
  budgetSpent: 0,
  vendorPaid: 0,
  vendorOutstanding: 0,
  vendorCount: 0,
  memberCount: 109,
  eventIds: ["ev-a", "ev-b"],
  eventsWithoutYear: [] as { id: string; name: string }[],
};

describe("YearSummaryCards (playa-0i3qp.11.3.22)", () => {
  it("shows the whole camp year's totals", async () => {
    getCampYearFinanceSummary.mockResolvedValue(summary);

    const html = renderToStaticMarkup(await YearSummaryCards({ orgId: "org-1", year: 2026 }));

    expect(getCampYearFinanceSummary).toHaveBeenCalledWith("org-1", 2026);
    expect(html).toContain("$450");
    // paymentCount counts distinct payments: shown once, on the Revenue card, never as members with dues paid.
    expect(html.match(/3 payments collected/g)).toHaveLength(1);
    expect(html).not.toContain("dues paid");
    expect(html).toContain("in the 2026 camp year");
    expect(html).not.toContain("without a year");
  });

  it("says how many events without a year are left out", async () => {
    getCampYearFinanceSummary.mockResolvedValue({
      ...summary,
      eventsWithoutYear: [{ id: "ev-x", name: "Undated" }],
    });

    const html = renderToStaticMarkup(await YearSummaryCards({ orgId: "org-1", year: 2026 }));

    expect(html).toContain("1 event without a year not included.");
    expect(renderToStaticMarkup(<UnplacedEventsNote count={2} />)).toContain("2 events without a year not included.");
  });
});
