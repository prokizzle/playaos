// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { ToastProvider } from "@playa-os/portal-ui/ui/toast";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  sendInterviewInvite: vi.fn(),
  approveApplication: vi.fn(),
  rejectApplication: vi.fn(),
  waitlistApplication: vi.fn(),
  assignInterviewer: vi.fn(),
  markInterviewComplete: vi.fn(),
  addInterviewNote: vi.fn(),
  addRedFlag: vi.fn(),
  scheduleInterviewManually: vi.fn(),
  addApplicantToEventWaitlist: vi.fn(),
}));
vi.mock("../actions", () => actions);

import { ApplicationActions } from "./application-actions";

const READ_ONLY = { error: "This event is archived and read-only.", code: "EVENT_READ_ONLY" };
const interviewers = [{ id: "int-1", userId: "admin-1", name: "Admin One", isActive: true }];

type RedFlag = { flag: string; logged_by: string; logged_at: string };

function renderActions(status: string, readOnly = false, redFlags: RedFlag[] = []) {
  return render(
    <ToastProvider>
      <ApplicationActions
        application={{
          id: "app-1",
          status,
          event_id: "event-1",
          assigned_interviewer_id: "admin-1",
          interview_red_flags: redFlags,
        }}
        admins={[{ id: "admin-1", name: "Admin One" }]}
        hasActiveInterviewers
        interviewers={interviewers}
        readOnly={readOnly}
      />
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  for (const fn of Object.values(actions)) fn.mockReset();
});

afterEach(() => {
  cleanup();
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("ApplicationActions on an archived event (playa-0i3qp.11.2.63)", () => {
  it.each(["pending", "invite_sent", "interview_scheduled", "interviewed", "waitlisted"])(
    "offers no action for a %s application",
    (status) => {
      renderActions(status, true);
      expect(screen.getByText(/This event is archived, so this application is read-only/)).toBeInTheDocument();
      expect(screen.queryAllByRole("button")).toHaveLength(0);
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    },
  );

  it("still offers the actions on a writable event", () => {
    renderActions("interviewed");
    expect(screen.getByRole("button", { name: /Approve Application/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add Note/ })).toBeInTheDocument();
  });
});

describe("ApplicationActions keeps input when a write is refused (playa-0i3qp.11.2.63)", () => {
  it("keeps the note and shows the refusal", async () => {
    actions.addInterviewNote.mockResolvedValue(READ_ONLY);
    renderActions("interviewed");
    fireEvent.change(screen.getByPlaceholderText("Add a note about this applicant..."), {
      target: { value: "Great vibe" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Add Note/ }));
    });
    expect(await screen.findByText(READ_ONLY.error)).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Add a note about this applicant...")).toHaveValue("Great vibe");
  });

  it("clears the note once it saves", async () => {
    actions.addInterviewNote.mockResolvedValue({ success: true });
    renderActions("interviewed");
    fireEvent.change(screen.getByPlaceholderText("Add a note about this applicant..."), {
      target: { value: "Great vibe" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Add Note/ }));
    });
    expect(screen.getByPlaceholderText("Add a note about this applicant...")).toHaveValue("");
  });

  it("keeps the reject form open with its reason and shows the refusal", async () => {
    actions.rejectApplication.mockResolvedValue(READ_ONLY);
    renderActions("interviewed");
    fireEvent.click(screen.getByRole("button", { name: /Reject Application/ }));
    fireEvent.change(screen.getByPlaceholderText("Reason for rejection..."), { target: { value: "Not a fit" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Confirm Reject/ }));
    });
    expect(await screen.findByText(READ_ONLY.error)).toBeInTheDocument();
    expect(actions.rejectApplication).toHaveBeenCalledWith("app-1", "Not a fit");
    expect(screen.getByPlaceholderText("Reason for rejection...")).toHaveValue("Not a fit");
  });

  it("keeps the reject form open when the action throws", async () => {
    actions.rejectApplication.mockRejectedValue(new Error("network"));
    renderActions("interviewed");
    fireEvent.click(screen.getByRole("button", { name: /Reject Application/ }));
    fireEvent.change(screen.getByPlaceholderText("Reason for rejection..."), { target: { value: "Not a fit" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Confirm Reject/ }));
    });
    expect(await screen.findByText("Failed to reject application")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Reason for rejection...")).toHaveValue("Not a fit");
  });

  it("keeps the red flag and shows the refusal", async () => {
    actions.addRedFlag.mockResolvedValue(READ_ONLY);
    renderActions("interviewed");
    fireEvent.click(screen.getByRole("button", { name: /Log Red Flag/ }));
    fireEvent.change(screen.getByPlaceholderText("Describe the concern..."), { target: { value: "Late" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Log Flag/ }));
    });
    expect(await screen.findByText(READ_ONLY.error)).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Describe the concern...")).toHaveValue("Late");
  });

  it("closes the red flag form once it saves", async () => {
    actions.addRedFlag.mockResolvedValue({ success: true });
    renderActions("interviewed");
    fireEvent.click(screen.getByRole("button", { name: /Log Red Flag/ }));
    fireEvent.change(screen.getByPlaceholderText("Describe the concern..."), { target: { value: "Late" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Log Flag/ }));
    });
    expect(screen.queryByPlaceholderText("Describe the concern...")).not.toBeInTheDocument();
  });
});

const savedFlag = { flag: "Skipped the build shift", logged_by: "admin-1", logged_at: "2031-05-01T00:00:00Z" };

describe("saved red flags on an archived application (#2456 review)", () => {
  it("shows the saved flag text without the add-flag form", () => {
    renderActions("interviewed", true, [savedFlag]);
    expect(screen.getByText("Skipped the build shift")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Log Red Flag/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("shows no red flag section when there are none", () => {
    renderActions("interviewed", true);
    expect(screen.queryByText("Red Flags")).not.toBeInTheDocument();
  });
});

function deferred() {
  return Promise.withResolvers<{ success: true }>();
}

describe("fields lock while a save is pending (#2456 review)", () => {
  it("locks the note until it saves, so no newer edit is cleared", async () => {
    const pending = deferred();
    actions.addInterviewNote.mockReturnValue(pending.promise);
    renderActions("interviewed");
    const note = screen.getByPlaceholderText("Add a note about this applicant...");
    fireEvent.change(note, { target: { value: "Great vibe" } });
    fireEvent.click(screen.getByRole("button", { name: /Add Note/ }));
    expect(note).toBeDisabled();
    await act(async () => pending.resolve({ success: true }));
    expect(note).not.toBeDisabled();
    expect(note).toHaveValue("");
  });

  it("locks the rejection reason while the rejection is pending", async () => {
    const pending = deferred();
    actions.rejectApplication.mockReturnValue(pending.promise);
    renderActions("interviewed");
    fireEvent.click(screen.getByRole("button", { name: /Reject Application/ }));
    const reason = screen.getByPlaceholderText("Reason for rejection...");
    fireEvent.change(reason, { target: { value: "Not a fit" } });
    fireEvent.click(screen.getByRole("button", { name: /Confirm Reject/ }));
    expect(reason).toBeDisabled();
    await act(async () => pending.resolve({ success: true }));
  });

  it("locks the red flag while it is being logged", async () => {
    const pending = deferred();
    actions.addRedFlag.mockReturnValue(pending.promise);
    renderActions("interviewed");
    fireEvent.click(screen.getByRole("button", { name: /Log Red Flag/ }));
    const flag = screen.getByPlaceholderText("Describe the concern...");
    fireEvent.change(flag, { target: { value: "Late" } });
    fireEvent.click(screen.getByRole("button", { name: /Log Flag/ }));
    expect(flag).toBeDisabled();
    await act(async () => pending.resolve({ success: true }));
  });
});
