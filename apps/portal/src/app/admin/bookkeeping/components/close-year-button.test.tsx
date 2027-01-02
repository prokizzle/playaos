// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh, replace }),
  usePathname: () => "/admin/bookkeeping",
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { CloseYearButton } from "./close-year-button";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  refresh.mockReset();
  replace.mockReset();
  HTMLDialogElement.prototype.showModal ??= vi.fn();
  HTMLDialogElement.prototype.close ??= vi.fn();
});

describe("CloseYearButton", () => {
  it("carries both the closed year's and the new year's event notices in the URL", async () => {
    const closeYear = vi.fn().mockResolvedValue({
      success: true,
      data: [
        { year: 2025, event: { eventId: EVENT_ID, link: "adopted", publication: null, blocker: null } },
        {
          year: 2026,
          event: { eventId: null, link: "ambiguous", publication: null, blocker: "camp_year_event_ambiguous" },
        },
      ],
    });
    render(<CloseYearButton year={2025} actions={{ closeYear }} />);

    // The dialog says the next year becomes active, and that fee tiers are not copied.
    expect(screen.getByText("2026 starts and becomes the active year right away.")).toBeTruthy();
    expect(screen.getByText(/Fee tiers and pricing windows are not copied/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Close 2025 and start 2026", hidden: true }));

    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    const url = new URL(replace.mock.calls[0][0], "https://camp.test");
    expect(url.pathname).toBe("/admin/bookkeeping");
    expect(url.searchParams.get("campYearEvent")).toBe(
      `2025.adopted.-.-.${EVENT_ID},2026.ambiguous.-.camp_year_event_ambiguous.-`,
    );
    expect(refresh).not.toHaveBeenCalled();
  });
});
