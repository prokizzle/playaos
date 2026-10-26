import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InterviewScheduler, type InterviewSchedulerResult } from "./InterviewScheduler";

describe("InterviewScheduler existing-booking banner (PLA-93)", () => {
  it("renders the existing booking time in the given timezone with a zone label", () => {
    render(
      <InterviewScheduler
        interviewers={[]}
        existingBooking={{
          startsAt: "2026-06-15T18:00:00.000Z",
          interviewerName: "Jane",
          timezone: "America/New_York",
        }}
        onSchedule={async () => ({ success: true })}
      />,
    );

    // 18:00 UTC in mid-June is EDT (UTC-4) — 2:00 PM, regardless of the test
    // runner's own local timezone since America/New_York is passed explicitly.
    expect(screen.getByText(/2:00\s*PM/i)).toBeInTheDocument();
    expect(screen.getByText(/EDT/i)).toBeInTheDocument();
  });

  it("falls back to browser-local time with no zone label when no timezone is given", () => {
    render(
      <InterviewScheduler
        interviewers={[]}
        existingBooking={{ startsAt: "2026-06-15T18:00:00.000Z", interviewerName: "Jane" }}
        onSchedule={async () => ({ success: true })}
      />,
    );

    expect(screen.getByText(/Jane/)).toBeInTheDocument();
    expect(screen.queryByText(/EDT/i)).not.toBeInTheDocument();
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

const interviewers = [{ id: "interviewer", name: "Jane", isActive: true }];
function fill(date: string, time: string, duration = 60) {
  fireEvent.change(screen.getByLabelText("Interviewer"), { target: { value: "interviewer" } });
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: date } });
  fireEvent.change(screen.getByLabelText("Time"), { target: { value: time } });
  fireEvent.change(screen.getByLabelText("Duration (minutes)"), { target: { value: String(duration) } });
}
function submitForm() {
  const form = screen.getByRole("button", { name: "Schedule" }).closest("form");
  if (!form) throw new Error("Missing scheduling form");
  fireEvent.submit(form);
}
function deferredResult() {
  let resolve: (result: InterviewSchedulerResult) => void = () => {
    throw new Error("Deferred result not initialized");
  };
  const promise = new Promise<InterviewSchedulerResult>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("InterviewScheduler configured wall-clock timezone", () => {
  it.each([
    ["UTC", "America/Los_Angeles", "2026-07-15", "09:30", "2026-07-15T16:30:00.000Z"],
    ["Asia/Tokyo", "America/Los_Angeles", "2026-07-15", "09:30", "2026-07-15T16:30:00.000Z"],
    ["UTC", "America/Los_Angeles", "2026-01-15", "09:30", "2026-01-15T17:30:00.000Z"],
    ["Asia/Tokyo", "America/Los_Angeles", "2026-01-15", "09:30", "2026-01-15T17:30:00.000Z"],
    ["UTC", "Asia/Kolkata", "2026-07-15", "09:30", "2026-07-15T04:00:00.000Z"],
    ["UTC", "Asia/Kathmandu", "2026-07-15", "09:30", "2026-07-15T03:45:00.000Z"],
  ])("resolves browser %s, configured %s, %s %s to %s", async (browserZone, timezone, date, time, expected) => {
    vi.stubEnv("TZ", browserZone);
    const onSchedule = vi.fn().mockResolvedValue({ success: true });
    render(<InterviewScheduler interviewers={interviewers} defaultTimezone={timezone} onSchedule={onSchedule} />);
    fill(date, time);
    submitForm();
    await waitFor(() => expect(onSchedule).toHaveBeenCalledTimes(1));
    expect(onSchedule).toHaveBeenCalledWith({
      interviewerId: "interviewer",
      startsAt: expected,
      endsAt: new Date(Date.parse(expected) + 60 * 60000).toISOString(),
      timezone,
    });
  });

  it.each([
    ["America/Los_Angeles", "2026-03-08", "02:30"],
    ["America/Los_Angeles", "2026-11-01", "01:30"],
    ["Australia/Lord_Howe", "2026-10-04", "02:15"],
    ["Australia/Lord_Howe", "2026-04-05", "01:45"],
  ])("rejects nonexistent or ambiguous %s local time %s %s without scheduling", async (timezone, date, time) => {
    const onSchedule = vi.fn().mockResolvedValue({ success: true });
    render(<InterviewScheduler interviewers={interviewers} defaultTimezone={timezone} onSchedule={onSchedule} />);
    fill(date, time);
    submitForm();
    await screen.findByRole("alert");
    expect(onSchedule).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Date")).toHaveValue(date);
    expect(screen.getByLabelText("Time")).toHaveValue(time);
  });

  it.each([
    ["2026-03-08", "01:30", "2026-03-08T09:30:00.000Z", "2026-03-08T11:30:00.000Z"],
    ["2026-11-01", "00:30", "2026-11-01T07:30:00.000Z", "2026-11-01T09:30:00.000Z"],
  ])("uses elapsed duration across DST from %s %s", async (date, time, startsAt, endsAt) => {
    const onSchedule = vi.fn().mockResolvedValue({ success: true });
    render(
      <InterviewScheduler interviewers={interviewers} defaultTimezone="America/Los_Angeles" onSchedule={onSchedule} />,
    );
    fill(date, time, 120);
    submitForm();
    await waitFor(() =>
      expect(onSchedule).toHaveBeenCalledWith({
        interviewerId: "interviewer",
        startsAt,
        endsAt,
        timezone: "America/Los_Angeles",
      }),
    );
  });

  it("rejects an invalid configured timezone without invoking the callback", async () => {
    const onSchedule = vi.fn().mockResolvedValue({ success: true });
    render(<InterviewScheduler interviewers={interviewers} defaultTimezone="Not/A_Timezone" onSchedule={onSchedule} />);
    fill("2026-07-15", "09:30");
    submitForm();
    await screen.findByRole("alert");
    expect(onSchedule).not.toHaveBeenCalled();
  });
});

describe("InterviewScheduler submission recovery", () => {
  it("shows a safe callback-rejection error while retaining the draft for retry", async () => {
    const onSchedule = vi
      .fn()
      .mockRejectedValueOnce(new Error("secret provider token should not be displayed"))
      .mockResolvedValue({ success: true });
    render(<InterviewScheduler interviewers={interviewers} defaultTimezone="UTC" onSchedule={onSchedule} />);
    fill("2026-07-15", "09:30", 45);
    submitForm();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/failed|unable|try again/i);
    expect(alert).not.toHaveTextContent("secret provider token");
    expect(screen.getByLabelText("Interviewer")).toHaveValue("interviewer");
    expect(screen.getByLabelText("Date")).toHaveValue("2026-07-15");
    expect(screen.getByLabelText("Time")).toHaveValue("09:30");
    expect(screen.getByLabelText("Duration (minutes)")).toHaveValue("45");
    submitForm();
    await waitFor(() => expect(onSchedule).toHaveBeenCalledTimes(2));
    expect(onSchedule.mock.calls[1][0]).toEqual(onSchedule.mock.calls[0][0]);
  });

  it("submits once for two programmatic submits in the same act", async () => {
    const pending = deferredResult();
    const onSchedule = vi.fn(() => pending.promise);
    render(<InterviewScheduler interviewers={interviewers} defaultTimezone="UTC" onSchedule={onSchedule} />);
    fill("2026-07-15", "09:30");
    act(() => {
      submitForm();
      submitForm();
    });
    await waitFor(() => expect(onSchedule).toHaveBeenCalledTimes(1));
    await act(async () => pending.resolve({ success: true }));
    expect(onSchedule).toHaveBeenCalledTimes(1);
  });

  it("disables all fields, Schedule and Cancel while a callback is pending", async () => {
    const pending = deferredResult();
    const onCancel = vi.fn();
    const onSchedule = vi.fn(() => pending.promise);
    render(
      <InterviewScheduler
        interviewers={interviewers}
        defaultTimezone="UTC"
        onSchedule={onSchedule}
        onCancel={onCancel}
      />,
    );
    fill("2026-07-15", "09:30");
    submitForm();
    await waitFor(() => expect(onSchedule).toHaveBeenCalledTimes(1));
    for (const label of ["Interviewer", "Date", "Time", "Duration (minutes)"])
      expect(screen.getByLabelText(label)).toBeDisabled();
    expect(screen.getByRole("button", { name: "Schedule" })).toBeDisabled();
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel).toBeDisabled();
    cancel.click();
    expect(onCancel).not.toHaveBeenCalled();
    await act(async () => pending.resolve({ success: true }));
  });

  it("blocks programmatic submission when disabled even with populated inputs", async () => {
    const onSchedule = vi.fn().mockResolvedValue({ success: true });
    const { rerender } = render(
      <InterviewScheduler interviewers={interviewers} defaultTimezone="UTC" onSchedule={onSchedule} />,
    );
    fill("2026-07-15", "09:30");
    rerender(<InterviewScheduler interviewers={interviewers} defaultTimezone="UTC" onSchedule={onSchedule} disabled />);
    await act(async () => {
      submitForm();
    });
    expect(onSchedule).not.toHaveBeenCalled();
  });
});
