// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Fake timers prevent ToastProvider's auto-dismiss setTimeouts from leaking
// across tests. shouldAdvanceTime keeps real wall-clock progression so
// findByText/waitFor polling still works.
vi.useFakeTimers({ shouldAdvanceTime: true });

import { ToastProvider } from "../../../../components/ui/toast";

vi.mock("../actions", () => ({
  sendInterviewInvite: vi.fn().mockResolvedValue({ success: true }),
  approveApplication: vi.fn().mockResolvedValue({ success: true }),
  rejectApplication: vi.fn().mockResolvedValue({ success: true }),
  waitlistApplication: vi.fn().mockResolvedValue({ success: true }),
  assignInterviewer: vi.fn().mockResolvedValue({ success: true }),
  markInterviewComplete: vi.fn().mockResolvedValue({ success: true }),
  addInterviewNote: vi.fn().mockResolvedValue({ success: true }),
  addRedFlag: vi.fn().mockResolvedValue({ success: true }),
}));

import { ApplicationActions } from "./application-actions";

const pendingApp = {
  id: "app-1",
  status: "pending",
  assigned_interviewer_id: null,
  interview_red_flags: [],
};

const admins = [{ id: "admin-1", name: "Admin One" }];

function renderActions(appOverrides: Partial<typeof pendingApp> = {}, hasActiveInterviewers = true) {
  return render(
    <ToastProvider>
      <ApplicationActions
        application={{ ...pendingApp, ...appOverrides }}
        admins={admins}
        hasActiveInterviewers={hasActiveInterviewers}
      />
    </ToastProvider>,
  );
}

describe("ApplicationActions — Send Invite guard", () => {
  afterEach(() => {
    vi.clearAllTimers();
    cleanup();
  });

  it("enables Send Invite button when active interviewers exist", () => {
    renderActions({}, true);
    expect(screen.getByRole("button", { name: /send interview invite/i })).not.toBeDisabled();
  });

  it("disables Send Invite button when no active interviewers and no assigned interviewer", () => {
    renderActions({ assigned_interviewer_id: null }, false);
    expect(screen.getByRole("button", { name: /send interview invite/i })).toBeDisabled();
  });

  it("shows a warning when no active interviewers exist", () => {
    renderActions({ assigned_interviewer_id: null }, false);
    expect(screen.getByText(/no active interviewers/i)).toBeInTheDocument();
  });

  it("enables Send Invite when an interviewer is already assigned even if hasActiveInterviewers is false", () => {
    renderActions({ assigned_interviewer_id: "interviewer-1" }, false);
    expect(screen.getByRole("button", { name: /send interview invite/i })).not.toBeDisabled();
  });
});

describe("ApplicationActions — toast feedback", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => {
    vi.clearAllTimers();
    cleanup();
  });

  it("shows success toast after sending invite", async () => {
    const { sendInterviewInvite } = await import("../actions");
    vi.mocked(sendInterviewInvite).mockResolvedValue({ success: true });

    renderActions({}, true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /send interview invite/i }));
    });

    expect(await screen.findByText(/invite sent/i)).toBeInTheDocument();
  });

  it("shows error toast when invite fails", async () => {
    const { sendInterviewInvite } = await import("../actions");
    vi.mocked(sendInterviewInvite).mockResolvedValue({ error: "No active interviewers available" });

    renderActions({}, true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /send interview invite/i }));
    });

    expect(await screen.findByText(/no active interviewers available/i)).toBeInTheDocument();
  });

  it("shows success toast after approving", async () => {
    const { approveApplication } = await import("../actions");
    vi.mocked(approveApplication).mockResolvedValue({ success: true });

    renderActions({ status: "interviewed" }, true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /approve application/i }));
    });

    expect(await screen.findByText(/application approved/i)).toBeInTheDocument();
  });

  it("shows error toast when approval fails", async () => {
    const { approveApplication } = await import("../actions");
    vi.mocked(approveApplication).mockResolvedValue({ error: "Plan limit reached" });

    renderActions({ status: "interviewed" }, true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /approve application/i }));
    });

    expect(await screen.findByText(/plan limit reached/i)).toBeInTheDocument();
  });
});
