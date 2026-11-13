import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { EventContextRouteRefresh } from "./event-context-route-refresh";

const { refresh, navigation } = vi.hoisted(() => ({
  refresh: vi.fn(),
  navigation: { pathname: "/member/dashboard", search: "" },
}));

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useSearchParams: () => new URLSearchParams(navigation.search),
  useRouter: () => ({ refresh }),
}));

function navigate(view: ReturnType<typeof render>, pathname: string, search: string) {
  navigation.pathname = pathname;
  navigation.search = search;
  view.rerender(<EventContextRouteRefresh />);
}

describe("EventContextRouteRefresh (playa-0i3qp.11.124)", () => {
  beforeEach(() => {
    refresh.mockReset();
    navigation.pathname = "/member/dashboard";
    navigation.search = "";
  });

  it.each([
    ["an absent year to an explicit empty year", "", "year="],
    ["an absent eventId to an explicit empty eventId", "", "eventId="],
    ["one year to a repeated year", "year=2026", "year=2026&year=2026"],
    ["one year to another", "year=2026", "year=2027"],
  ])("refreshes the layout on /member/* for %s (Copilot r4558693624)", (_label, from, to) => {
    navigation.search = from;
    const view = render(<EventContextRouteRefresh />);

    navigate(view, "/member/dashboard", to);

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("does not refresh when nothing tracked changed", () => {
    navigation.search = "year=2026";
    const view = render(<EventContextRouteRefresh />);

    navigate(view, "/member/dashboard", "year=2026&utm_source=email");

    expect(refresh).not.toHaveBeenCalled();
  });

  it("does not track year on /admin, where it is a page filter", () => {
    navigation.pathname = "/admin/dues";
    const view = render(<EventContextRouteRefresh />);

    navigate(view, "/admin/dues", "year=2026");

    expect(refresh).not.toHaveBeenCalled();
  });
});
