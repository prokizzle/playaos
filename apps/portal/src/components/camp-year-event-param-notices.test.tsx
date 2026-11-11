// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { replace, search } = vi.hoisted(() => ({ replace: vi.fn(), search: { current: "" } }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/admin/bookkeeping",
  useSearchParams: () => new URLSearchParams(search.current),
}));

import { CampYearEventParamNotices } from "./camp-year-event-param-notices";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";

describe("CampYearEventParamNotices", () => {
  beforeEach(() => {
    replace.mockReset();
  });

  it("renders the notice from the URL and drops only its param on Dismiss", () => {
    search.current = `tab=all&campYearEvent=2026.adopted.needs_dates.-.${EVENT_ID}`;
    render(<CampYearEventParamNotices />);

    expect(screen.getByRole("alert").textContent).toContain("The 2026 event stays a draft");
    expect(screen.getByRole("link", { name: "Add dates" }).getAttribute("href")).toBe(`/admin/events/${EVENT_ID}/edit`);

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(replace).toHaveBeenCalledWith("/admin/bookkeeping?tab=all", { scroll: false });
  });

  it("renders nothing for a malformed value", () => {
    search.current = "campYearEvent=2026.adopted.-.-.not-a-uuid";
    const { container } = render(<CampYearEventParamNotices />);
    expect(container.textContent).toBe("");
  });

  it("offers no re-check without a resync action", () => {
    search.current = "campYearEvent=2026.ambiguous.-.camp_year_event_ambiguous.-";
    render(<CampYearEventParamNotices />);
    expect(screen.queryByRole("button", { name: "Re-check event link" })).toBeNull();
  });

  it("offers no re-check for a year that is not open", () => {
    search.current = "campYearEvent=2026.ambiguous.-.camp_year_event_ambiguous.-";
    render(<CampYearEventParamNotices actions={{ resyncYear: vi.fn() }} recheckableYears={[2027]} />);
    expect(screen.getByRole("alert").textContent).toContain("Several events fall in 2026");
    expect(screen.queryByRole("button", { name: "Re-check event link" })).toBeNull();
  });

  it("re-checks an unresolved year and replaces the notice with the new outcome", async () => {
    search.current = "tab=all&campYearEvent=2026.ambiguous.-.camp_year_event_ambiguous.-";
    const resyncYear = vi.fn().mockResolvedValue({
      success: true,
      data: [{ year: 2026, event: { eventId: EVENT_ID, link: "adopted", publication: "published", blocker: null } }],
    });
    render(<CampYearEventParamNotices actions={{ resyncYear }} recheckableYears={[2026]} />);

    fireEvent.click(screen.getByRole("button", { name: "Re-check event link" }));

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(
        `/admin/bookkeeping?tab=all&campYearEvent=2026.adopted.published.-.${EVENT_ID}`,
        { scroll: false },
      ),
    );
    expect(resyncYear).toHaveBeenCalledWith(2026);
  });

  it("shows the lifecycle's refusal and keeps the notice", async () => {
    search.current = "campYearEvent=2026.ambiguous.-.camp_year_event_ambiguous.-";
    const resyncYear = vi.fn().mockResolvedValue({ success: false, error: "Camp year 2026 not found" });
    render(<CampYearEventParamNotices actions={{ resyncYear }} recheckableYears={[2026]} />);

    fireEvent.click(screen.getByRole("button", { name: "Re-check event link" }));

    expect(await screen.findByText("Camp year 2026 not found")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });
});
