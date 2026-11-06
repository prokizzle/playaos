// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/member/pay-dues",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: vi.fn() }),
}));

import { EventRequiredNotice } from "./event-required-notice";

const candidates = [
  { id: "burning-man", name: "Burning Man", slug: "burning-man", startDate: "2027-08-22", endDate: "2027-09-07" },
  { id: "love-burn", name: "Love Burn", slug: "love-burn", startDate: "2027-02-12", endDate: "2027-02-15" },
];

describe("EventRequiredNotice", () => {
  it("renders the event picker with every candidate, submitting back to the page", () => {
    const { container } = render(<EventRequiredNotice action="/member/pay-dues" candidates={candidates} year={2027} />);

    expect(screen.getByText("2027 has more than one event. Choose the event this page is for.")).toBeTruthy();
    expect(screen.getByRole("option", { name: "Burning Man · 2027" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Love Burn · 2027" })).toBeTruthy();
    // Nothing is preselected: the member must choose.
    expect((screen.getByLabelText("Event context") as HTMLSelectElement).value).toBe("");
    expect(container.querySelector("form")?.getAttribute("action")).toBe("/member/pay-dues");
  });

  it("explains, without a picker, when no candidate is available to the actor", () => {
    const { container } = render(<EventRequiredNotice action="/member/pay-dues" candidates={[]} year={2027} />);

    expect(screen.getByText(/2027 has no event available to you here/)).toBeTruthy();
    expect(container.querySelector("form")).toBeNull();
  });
});
