// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRefresh = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

import { MakeOwnerButton } from "./make-owner-button";

const FEE_MESSAGE = "RV add-on fee was not moved to the new owner for this event yet — adjust it manually.";

describe("MakeOwnerButton", () => {
  beforeEach(() => {
    mockRefresh.mockClear();
  });

  it("refreshes after a clean transfer", async () => {
    const action = vi.fn().mockResolvedValue({ success: true, data: {} });
    render(<MakeOwnerButton shelterId="shelter-1" memberId="member-1" action={action} />);

    fireEvent.click(screen.getByRole("button", { name: /make owner/i }));

    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(action).toHaveBeenCalledWith("shelter-1", "member-1");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("holds the fee warning on screen until it is dismissed", async () => {
    const action = vi.fn().mockResolvedValue({ success: true, data: { feeSyncMessage: FEE_MESSAGE } });
    render(<MakeOwnerButton shelterId="shelter-1" memberId="member-1" action={action} />);

    fireEvent.click(screen.getByRole("button", { name: /make owner/i }));

    await waitFor(() => expect(screen.getByText(FEE_MESSAGE)).toBeInTheDocument());
    // No refresh yet: it would re-render the member as owner and unmount the warning unread.
    expect(mockRefresh).not.toHaveBeenCalled();
    // The warning can render while the transition is still pending ("Saving…"); wait for the
    // settled label before checking it stays disabled.
    expect(await screen.findByRole("button", { name: /make owner/i })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /dismiss/i }));

    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("keeps the fee warning when the action's revalidation re-renders the member as owner", async () => {
    const action = vi.fn().mockResolvedValue({ success: true, data: { feeSyncMessage: FEE_MESSAGE } });
    const { rerender } = render(
      <MakeOwnerButton shelterId="shelter-1" memberId="member-1" isOwner={false} action={action} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /make owner/i }));
    await waitFor(() => expect(screen.getByText(FEE_MESSAGE)).toBeInTheDocument());

    // The server re-render after invalidate.adminMemberDetail: the member now owns the shelter.
    rerender(<MakeOwnerButton shelterId="shelter-1" memberId="member-1" isOwner action={action} />);

    expect(screen.getByText(FEE_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /make owner/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /dismiss/i }));

    expect(screen.queryByText(FEE_MESSAGE)).not.toBeInTheDocument();
  });

  it("renders nothing for the owner when no warning is pending", () => {
    const { container } = render(
      <MakeOwnerButton shelterId="shelter-1" memberId="member-1" isOwner action={vi.fn()} />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it("shows the action's error and does not refresh", async () => {
    const action = vi.fn().mockResolvedValue({ success: false, error: "Shelter not found" });
    render(<MakeOwnerButton shelterId="shelter-1" memberId="member-1" action={action} />);

    fireEvent.click(screen.getByRole("button", { name: /make owner/i }));

    await waitFor(() => expect(screen.getByText("Shelter not found")).toBeInTheDocument());
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});
