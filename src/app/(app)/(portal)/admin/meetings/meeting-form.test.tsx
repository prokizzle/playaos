import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// `createMeeting` is a server action import; mock the module so the
// client-only render doesn't try to invoke server code.
vi.mock("./actions", () => ({ createMeeting: vi.fn().mockResolvedValue(undefined) }));

import { MeetingForm } from "./meeting-form";

describe("MeetingForm", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders all top-level form fields wired through Field/Input/Select/Textarea/Checkbox", () => {
    render(<MeetingForm />);
    expect(screen.getByRole("heading", { level: 3, name: /create meeting/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/^title$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^description$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^target group$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^mandatory meeting$/i)).toBeInTheDocument();
  });

  it("Mandatory checkbox renders the description text", () => {
    render(<MeetingForm />);
    // Description is rendered as a `<p>` linked via aria-describedby.
    expect(screen.getByText(/persistent banner until they rsvp/i)).toBeInTheDocument();
  });

  it("starts with one Date Option row and `Add Option` appends another", () => {
    render(<MeetingForm />);
    // Each option row labels its inputs with "Option N <field>".
    expect(screen.getByLabelText(/^option 1 start time$/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^option 2 start time$/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^add option$/i }));
    expect(screen.getByLabelText(/^option 2 start time$/i)).toBeInTheDocument();
  });

  it("Remove button is hidden when only one option exists", () => {
    render(<MeetingForm />);
    expect(screen.queryByRole("button", { name: /^remove option 1$/i })).not.toBeInTheDocument();
  });

  it("Remove button removes the targeted option when 2+ exist", () => {
    render(<MeetingForm />);
    fireEvent.click(screen.getByRole("button", { name: /^add option$/i }));
    expect(screen.getByLabelText(/^option 2 start time$/i)).toBeInTheDocument();

    // Remove option 1 — option 2 becomes option 1 after re-index.
    fireEvent.click(screen.getByRole("button", { name: /^remove option 1$/i }));
    // Now only one row remains, no Remove button visible.
    expect(screen.queryByRole("button", { name: /^remove option/i })).not.toBeInTheDocument();
  });

  it("Submit button has type=submit (kit Button defaults to button otherwise)", () => {
    render(<MeetingForm />);
    const submitBtn = screen.getByRole("button", { name: /^create meeting$/i });
    expect(submitBtn).toHaveAttribute("type", "submit");
  });
});
