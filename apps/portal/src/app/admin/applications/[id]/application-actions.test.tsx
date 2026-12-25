// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Fake timers prevent ToastProvider's auto-dismiss setTimeouts from leaking
// across tests. shouldAdvanceTime keeps real wall-clock progression so
// findByText/waitFor polling still works.
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

import { ToastProvider } from "@playa-os/portal-ui/ui/toast";

vi.mock("../actions", () => ({
  sendInterviewInvite: vi.fn().mockResolvedValue({ success: true }),
  approveApplication: vi.fn().mockResolvedValue({ success: true }),
  rejectApplication: vi.fn().mockResolvedValue({ success: true }),
  waitlistApplication: vi.fn().mockResolvedValue({ success: true }),
  assignInterviewer: vi.fn().mockResolvedValue({ success: true }),
  markInterviewComplete: vi.fn().mockResolvedValue({ success: true }),
  addInterviewNote: vi.fn().mockResolvedValue({ success: true }),
  addRedFlag: vi.fn().mockResolvedValue({ success: true }),
  scheduleInterviewManually: vi.fn().mockResolvedValue({ success: true }),
  addApplicantToEventWaitlist: vi.fn().mockResolvedValue({ success: true, data: {} }),
}));

import { ApplicationActions } from "./application-actions";

const pendingApp: {
  id: string;
  status: string;
  event_id: string | null;
  assigned_interviewer_id: string | null;
  interview_red_flags: never[];
} = {
  id: "app-1",
  status: "pending",
  event_id: null,
  assigned_interviewer_id: null,
  interview_red_flags: [],
};

const admins = [{ id: "admin-1", name: "Admin One" }];

function renderActions(
  appOverrides: Partial<typeof pendingApp> = {},
  hasActiveInterviewers = true,
  interviewers: { id: string; userId: string; name: string; isActive: boolean }[] = [],
) {
  return render(
    <ToastProvider>
      <ApplicationActions
        application={{ ...pendingApp, ...appOverrides }}
        admins={admins}
        hasActiveInterviewers={hasActiveInterviewers}
        interviewers={interviewers}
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
    expect(screen.getByRole("button", { name: /vibe check invite/i })).not.toBeDisabled();
  });

  it("disables Send Invite button when no active interviewers and no assigned interviewer", () => {
    renderActions({ assigned_interviewer_id: null }, false);
    expect(screen.getByRole("button", { name: /vibe check invite/i })).toBeDisabled();
  });

  it("shows a warning when no active interviewers exist", () => {
    renderActions({ assigned_interviewer_id: null }, false);
    expect(screen.getByText(/no active interviewers/i)).toBeInTheDocument();
  });

  it("enables Send Invite when an interviewer is already assigned even if hasActiveInterviewers is false", () => {
    renderActions({ assigned_interviewer_id: "interviewer-1" }, false);
    expect(screen.getByRole("button", { name: /vibe check invite/i })).not.toBeDisabled();
  });
});

describe("ApplicationActions — manual scheduler default interviewer (PLA-479)", () => {
  afterEach(() => {
    vi.clearAllTimers();
    cleanup();
  });

  it("pre-selects the interviewer whose userId matches assigned_interviewer_id, not assigned_interviewer_id itself", () => {
    renderActions({ status: "invite_sent", assigned_interviewer_id: "profile-abc" }, true, [
      { id: "interviewer-row-1", userId: "profile-abc", name: "Jane Doe", isActive: true },
    ]);

    fireEvent.click(screen.getByRole("button", { name: /schedule manually/i }));

    // The <select> option values are interviewers.id — if defaultInterviewerId
    // were passed as the raw profiles.id, this would resolve to "" (no match).
    // Exact match: a loose /interviewer/i regex also matches the "Assign
    // Interviewer" select's label, which is visible in the same panel.
    expect(screen.getByLabelText("Interviewer")).toHaveValue("interviewer-row-1");
  });
});

describe("ApplicationActions — toast feedback", () => {
  // jsdom doesn't implement <dialog> showModal/close; stub them so the decision
  // confirmation dialog can open (PLA-519), then restore so the stubs don't leak
  // into other test files.
  const originalShowModal = HTMLDialogElement.prototype.showModal;
  const originalClose = HTMLDialogElement.prototype.close;

  beforeEach(() => {
    vi.resetAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();
  });
  afterEach(() => {
    vi.clearAllTimers();
    cleanup();
    HTMLDialogElement.prototype.showModal = originalShowModal;
    HTMLDialogElement.prototype.close = originalClose;
  });

  async function confirmDecision(name: RegExp) {
    // The trigger and the dialog's confirm button share an accessible name;
    // the confirm button is the last match (rendered inside the dialog). The
    // stubbed showModal never sets `open`, so the dialog content counts as
    // hidden — include hidden elements to reach the confirm button.
    const buttons = screen.getAllByRole("button", { name, hidden: true });
    await act(async () => {
      fireEvent.click(buttons[buttons.length - 1]);
    });
  }

  it("shows success toast after sending invite", async () => {
    const { sendInterviewInvite } = await import("../actions");
    vi.mocked(sendInterviewInvite).mockResolvedValue({ success: true });

    renderActions({}, true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /vibe check invite/i }));
    });

    expect(await screen.findByText(/invite sent/i)).toBeInTheDocument();
  });

  it("shows error toast when invite fails", async () => {
    const { sendInterviewInvite } = await import("../actions");
    vi.mocked(sendInterviewInvite).mockResolvedValue({ error: "No active interviewers available" });

    renderActions({}, true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /vibe check invite/i }));
    });

    expect(await screen.findByText(/no active interviewers available/i)).toBeInTheDocument();
  });

  it("requires confirmation before approving", async () => {
    const { approveApplication } = await import("../actions");
    vi.mocked(approveApplication).mockResolvedValue({ success: true });

    renderActions({ status: "interviewed" }, true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /approve application/i }));
    });

    // First click opens the confirmation dialog; the action must not fire yet.
    expect(approveApplication).not.toHaveBeenCalled();
    expect(screen.getByText(/approve this application\?/i)).toBeInTheDocument();
  });

  it("shows success toast after approving", async () => {
    const { approveApplication } = await import("../actions");
    vi.mocked(approveApplication).mockResolvedValue({ success: true });

    renderActions({ status: "interviewed" }, true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /approve application/i }));
    });
    await confirmDecision(/approve application/i);

    expect(approveApplication).toHaveBeenCalledWith("app-1");
    expect(await screen.findByText(/application approved/i)).toBeInTheDocument();
  });

  it("shows error toast when approval fails", async () => {
    const { approveApplication } = await import("../actions");
    vi.mocked(approveApplication).mockResolvedValue({ error: "Camp is at capacity" });

    renderActions({ status: "interviewed" }, true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /approve application/i }));
    });
    await confirmDecision(/approve application/i);

    expect(await screen.findByText(/camp is at capacity/i)).toBeInTheDocument();
  });

  // playa-0i3qp.11.59: an approval refused with EVENT_FULL offers the event waitlist.
  it("offers the event waitlist when an approval is refused as event_full", async () => {
    const { approveApplication, addApplicantToEventWaitlist } = await import("../actions");
    const full =
      "This event is full. Free a confirmed seat, raise the event's capacity, or add them to the event waitlist.";
    vi.mocked(approveApplication).mockResolvedValue({ error: full, code: "event_full" });
    vi.mocked(addApplicantToEventWaitlist).mockResolvedValue({
      success: true,
      data: { participationId: "part-1", profileId: "member-1", eventId: "event-1", changed: true },
    });

    renderActions({ status: "interviewed", event_id: "event-1" }, true);
    expect(screen.queryByRole("button", { name: /add to event waitlist/i })).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /approve application/i }));
    });
    await confirmDecision(/approve application/i);

    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: /add to event waitlist/i }));
    });
    expect(addApplicantToEventWaitlist).toHaveBeenCalledWith("app-1");
    expect(await screen.findByText(/added to the event waitlist/i)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /add to event waitlist/i })).not.toBeInTheDocument(),
    );
  });

  it("retires the event waitlist offer once a later decision succeeds", async () => {
    const { approveApplication } = await import("../actions");
    vi.mocked(approveApplication).mockResolvedValueOnce({ error: "This event is full.", code: "event_full" });
    vi.mocked(approveApplication).mockResolvedValueOnce({ success: true });

    renderActions({ status: "interviewed", event_id: "event-1" }, true);
    for (let attempt = 0; attempt < 2; attempt++) {
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /approve application/i }));
      });
      await confirmDecision(/approve application/i);
    }

    expect(await screen.findByText(/application approved/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add to event waitlist/i })).not.toBeInTheDocument();
  });

  it("offers no event waitlist to an annual application", async () => {
    const { approveApplication } = await import("../actions");
    vi.mocked(approveApplication).mockResolvedValue({ error: "This event is full.", code: "event_full" });

    renderActions({ status: "interviewed", event_id: null }, true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /approve application/i }));
    });
    await confirmDecision(/approve application/i);

    expect(await screen.findAllByText(/this event is full/i)).not.toHaveLength(0);
    expect(screen.queryByRole("button", { name: /add to event waitlist/i })).not.toBeInTheDocument();
  });

  it("waitlists after confirmation", async () => {
    const { waitlistApplication } = await import("../actions");
    vi.mocked(waitlistApplication).mockResolvedValue({ success: true });

    renderActions({ status: "interviewed" }, true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /add to waitlist/i }));
    });
    expect(waitlistApplication).not.toHaveBeenCalled();
    await confirmDecision(/add to waitlist/i);

    expect(waitlistApplication).toHaveBeenCalledWith("app-1");
    expect(await screen.findByText(/added to waitlist/i)).toBeInTheDocument();
  });
});

describe("ApplicationActions — manual scheduling coordinates host pending state", () => {
  afterEach(cleanup);
  const interviewer = { id: "interviewer-row", userId: "profile", name: "Interviewer", isActive: true };
  function openScheduler() {
    renderActions({ status: "invite_sent", assigned_interviewer_id: "profile" }, true, [interviewer]);
    fireEvent.click(screen.getByRole("button", { name: /schedule manually/i }));
  }
  it("disables the scheduler while another host action is pending", async () => {
    const { assignInterviewer } = await import("../actions");
    let resolve: (value: { success: true }) => void = () => {
      throw new Error("Request has not started");
    };
    vi.mocked(assignInterviewer).mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    openScheduler();
    fireEvent.change(screen.getByLabelText("Assign Interviewer"), { target: { value: "admin-1" } });
    await waitFor(() => expect(assignInterviewer).toHaveBeenCalled());
    expect(screen.getByLabelText("Date")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Schedule" })).toBeDisabled();
    await act(async () => {
      resolve({ success: true });
    });
    expect(screen.getByLabelText("Date")).not.toBeDisabled();
  });
  it.each([true, false])(
    "locks sibling actions during scheduling and releases them after success=%s",
    async (success) => {
      const { scheduleInterviewManually } = await import("../actions");
      let resolve: (value: Awaited<ReturnType<typeof scheduleInterviewManually>>) => void = () => {
        throw new Error("Request has not started");
      };
      vi.mocked(scheduleInterviewManually)
        .mockReset()
        .mockImplementationOnce(
          () =>
            new Promise((done) => {
              resolve = done;
            }),
        );
      openScheduler();
      fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2031-08-20" } });
      fireEvent.change(screen.getByLabelText("Time"), { target: { value: "10:00" } });
      const form = screen.getByLabelText("Date").closest("form");
      if (!form) throw new Error("Scheduler form missing");
      fireEvent.submit(form);
      await waitFor(() => expect(scheduleInterviewManually).toHaveBeenCalledTimes(1));
      expect(screen.getByLabelText("Assign Interviewer")).toBeDisabled();
      await act(async () => {
        resolve(success ? { success: true, bookingId: "booking-1" } : { error: "Schedule unavailable" });
      });
      expect(screen.getByLabelText("Assign Interviewer")).not.toBeDisabled();
      if (success) {
        expect(screen.queryByLabelText("Date")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: /schedule manually/i })).toBeEnabled();
      } else {
        expect(screen.getByLabelText("Date")).toHaveValue("2031-08-20");
        expect(screen.getByRole("button", { name: "Schedule" })).toBeEnabled();
        expect(screen.getAllByText("Schedule unavailable").length).toBeGreaterThan(0);
      }
    },
  );
  it("releases sibling controls when the manual scheduling callback rejects", async () => {
    const { scheduleInterviewManually } = await import("../actions");
    let reject: (error: Error) => void = () => {
      throw new Error("Request has not started");
    };
    vi.mocked(scheduleInterviewManually)
      .mockReset()
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, fail) => {
            reject = fail;
          }),
      );
    openScheduler();
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2031-08-20" } });
    fireEvent.change(screen.getByLabelText("Time"), { target: { value: "10:00" } });
    const form = screen.getByLabelText("Date").closest("form");
    if (!form) throw new Error("Scheduler form missing");
    fireEvent.submit(form);
    await waitFor(() => expect(scheduleInterviewManually).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText("Assign Interviewer")).toBeDisabled();
    await act(async () => {
      reject(new Error("Network unavailable"));
    });
    await waitFor(() => expect(screen.getByLabelText("Assign Interviewer")).not.toBeDisabled());
    expect(screen.getByLabelText("Date")).toHaveValue("2031-08-20");
  });
});
