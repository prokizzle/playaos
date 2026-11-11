// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ replace: vi.fn(), resyncYear: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: h.replace }),
  usePathname: () => "/admin/settings/years",
}));
vi.mock("./actions", () => ({
  beginNewYear: vi.fn(),
  finalizeYear: vi.fn(),
  resyncYear: h.resyncYear,
  saveLessonsLearned: vi.fn(),
}));

import { YearCards } from "./year-cards";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";

function year(eventLinkUnresolved: boolean, status = "active") {
  return {
    year: 2030,
    status,
    started_at: null,
    finalized_at: null,
    rolled_from_year: null,
    lessons_learned: null,
    hasNextYear: false,
    eventLinkUnresolved,
    stats: { vendors: 0, inventory: 0, discounts: 0, dates: 0 },
  };
}

describe("YearCards re-check event link (playa-0i3qp.11.5.6)", () => {
  beforeEach(() => {
    h.replace.mockReset();
    h.resyncYear.mockReset();
  });

  it("offers no re-check when the year's event link is resolved", () => {
    render(<YearCards years={[year(false)]} />);
    expect(screen.queryByRole("button", { name: "Re-check event link" })).toBeNull();
  });

  it("offers no re-check on a finalized year, whose re-check would archive its event", () => {
    render(<YearCards years={[year(true, "finalized")]} />);
    expect(screen.queryByRole("button", { name: "Re-check event link" })).toBeNull();
  });

  it("re-checks an unresolved year and shows its outcome as a notice", async () => {
    h.resyncYear.mockResolvedValue({
      success: true,
      data: [{ year: 2030, event: { eventId: EVENT_ID, link: "adopted", publication: "published", blocker: null } }],
    });
    render(<YearCards years={[year(true)]} />);

    fireEvent.click(screen.getByRole("button", { name: "Re-check event link" }));

    await waitFor(() =>
      expect(h.replace).toHaveBeenCalledWith(
        `/admin/settings/years?campYearEvent=2030.adopted.published.-.${EVENT_ID}`,
        { scroll: false },
      ),
    );
    expect(h.resyncYear).toHaveBeenCalledWith(2030);
  });
});
