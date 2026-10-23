import type React from "react";

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode; [key: string]: unknown }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { ApplicationTable } from "./application-table";

function makeActions(overrides?: Partial<ConstructorParameters<typeof Object>[0]>) {
  return {
    sendInterviewInvite: vi.fn().mockResolvedValue({ success: true, data: undefined }),
    approveApplication: vi.fn().mockResolvedValue({ success: true, data: undefined }),
    rejectApplication: vi.fn().mockResolvedValue({ success: true, data: undefined }),
    addInterviewNote: vi.fn().mockResolvedValue({ success: true, data: undefined }),
    ...overrides,
  };
}

const pendingApp = {
  id: "app-1",
  status: "pending",
  why_join: "love waffles",
  burning_man_before: false,
  assigned_interviewer_id: "interviewer-1",
  interviewer_notes: [],
  created_at: "2024-01-01T00:00:00Z",
  profile: {
    id: "profile-1",
    name: "Alice Smith",
    email: "alice@example.com",
    phone: null,
    arrival_date: null,
    departure_date: null,
  },
  referred_by: { id: "ref-1", name: "Bob Jones" },
};

const interviewedApp = {
  id: "app-2",
  status: "invite_sent",
  why_join: "community",
  burning_man_before: true,
  assigned_interviewer_id: null,
  interviewer_notes: [],
  created_at: "2024-02-01T00:00:00Z",
  profile: {
    id: "profile-2",
    name: "Carol White",
    email: "carol@example.com",
    phone: null,
    arrival_date: null,
    departure_date: null,
  },
  referred_by: null,
};

describe("ApplicationTable", () => {
  it("renders application names and emails", () => {
    render(<ApplicationTable applications={[pendingApp]} actions={makeActions()} />);
    expect(screen.getByText("Alice Smith")).toBeTruthy();
    expect(screen.getByText("alice@example.com")).toBeTruthy();
  });

  it("shows 'First-time Burner' badge when burning_man_before is false", () => {
    render(<ApplicationTable applications={[pendingApp]} actions={makeActions()} />);
    expect(screen.getByText("First-time Burner")).toBeTruthy();
  });

  it("does not show 'First-time Burner' when burning_man_before is true", () => {
    render(<ApplicationTable applications={[interviewedApp]} actions={makeActions()} />);
    expect(screen.queryByText("First-time Burner")).toBeNull();
  });

  it("shows referral name when referred_by is set", () => {
    render(<ApplicationTable applications={[pendingApp]} actions={makeActions()} />);
    expect(screen.getByText("Bob Jones")).toBeTruthy();
  });

  it("shows 'No referral' when referred_by is null", () => {
    render(<ApplicationTable applications={[interviewedApp]} actions={makeActions()} />);
    expect(screen.getByText("No referral")).toBeTruthy();
  });

  it("shows Approve and Reject buttons for invite_sent status", () => {
    render(<ApplicationTable applications={[interviewedApp]} actions={makeActions()} />);
    expect(screen.getByRole("button", { name: /approve/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /reject/i })).toBeTruthy();
  });

  it("calls approveApplication on Approve click", async () => {
    const actions = makeActions();
    render(<ApplicationTable applications={[interviewedApp]} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /approve/i }));
    await waitFor(() => {
      expect(actions.approveApplication).toHaveBeenCalledWith("app-2");
    });
  });

  it("shows error feedback when approveApplication fails", async () => {
    const actions = makeActions({
      approveApplication: vi.fn().mockResolvedValue({ success: false, error: "Approve failed", code: "UNKNOWN" }),
    });
    render(<ApplicationTable applications={[interviewedApp]} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /approve/i }));
    await waitFor(() => {
      expect(screen.getByText("Approve failed")).toBeTruthy();
    });
  });

  it("calls sendInterviewInvite when Send Interview Invite is clicked", async () => {
    const actions = makeActions();
    render(<ApplicationTable applications={[pendingApp]} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /send interview invite/i }));
    await waitFor(() => {
      expect(actions.sendInterviewInvite).toHaveBeenCalledWith("app-1");
    });
  });

  it("shows success feedback after sending invite", async () => {
    const actions = makeActions();
    render(<ApplicationTable applications={[pendingApp]} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /send interview invite/i }));
    await waitFor(() => {
      expect(screen.getByText("Invite sent!")).toBeTruthy();
    });
  });

  it("shows error feedback when sendInterviewInvite fails", async () => {
    const actions = makeActions({
      sendInterviewInvite: vi.fn().mockResolvedValue({ success: false, error: "Invite failed", code: "UNKNOWN" }),
    });
    render(<ApplicationTable applications={[pendingApp]} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /send interview invite/i }));
    await waitFor(() => {
      expect(screen.getByText("Invite failed")).toBeTruthy();
    });
  });

  it("renders empty table when no applications provided", () => {
    render(<ApplicationTable applications={[]} actions={makeActions()} />);
    expect(screen.getByRole("table")).toBeTruthy();
  });

  it("calls rejectApplication with reason when Reject Application button is clicked", async () => {
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();

    const actions = makeActions();
    render(<ApplicationTable applications={[interviewedApp]} actions={actions} />);

    // Set selectedApp by clicking Reject
    fireEvent.click(screen.getByRole("button", { name: /^reject$/i }));
    // Fill in rejection reason textarea
    const textarea = screen.getByPlaceholderText(/reason for rejection/i);
    fireEvent.change(textarea, { target: { value: "Not a good fit" } });
    // The "Reject Application" button is disabled until rejectReason is set;
    // after fireEvent.change it should be enabled — query with hidden:true to bypass disabled filter
    const rejectAppButton = screen
      .getAllByRole("button", { name: /reject application/i, hidden: true })
      .find((el) => el.tagName === "BUTTON");
    if (!rejectAppButton) throw new Error("Reject Application button not found");
    fireEvent.click(rejectAppButton);

    await waitFor(() => {
      expect(actions.rejectApplication).toHaveBeenCalledWith("app-2", "Not a good fit");
    });
  });

  it("shows error when rejectApplication fails", async () => {
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();

    const actions = makeActions({
      rejectApplication: vi.fn().mockResolvedValue({ success: false, error: "Reject failed", code: "UNKNOWN" }),
    });
    render(<ApplicationTable applications={[interviewedApp]} actions={actions} />);

    fireEvent.click(screen.getByRole("button", { name: /^reject$/i }));
    fireEvent.change(screen.getByPlaceholderText(/reason for rejection/i), { target: { value: "Not a fit" } });
    const rejectBtn = screen
      .getAllByRole("button", { name: /reject application/i, hidden: true })
      .find((el) => el.tagName === "BUTTON");
    if (!rejectBtn) throw new Error("Reject Application button not found");
    fireEvent.click(rejectBtn);

    await waitFor(() => {
      expect(screen.getByText("Reject failed")).toBeTruthy();
    });
  });

  it("calls addInterviewNote when Add Note dialog button is clicked with text", async () => {
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();

    const actions = makeActions();
    render(<ApplicationTable applications={[interviewedApp]} actions={actions} />);

    // Click the "Add Note" button in the actions menu to setSelectedApp
    fireEvent.click(screen.getAllByText("Add Note")[0]);
    // Fill in note textarea
    const noteTextarea = screen.getByPlaceholderText(/add your notes/i);
    fireEvent.change(noteTextarea, { target: { value: "Great candidate" } });
    // Click the "Add Note" button in the dialog
    fireEvent.click(screen.getAllByText("Add Note")[1] ?? screen.getAllByText("Add Note")[0]);

    await waitFor(() => {
      expect(actions.addInterviewNote).toHaveBeenCalledWith("app-2", "Great candidate");
    });
  });

  it("shows error feedback when addInterviewNote fails", async () => {
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();

    const actions = makeActions({
      addInterviewNote: vi.fn().mockResolvedValue({ success: false, error: "Note failed", code: "UNKNOWN" }),
    });
    render(<ApplicationTable applications={[interviewedApp]} actions={actions} />);

    fireEvent.click(screen.getAllByText("Add Note")[0]);
    fireEvent.change(screen.getByPlaceholderText(/add your notes/i), { target: { value: "Test note" } });
    const addNoteButtons = screen.getAllByText("Add Note");
    fireEvent.click(addNoteButtons[addNoteButtons.length - 1]);

    await waitFor(() => {
      expect(screen.getByText("Note failed")).toBeTruthy();
    });
  });

  // ---------------------------------------------------------------------------
  // Branch coverage: pending app with no assigned interviewer (B0 arm0, B18/B19/B20 arm0)
  // ---------------------------------------------------------------------------

  it("renders 'Assign interviewer first' and early-returns when interviewer is not assigned (B0 arm0, B18-B20 arm0)", async () => {
    const pendingNoInterviewer = { ...pendingApp, assigned_interviewer_id: null };
    const actions = makeActions();
    render(<ApplicationTable applications={[pendingNoInterviewer]} actions={actions} />);

    // Should show the disabled text variant
    expect(screen.getByText("Assign interviewer first")).toBeTruthy();

    // Click the disabled button — handleSendInvite early-returns (B0 arm0), action not called
    fireEvent.click(screen.getByText("Assign interviewer first"));
    await waitFor(() => {
      expect(actions.sendInterviewInvite).not.toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  // Branch coverage: unknown status (B16 arm1 — statusColors ?? "")
  // ---------------------------------------------------------------------------

  it("renders status badge with empty class for unknown status (B16 arm1: statusColors ?? '')", () => {
    const unknownStatusApp = { ...interviewedApp, status: "unknown_status" };
    render(<ApplicationTable applications={[unknownStatusApp]} actions={makeActions()} />);
    expect(screen.getByText("unknown status")).toBeTruthy();
  });

  // ---------------------------------------------------------------------------
  // Branch coverage: null error messages use fallback strings (B2/B5/B9/B13 arm1)
  // ---------------------------------------------------------------------------

  it("shows 'Something went wrong' fallback when sendInterviewInvite error is null (B2 arm1)", async () => {
    const actions = makeActions({
      sendInterviewInvite: vi.fn().mockResolvedValue({ success: false, error: null, code: "UNKNOWN" }),
    });
    render(<ApplicationTable applications={[pendingApp]} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /send interview invite/i }));
    await waitFor(() => {
      expect(screen.getByText("Something went wrong")).toBeTruthy();
    });
  });

  it("shows 'Failed to approve application' fallback when approveApplication error is null (B5 arm1)", async () => {
    const actions = makeActions({
      approveApplication: vi.fn().mockResolvedValue({ success: false, error: null, code: "UNKNOWN" }),
    });
    render(<ApplicationTable applications={[interviewedApp]} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /approve/i }));
    await waitFor(() => {
      expect(screen.getByText("Failed to approve application")).toBeTruthy();
    });
  });

  it("shows 'Failed to reject application' fallback when rejectApplication error is null (B9 arm1)", async () => {
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();
    const actions = makeActions({
      rejectApplication: vi.fn().mockResolvedValue({ success: false, error: null, code: "UNKNOWN" }),
    });
    render(<ApplicationTable applications={[interviewedApp]} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /^reject$/i }));
    fireEvent.change(screen.getByPlaceholderText(/reason for rejection/i), { target: { value: "Not a fit" } });
    const rejectBtn = screen
      .getAllByRole("button", { name: /reject application/i, hidden: true })
      .find((el) => el.tagName === "BUTTON");
    if (!rejectBtn) throw new Error("Reject Application button not found");
    fireEvent.click(rejectBtn);
    await waitFor(() => {
      expect(screen.getByText("Failed to reject application")).toBeTruthy();
    });
  });

  it("shows 'Failed to save note' fallback when addInterviewNote error is null (B13 arm1)", async () => {
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();
    const actions = makeActions({
      addInterviewNote: vi.fn().mockResolvedValue({ success: false, error: null, code: "UNKNOWN" }),
    });
    render(<ApplicationTable applications={[interviewedApp]} actions={actions} />);
    fireEvent.click(screen.getAllByText("Add Note")[0]);
    fireEvent.change(screen.getByPlaceholderText(/add your notes/i), { target: { value: "Test" } });
    const addNoteButtons = screen.getAllByText("Add Note");
    fireEvent.click(addNoteButtons[addNoteButtons.length - 1]);
    await waitFor(() => {
      expect(screen.getByText("Failed to save note")).toBeTruthy();
    });
  });

  // ---------------------------------------------------------------------------
  // Branch coverage: guard returns when selectedApp is null (B6 arm0, B10 arm0)
  // ---------------------------------------------------------------------------

  it("early-returns from handleReject when selectedApp is null (B6 arm0: !selectedApp)", async () => {
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();
    const actions = makeActions();
    render(<ApplicationTable applications={[interviewedApp]} actions={actions} />);
    // Click reject dialog button directly WITHOUT setting selectedApp first
    const rejectAppBtns = screen
      .getAllByRole("button", { name: /reject application/i, hidden: true })
      .filter((el) => el.tagName === "BUTTON");
    // Fill the reason textarea so only the !selectedApp guard fires
    fireEvent.change(screen.getByPlaceholderText(/reason for rejection/i), { target: { value: "test" } });
    fireEvent.click(rejectAppBtns[0]);
    // rejectApplication should NOT be called since selectedApp is null
    await waitFor(() => {
      expect(actions.rejectApplication).not.toHaveBeenCalled();
    });
  });

  it("preserves feedback when app-1 timer fires but feedback belongs to app-2 (B3 arm1 L65: f.id !== app.id → f)", async () => {
    vi.useFakeTimers();
    try {
      const actions = makeActions({
        approveApplication: vi.fn().mockResolvedValue({ success: false, error: "Approve error", code: "UNKNOWN" }),
      });
      // Render both: pendingApp shows "Send Interview Invite", interviewedApp shows "Approve"
      render(<ApplicationTable applications={[pendingApp, interviewedApp]} actions={actions} />);

      // Send invite for app-1 → sets feedback {id:"app-1"} and schedules a 3-second timer
      fireEvent.click(screen.getByRole("button", { name: /send interview invite/i }));
      await act(async () => {
        await Promise.resolve();
      });

      // Fail-approve app-2 → replaces feedback with {id:"app-2", error:"Approve error"}
      fireEvent.click(screen.getByRole("button", { name: /approve/i }));
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.getByText("Approve error")).toBeTruthy();

      // Advance 3s → app-1's timer fires: f.id="app-2" !== "app-1" → returns f unchanged (arm1)
      await act(async () => {
        vi.advanceTimersByTime(3000);
      });
      // Feedback still shows the approve error — it was NOT cleared
      expect(screen.getByText("Approve error")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("auto-clears success feedback after 3 seconds (B3 arm0 L65: f.id === app.id → null)", async () => {
    vi.useFakeTimers();
    try {
      const actions = makeActions();
      render(<ApplicationTable applications={[pendingApp]} actions={actions} />);
      fireEvent.click(screen.getByRole("button", { name: /send interview invite/i }));
      // Flush the resolved promise from sendInterviewInvite
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.getByText("Invite sent!")).toBeTruthy();
      // Advance 3 seconds to fire the auto-clear timeout (B3 arm0: matching id → null)
      await act(async () => {
        vi.advanceTimersByTime(3000);
      });
      expect(screen.queryByText("Invite sent!")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("early-returns from handleAddNote when selectedApp is null (B10 arm0: !selectedApp)", async () => {
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();
    const actions = makeActions();
    render(<ApplicationTable applications={[interviewedApp]} actions={actions} />);
    // Fill note textarea, then click "Add Note" dialog button without opening via menu (selectedApp stays null)
    fireEvent.change(screen.getByPlaceholderText(/add your notes/i), { target: { value: "test" } });
    const addNoteDialogBtns = screen.getAllByText("Add Note").filter((el) => el.tagName === "BUTTON");
    fireEvent.click(addNoteDialogBtns[addNoteDialogBtns.length - 1]);
    await waitFor(() => {
      expect(actions.addInterviewNote).not.toHaveBeenCalled();
    });
  });
});
