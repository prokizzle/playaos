import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { InterviewInstructionsPanel } from "./interview-instructions-panel";

describe("InterviewInstructionsPanel", () => {
  it("renders collapsed by default with 'Interview Guide' button", () => {
    render(<InterviewInstructionsPanel />);

    expect(screen.getByText("Interview Guide")).toBeTruthy();
    // Content should not be visible when collapsed
    expect(screen.queryByText("Interviewer Mindset")).toBeNull();
  });

  it("expands to show interview content when clicked", () => {
    render(<InterviewInstructionsPanel />);

    // Click to expand
    fireEvent.click(screen.getByText("Interview Guide"));

    // Now content should be visible
    expect(screen.getByText("Interviewer Mindset")).toBeTruthy();
    expect(screen.getByText("Interview Questions")).toBeTruthy();
    expect(screen.getByText("Red Flags & Vetting")).toBeTruthy();
    expect(screen.getByText("Post-Interview Workflow")).toBeTruthy();
  });

  it("displays vibe check questions", () => {
    render(<InterviewInstructionsPanel />);

    fireEvent.click(screen.getByText("Interview Guide"));

    expect(screen.getByText(/What are you hoping for from this year's burn/)).toBeTruthy();
    expect(screen.getByText(/What is your history with Burning Man/)).toBeTruthy();
  });

  it("displays hard requirements checklist", () => {
    render(<InterviewInstructionsPanel />);

    fireEvent.click(screen.getByText("Interview Guide"));

    expect(screen.getByText(/1 Waffles shift/)).toBeTruthy();
    expect(screen.getByText(/Everyone must pitch in during strike/)).toBeTruthy();
    expect(screen.getByText(/Waffolympics/)).toBeTruthy();
  });

  it("displays virgin burner red flag warning", () => {
    render(<InterviewInstructionsPanel />);

    fireEvent.click(screen.getByText("Interview Guide"));

    expect(screen.getByText("Virgin Burner Rule")).toBeTruthy();
    expect(screen.getByText(/RARELY/)).toBeTruthy();
  });

  it("displays donation ask reminder", () => {
    render(<InterviewInstructionsPanel />);

    fireEvent.click(screen.getByText("Interview Guide"));

    expect(screen.getByText(/Don't forget the donation ask/)).toBeTruthy();
  });

  it("displays post-interview workflow guidance", () => {
    render(<InterviewInstructionsPanel />);

    fireEvent.click(screen.getByText("Interview Guide"));

    expect(screen.getByText("If You LIKE Them")).toBeTruthy();
    expect(screen.getByText("If You DON'T Like Them")).toBeTruthy();
    expect(screen.getByText(/Never reject on the call/)).toBeTruthy();
  });

  it("collapses when clicked again", () => {
    render(<InterviewInstructionsPanel />);

    // Expand
    fireEvent.click(screen.getByText("Interview Guide"));
    expect(screen.getByText("Interviewer Mindset")).toBeTruthy();

    // Collapse
    fireEvent.click(screen.getByText("Interview Guide"));
    expect(screen.queryByText("Interviewer Mindset")).toBeNull();
  });
});
