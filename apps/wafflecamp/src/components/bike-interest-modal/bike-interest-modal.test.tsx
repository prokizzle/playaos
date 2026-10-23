import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

let pathname = "/member";
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ refresh: mockRefresh }),
}));

import { BikeInterestModal } from "./bike-interest-modal";

describe("BikeInterestModal", () => {
  beforeEach(() => {
    pathname = "/member";
    mockRefresh.mockClear();
  });

  it("renders the form when isOpen=true", () => {
    render(<BikeInterestModal isOpen initial={null} actions={{ submitBikeInterest: vi.fn() }} />);
    expect(screen.getByText(/will you want a camp bike when you arrive/i)).toBeInTheDocument();
  });

  it("renders nothing when isOpen=false", () => {
    const { container } = render(
      <BikeInterestModal isOpen={false} initial={null} actions={{ submitBikeInterest: vi.fn() }} />,
    );
    expect(container.querySelector("dialog")).not.toBeInTheDocument();
  });

  it("'Not now' closes locally without calling the action", () => {
    const submit = vi.fn();
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    render(<BikeInterestModal isOpen initial={null} actions={{ submitBikeInterest: submit }} />);
    fireEvent.click(screen.getByRole("button", { name: /not now/i }));
    expect(submit).not.toHaveBeenCalled();
    expect(screen.queryByText(/will you want a camp bike when you arrive/i)).not.toBeInTheDocument();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("shows again after local dismissal when the member route changes", async () => {
    const submit = vi.fn();
    const { rerender } = render(<BikeInterestModal isOpen initial={null} actions={{ submitBikeInterest: submit }} />);

    fireEvent.click(screen.getByRole("button", { name: /not now/i }));
    expect(screen.queryByText(/will you want a camp bike when you arrive/i)).not.toBeInTheDocument();

    pathname = "/member/profile";
    rerender(<BikeInterestModal isOpen initial={null} actions={{ submitBikeInterest: submit }} />);

    expect(await screen.findByText(/will you want a camp bike when you arrive/i)).toBeInTheDocument();
  });

  it("refreshes the layout after a successful save", async () => {
    const submit = vi.fn().mockResolvedValue({ success: true, data: { year: 2026 } });
    render(<BikeInterestModal isOpen initial={null} actions={{ submitBikeInterest: submit }} />);
    fireEvent.click(screen.getByLabelText(/yes, i.d like one/i));
    fireEvent.click(screen.getByLabelText(/ebike/i));
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => {
      expect(mockRefresh).toHaveBeenCalled();
      expect(screen.queryByText(/will you want a camp bike when you arrive/i)).not.toBeInTheDocument();
    });
  });
});
