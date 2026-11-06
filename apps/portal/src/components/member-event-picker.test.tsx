// @vitest-environment jsdom

import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({ pathname: "/member/dashboard", search: "", refresh: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useSearchParams: () => new URLSearchParams(navigation.search),
  useRouter: () => ({ refresh: navigation.refresh }),
}));

import { MemberEventPicker } from "./member-event-picker";

describe("MemberEventPicker", () => {
  beforeEach(() => {
    navigation.pathname = "/member/dashboard";
    navigation.search = "";
    navigation.refresh.mockReset();
  });

  it("offers only the provided participation-backed events and submits an explicit event ID", () => {
    const { container, rerender } = render(
      <MemberEventPicker
        events={[
          { id: "burning-man", name: "Burning Man", startDate: "2027-08-22", endDate: "2027-09-07" },
          { id: "love-burn", name: "Love Burn", startDate: "2027-02-12", endDate: "2027-02-15" },
        ]}
        selectedEventId="love-burn"
      />,
    );

    expect((screen.getByLabelText("Event context") as HTMLSelectElement).value).toBe("love-burn");
    expect(screen.getByRole("option", { name: "Burning Man · 2027" }).textContent).toBe("Burning Man · 2027");
    expect(screen.getByRole("option", { name: "Love Burn · 2027" }).textContent).toBe("Love Burn · 2027");
    expect(container.querySelector("form")?.getAttribute("action")).toBe("/member/dashboard");

    rerender(
      <MemberEventPicker
        events={[
          { id: "burning-man", name: "Burning Man", startDate: "2027-08-22", endDate: "2027-09-07" },
          { id: "love-burn", name: "Love Burn", startDate: "2027-02-12", endDate: "2027-02-15" },
        ]}
        selectedEventId="burning-man"
      />,
    );
    expect((screen.getByLabelText("Event context") as HTMLSelectElement).value).toBe("burning-man");
  });

  it("submits only to same-origin paths, falling back from protocol-relative actions", () => {
    const events = [{ id: "burning-man", name: "Burning Man", startDate: "2027-08-22", endDate: "2027-09-07" }];
    const { container, rerender } = render(<MemberEventPicker action="/member/pay-dues" events={events} />);
    expect(container.querySelector("form")?.getAttribute("action")).toBe("/member/pay-dues");

    rerender(<MemberEventPicker action="//evil.example/collect" events={events} />);
    expect(container.querySelector("form")?.getAttribute("action")).toBe("/member/dashboard");

    rerender(<MemberEventPicker action="/\\evil.example/collect" events={events} />);
    expect(container.querySelector("form")?.getAttribute("action")).toBe("/member/dashboard");
  });

  it("renders nothing when the profile has no published event participations", () => {
    const { container } = render(<MemberEventPicker events={[]} />);

    expect(container.childElementCount).toBe(0);
  });

  it("refreshes on route and event changes but ignores unrelated query changes", () => {
    const { rerender } = render(<MemberEventPicker events={[]} />);

    act(() => {
      navigation.pathname = "/member/shifts";
    });
    rerender(<MemberEventPicker events={[]} />);
    expect(navigation.refresh).toHaveBeenCalledTimes(1);

    act(() => {
      navigation.search = "view=upcoming";
    });
    rerender(<MemberEventPicker events={[]} />);
    expect(navigation.refresh).toHaveBeenCalledTimes(1);

    act(() => {
      navigation.search = "view=upcoming&eventId=revoked-event";
    });
    rerender(<MemberEventPicker events={[]} />);
    expect(navigation.refresh).toHaveBeenCalledTimes(2);
  });
});
