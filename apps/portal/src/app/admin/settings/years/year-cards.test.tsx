// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ replace: vi.fn(), resyncYear: vi.fn(), activateYear: vi.fn(), beginNewYear: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: h.replace }),
  usePathname: () => "/admin/settings/years",
}));
vi.mock("./actions", () => ({
  beginNewYear: h.beginNewYear,
  finalizeYear: vi.fn(),
  resyncYear: h.resyncYear,
  saveLessonsLearned: vi.fn(),
}));

vi.mock("../../bookkeeping/actions", () => ({ activateYear: h.activateYear }));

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
    importUnverified: false,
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
    render(<YearCards canChangeYears years={[year(false)]} />);
    expect(screen.queryByRole("button", { name: "Re-check event link" })).toBeNull();
  });

  it("offers no re-check on a finalized year, whose re-check would archive its event", () => {
    render(<YearCards canChangeYears years={[year(true, "finalized")]} />);
    expect(screen.queryByRole("button", { name: "Re-check event link" })).toBeNull();
  });

  it("re-checks an unresolved year and shows its outcome as a notice", async () => {
    h.resyncYear.mockResolvedValue({
      success: true,
      data: [{ year: 2030, event: { eventId: EVENT_ID, link: "adopted", publication: "published", blocker: null } }],
    });
    render(<YearCards canChangeYears years={[year(true)]} />);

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

describe("YearCards lifecycle actions", () => {
  const event = { eventId: EVENT_ID, link: "adopted", publication: "needs_dates", blocker: null };

  beforeEach(() => {
    h.replace.mockReset();
    h.activateYear.mockReset();
    h.beginNewYear.mockReset();
  });

  it("offers Make active, not Finalize, on a planning year", async () => {
    h.activateYear.mockResolvedValue({ success: true, data: [{ year: 2030, event }] });
    render(<YearCards canChangeYears years={[year(false, "planning")]} />);
    expect(screen.queryByRole("button", { name: "Finalize 2030" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Make 2030 active" }));
    // The dialog has no `open` attribute, so jsdom reports its button as hidden.
    const confirm = screen.getAllByRole("button", { name: "Make 2030 active", hidden: true }).at(-1);
    if (!confirm) throw new Error("no confirm button");
    fireEvent.click(confirm);

    await waitFor(() => expect(h.activateYear).toHaveBeenCalledWith(2030));
    await waitFor(() => expect(h.replace).toHaveBeenCalled());
  });

  it("explains why a planning year waits while another year is active", () => {
    render(<YearCards canChangeYears years={[{ ...year(false, "planning"), year: 2031 }, year(false)]} />);
    expect(screen.queryByRole("button", { name: "Make 2031 active" })).toBeNull();
    expect(screen.getByText(/2030 is the active year\. Close it before you make 2031 active\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Finalize 2030" })).toBeTruthy();
  });

  it("says beginning the next year makes it active", async () => {
    h.beginNewYear.mockResolvedValue({ success: true, data: [{ year: 2031, event }] });
    render(<YearCards canChangeYears years={[year(false, "finalized")]} />);

    fireEvent.click(screen.getByRole("button", { name: "Begin 2031" }));
    expect(screen.getByText(/This starts 2031 and makes it the active year right away/)).toBeTruthy();
    const confirm = screen.getAllByRole("button", { name: "Begin 2031", hidden: true }).at(-1);
    if (!confirm) throw new Error("no confirm button");
    fireEvent.click(confirm);

    await waitFor(() => expect(h.beginNewYear).toHaveBeenCalledWith(2030));
  });

  it("says a year begun before an already finalized one stays in planning", () => {
    render(
      <YearCards canChangeYears years={[{ ...year(false, "finalized"), year: 2036 }, year(false, "finalized")]} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Begin 2031" }));
    expect(screen.getByText(/This starts 2031 in planning, because 2036 is already finalized/)).toBeTruthy();
  });

  it("hides the lifecycle actions from an admin without the finance role", () => {
    const years = [{ ...year(true, "planning"), year: 2031 }, year(false, "finalized"), year(true)];
    for (const item of years) {
      const { unmount } = render(<YearCards canChangeYears={false} years={[item]} />);
      expect(screen.queryByRole("button")).toBeNull();
      expect(screen.getByText(/You need the finance role/)).toBeTruthy();
      unmount();
    }
  });
});
