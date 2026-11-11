// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { ToastProvider } from "@playa-os/portal-ui/ui/toast";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  addInterviewNote: vi.fn(),
  approveApplication: vi.fn(),
  rejectApplication: vi.fn(),
  sendInterviewInvite: vi.fn(),
}));
vi.mock("./actions", () => actions);

import { ApplicationTable } from "./application-table";

const READ_ONLY = { error: "This event is archived and read-only.", code: "EVENT_READ_ONLY" as const };

function app(status: string) {
  return {
    id: `app-${status}`,
    status,
    whyJoin: null,
    burningManBefore: true,
    interviewerNotes: null,
    createdAt: null,
    profile: { id: `p-${status}`, name: `Applicant ${status}`, email: `${status}@example.com`, phone: null },
    referred_by: null,
  };
}

function renderTable(props: { readOnly?: boolean; status?: string } = {}) {
  return render(
    <ToastProvider>
      <ApplicationTable applications={[app(props.status ?? "pending")]} readOnly={props.readOnly} />
    </ToastProvider>,
  );
}

// jsdom has no <dialog> modal support.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  for (const fn of Object.values(actions)) fn.mockReset();
});

afterEach(() => {
  cleanup();
  vi.clearAllTimers();
  vi.useRealTimers();
});

function dialogOf(heading: string): HTMLDialogElement {
  const dialog = screen.getByRole("heading", { name: heading, hidden: true }).closest("dialog");
  if (!dialog) throw new Error(`no dialog for ${heading}`);
  return dialog;
}

describe("ApplicationTable on an archived event (read-only)", () => {
  it("offers only View Details: no invite, approve, reject or note", () => {
    renderTable({ readOnly: true, status: "pending" });
    expect(screen.getByRole("link", { name: /View Details/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Send Vibe Check Invite/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add Note/ })).not.toBeInTheDocument();
  });

  it("hides approve and reject for an interviewed application", () => {
    renderTable({ readOnly: true, status: "interviewed" });
    expect(screen.queryByRole("button", { name: /^Approve$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Reject$/ })).not.toBeInTheDocument();
  });

  it("still offers the mutations on a writable event", () => {
    renderTable({ status: "interviewed" });
    expect(screen.getByRole("button", { name: /^Approve$/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Reject$/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add Note/ })).toBeInTheDocument();
  });
});

describe("ApplicationTable refused writes", () => {
  it("keeps the note dialog open with its text and shows the refusal", async () => {
    actions.addInterviewNote.mockResolvedValue(READ_ONLY);
    renderTable();
    fireEvent.click(screen.getByRole("button", { name: /Add Note/ }));
    const dialog = dialogOf("Add Vibe Check Note");
    fireEvent.change(screen.getByPlaceholderText("Add your notes..."), { target: { value: "Great vibe" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add Note", hidden: true }));

    expect(await screen.findByRole("alert", { hidden: true })).toHaveTextContent(READ_ONLY.error);
    expect(dialog).toHaveAttribute("open");
    expect(screen.getByPlaceholderText("Add your notes...")).toHaveValue("Great vibe");
  });

  it("closes the note dialog and clears the text when the note saves", async () => {
    actions.addInterviewNote.mockResolvedValue({ success: true });
    renderTable();
    fireEvent.click(screen.getByRole("button", { name: /Add Note/ }));
    const dialog = dialogOf("Add Vibe Check Note");
    fireEvent.change(screen.getByPlaceholderText("Add your notes..."), { target: { value: "Great vibe" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add Note", hidden: true }));

    await waitFor(() => expect(dialog).not.toHaveAttribute("open"));
    expect(screen.getByPlaceholderText("Add your notes...")).toHaveValue("");
  });

  it("keeps the reject dialog open with its reason and shows the refusal", async () => {
    actions.rejectApplication.mockResolvedValue({ error: "Application changed" });
    renderTable({ status: "interviewed" });
    fireEvent.click(screen.getByRole("button", { name: /^Reject$/ }));
    const dialog = dialogOf("Reject Application");
    fireEvent.change(screen.getByPlaceholderText("Reason for rejection..."), { target: { value: "Not a fit" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reject Application", hidden: true }));

    expect(await screen.findByRole("alert", { hidden: true })).toHaveTextContent("Application changed");
    expect(dialog).toHaveAttribute("open");
    expect(screen.getByPlaceholderText("Reason for rejection...")).toHaveValue("Not a fit");
  });

  it("keeps the reject dialog open when the action throws", async () => {
    actions.rejectApplication.mockRejectedValue(new Error("network"));
    renderTable({ status: "interviewed" });
    fireEvent.click(screen.getByRole("button", { name: /^Reject$/ }));
    const dialog = dialogOf("Reject Application");
    fireEvent.change(screen.getByPlaceholderText("Reason for rejection..."), { target: { value: "Not a fit" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reject Application", hidden: true }));

    expect(await screen.findByRole("alert", { hidden: true })).toHaveTextContent("Failed to reject application");
    expect(dialog).toHaveAttribute("open");
  });

  it("shows a refused invite instead of ignoring it", async () => {
    actions.sendInterviewInvite.mockResolvedValue(READ_ONLY);
    renderTable({ status: "pending" });
    fireEvent.click(screen.getByRole("button", { name: /Send Vibe Check Invite/ }));
    expect(await screen.findByText(READ_ONLY.error)).toBeInTheDocument();
  });

  it("confirms a sent invite", async () => {
    actions.sendInterviewInvite.mockResolvedValue({ success: true });
    renderTable({ status: "pending" });
    fireEvent.click(screen.getByRole("button", { name: /Send Vibe Check Invite/ }));
    expect(await screen.findByText("Vibe check invite sent")).toBeInTheDocument();
  });
});
