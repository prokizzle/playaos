import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const pathnameMock = vi.fn<() => string>();

vi.mock("next/navigation", () => ({
  usePathname: () => pathnameMock(),
}));

vi.mock("./bike-interest-modal", () => ({
  BikeInterestModal: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div data-testid="modal-open" /> : null),
}));

import { BikeInterestModalClient } from "./gate-client";

describe("BikeInterestModalClient", () => {
  it("renders the modal on a non-survey route", () => {
    pathnameMock.mockReturnValue("/member/dashboard");
    const { getByTestId } = render(
      <BikeInterestModalClient initial={null} actions={{ submitBikeInterest: vi.fn() }} />,
    );
    expect(getByTestId("modal-open")).toBeInTheDocument();
  });

  it("renders nothing on /member/bike-interest to avoid double-rendering the form", () => {
    pathnameMock.mockReturnValue("/member/bike-interest");
    const { queryByTestId } = render(
      <BikeInterestModalClient initial={null} actions={{ submitBikeInterest: vi.fn() }} />,
    );
    expect(queryByTestId("modal-open")).toBeNull();
  });
});
