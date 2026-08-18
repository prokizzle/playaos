// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MeetingForm } from "./meeting-form";

// `createMeeting` is a server action — passed as a prop (component-action pattern)
// so tests can inject a vi.fn() instead of mocking the actions module.
const actions = { createMeeting: vi.fn().mockResolvedValue({ success: true, data: undefined }) };

describe("MeetingForm", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders all top-level form fields wired through Field/Input/Select/Textarea/Checkbox", () => {
    render(<MeetingForm actions={actions} />);
    expect(screen.getByRole("heading", { level: 3, name: /create meeting/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/^title$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^description$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^target group$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^mandatory meeting$/i)).toBeInTheDocument();
  });

  it("Mandatory checkbox renders the description text", () => {
    render(<MeetingForm actions={actions} />);
    // Description is rendered as a `<p>` linked via aria-describedby.
    expect(screen.getByText(/persistent banner until they rsvp/i)).toBeInTheDocument();
  });

  it("starts with one Date Option row and `Add Option` appends another", () => {
    render(<MeetingForm actions={actions} />);
    // Each option row labels its inputs with "Option N <field>".
    expect(screen.getByLabelText(/^option 1 start time$/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^option 2 start time$/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^add option$/i }));
    expect(screen.getByLabelText(/^option 2 start time$/i)).toBeInTheDocument();
  });

  it("Remove button is hidden when only one option exists", () => {
    render(<MeetingForm actions={actions} />);
    expect(screen.queryByRole("button", { name: /^remove option 1$/i })).not.toBeInTheDocument();
  });

  it("Remove button removes the targeted option when 2+ exist", () => {
    render(<MeetingForm actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /^add option$/i }));
    expect(screen.getByLabelText(/^option 2 start time$/i)).toBeInTheDocument();

    // Remove option 1 — option 2 becomes option 1 after re-index.
    fireEvent.click(screen.getByRole("button", { name: /^remove option 1$/i }));
    // Now only one row remains, no Remove button visible.
    expect(screen.queryByRole("button", { name: /^remove option/i })).not.toBeInTheDocument();
  });

  it("Submit button has type=submit (kit Button defaults to button otherwise)", () => {
    render(<MeetingForm actions={actions} />);
    const submitBtn = screen.getByRole("button", { name: /^create meeting$/i });
    expect(submitBtn).toHaveAttribute("type", "submit");
  });

  it("surfaces the error and does not reset the form when createMeeting fails", async () => {
    const failingActions = {
      createMeeting: vi.fn().mockResolvedValue({ success: false, error: "No active camp year", code: "CONFLICT" }),
    };
    render(<MeetingForm actions={failingActions} />);

    fireEvent.change(screen.getByLabelText(/^title$/i), { target: { value: "All-Hands" } });
    fireEvent.change(screen.getByLabelText(/^option 1 start time$/i), { target: { value: "2026-08-25T09:00" } });
    fireEvent.click(screen.getByRole("button", { name: /^create meeting$/i }));

    // Both assertions inside one waitFor so a slow re-render can't be read mid-flight.
    await waitFor(() => {
      expect(screen.getByText("No active camp year")).toBeInTheDocument();
      // Form not reset on failure — the title we typed is still there.
      expect(screen.getByLabelText(/^title$/i)).toHaveValue("All-Hands");
    });
  });
});
