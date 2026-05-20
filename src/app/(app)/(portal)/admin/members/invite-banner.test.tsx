import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { InviteBanner, type InviteBannerActions } from "./invite-banner";

const refresh = vi.fn();
const storageScope = "org-1:profile-1";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

function actions(): InviteBannerActions {
  return {
    getUninvitedMembers: vi.fn().mockResolvedValue([]),
    sendInviteBroadcast: vi.fn().mockResolvedValue({ sent: 0, failed: 0 }),
    sendInviteToMember: vi.fn().mockResolvedValue({ success: true }),
  };
}

describe("InviteBanner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();
  });

  it("persists dismissal at the current count and shows again when new imports raise the count", () => {
    const { rerender } = render(<InviteBanner count={3} actions={actions()} storageScope={storageScope} />);

    expect(screen.getByText("3 imported members")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss invite banner" }));

    expect(screen.queryByText("3 imported members")).not.toBeInTheDocument();

    rerender(<InviteBanner count={3} actions={actions()} storageScope={storageScope} />);
    expect(screen.queryByText("3 imported members")).not.toBeInTheDocument();

    rerender(<InviteBanner count={4} actions={actions()} storageScope={storageScope} />);
    expect(screen.getByText("4 imported members")).toBeInTheDocument();
  });

  it("scopes persisted dismissal by storage scope", () => {
    localStorage.setItem(`invite-banner-dismissed-count:${storageScope}`, "3");

    render(<InviteBanner count={3} actions={actions()} storageScope="org-2:profile-1" />);

    expect(screen.getByText("3 imported members")).toBeInTheDocument();
  });

  it("lowers persisted dismissal when the uninvited count drops", async () => {
    localStorage.setItem(`invite-banner-dismissed-count:${storageScope}`, "5");

    const { rerender } = render(<InviteBanner count={3} actions={actions()} storageScope={storageScope} />);

    expect(screen.queryByText("3 imported members")).not.toBeInTheDocument();
    await waitFor(() => expect(localStorage.getItem(`invite-banner-dismissed-count:${storageScope}`)).toBe("3"));

    rerender(<InviteBanner count={4} actions={actions()} storageScope={storageScope} />);

    expect(screen.getByText("4 imported members")).toBeInTheDocument();
  });

  it("dismisses a send result even when the count reaches zero", async () => {
    const inviteActions = actions();
    vi.mocked(inviteActions.sendInviteBroadcast).mockResolvedValue({ sent: 2, failed: 0 });
    const { rerender } = render(<InviteBanner count={2} actions={inviteActions} storageScope={storageScope} />);

    fireEvent.click(screen.getByRole("button", { name: "Send All Invites" }));
    fireEvent.click(screen.getByText("Send 2 Invites"));
    rerender(<InviteBanner count={0} actions={inviteActions} storageScope={storageScope} />);

    expect(await screen.findByText(/Sent 2 invites successfully/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss invite banner" }));

    expect(screen.queryByText(/Sent 2 invites successfully/)).not.toBeInTheDocument();
  });
});
