import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { InterviewScheduler } from "./InterviewScheduler";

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
