// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRefresh = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

import { MemberAddOnAttestationButton } from "./member-add-on-attestation-button";

describe("MemberAddOnAttestationButton", () => {
  beforeEach(() => {
    mockRefresh.mockClear();
  });

  it("renders the button with the provided label", () => {
    const action = vi.fn().mockResolvedValue({ success: true });
    render(
      <MemberAddOnAttestationButton
        memberId="member-1"
        addOnId="add-on-1"
        newStatus="purchased"
        label="Mark purchased"
        action={action}
      />,
    );

    expect(screen.getByRole("button", { name: /mark purchased/i })).toBeInTheDocument();
  });

  it("surfaces the error returned by the action when success=false", async () => {
    const action = vi.fn().mockResolvedValue({ success: false, error: "boom" });
    render(
      <MemberAddOnAttestationButton
        memberId="member-1"
        addOnId="add-on-1"
        newStatus="purchased"
        label="Mark purchased"
        action={action}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /mark purchased/i }));

    await waitFor(() => expect(screen.getByText("boom")).toBeInTheDocument());
    expect(action).toHaveBeenCalledWith("member-1", "add-on-1", "purchased");
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("shows no error and refreshes the router on success", async () => {
    const action = vi.fn().mockResolvedValue({ success: true });
    render(
      <MemberAddOnAttestationButton
        memberId="member-1"
        addOnId="add-on-1"
        newStatus="refunded"
        label="Mark refunded"
        action={action}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /mark refunded/i }));

    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(action).toHaveBeenCalledWith("member-1", "add-on-1", "refunded");
  });
});
