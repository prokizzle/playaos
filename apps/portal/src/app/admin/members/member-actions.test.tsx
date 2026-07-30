// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The edit dialog's lifecycle (PLA-313).
 *
 * The original issue diagnosed this as inline-edit state being destroyed when the table
 * re-renders, and proposed lifting it into Zustand. That diagnosis did not hold:
 * `useDataTableInstance` already defaults `getRowId` to `row.id` and `DataTable` renders
 * `key={row.id}`, so a surviving row keeps its React identity across filter changes; and the
 * editor is a native `<dialog>` whose open state lives in the DOM top layer, not React state, so
 * a parent re-render cannot close it.
 *
 * The real defect was narrower and is what these tests pin: `handleSaveProfile` never closed the
 * dialog on success (unlike `handleDelete`, which always has), and it never reset `actionError`
 * (unlike every other handler here). So a successful save left the dialog sitting open over
 * refreshing data with no confirmation — and a second click fired a duplicate mutation — while a
 * failed save left its message rendered for the next open.
 */

const mocks = vi.hoisted(() => ({
  updateProfile: vi.fn(),
  invalidateQueries: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh, push: vi.fn() }) }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }),
}));
vi.mock("./actions", () => ({
  updateProfile: mocks.updateProfile,
  updateProfileRole: vi.fn().mockResolvedValue({ success: true }),
  updateProfileStatus: vi.fn().mockResolvedValue({ success: true }),
  updateAdminRoles: vi.fn().mockResolvedValue({ success: true }),
  deleteProfile: vi.fn().mockResolvedValue({ success: true }),
}));
vi.mock("./import-actions", () => ({
  sendInviteToMember: vi.fn().mockResolvedValue({ success: true }),
  resendInviteToMember: vi.fn().mockResolvedValue({ success: true }),
}));

import { MemberActions } from "./member-actions";

const member = {
  id: "m1",
  name: "Ada Lovelace",
  email: "ada@example.com",
  phone: "555-0100",
  role: "member",
  status: "active",
  admin_roles: [],
  invited_at: "2026-07-01T00:00:00.000Z",
};

/**
 * jsdom does not implement the native dialog methods, so without these the component throws on
 * `showModal()`. Spying on them is also what lets these tests assert open/closed at all.
 */
const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function showModal(this: HTMLDialogElement) {
    this.open = true;
  });
  HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) {
    this.open = false;
  });
});

afterAll(() => {
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateProfile.mockResolvedValue({ success: true });
});

function renderActions() {
  return render(<MemberActions member={member} roles={["member", "admin"]} statuses={["active"]} />);
}

/**
 * Open the edit dialog through the UI, the way an admin does. The trigger lives in a DaisyUI
 * dropdown, which is CSS-driven — its contents are always in the DOM, so no separate step is
 * needed to open the menu first.
 */
function openEditor(): HTMLDialogElement {
  fireEvent.click(screen.getByRole("button", { name: /^edit$/i }));
  const dialog = document.querySelector("dialog");
  expect(dialog?.open, "edit dialog should be open").toBe(true);
  return dialog as HTMLDialogElement;
}

function clickSave() {
  fireEvent.click(screen.getByRole("button", { name: /save profile/i }));
}

describe("MemberActions edit dialog", () => {
  it("closes on a successful save", async () => {
    renderActions();
    const dialog = openEditor();

    clickSave();

    await waitFor(() => expect(mocks.updateProfile).toHaveBeenCalledTimes(1));
    // The defect: without the close, the admin gets no signal the save landed, and clicking
    // Save again fires a duplicate mutation.
    await waitFor(() => expect(dialog.open, "dialog must close after a successful save").toBe(false));
    expect(mocks.invalidateQueries).toHaveBeenCalled();
  });

  it("stays open and shows the error when the save fails", async () => {
    mocks.updateProfile.mockResolvedValue({ success: false, error: "Phone number is invalid" });
    renderActions();
    const dialog = openEditor();

    clickSave();

    // Closing on failure would discard the admin's unsaved edits along with the reason.
    await waitFor(() => expect(screen.getByText("Phone number is invalid")).toBeTruthy());
    expect(dialog.open, "dialog must stay open on failure").toBe(true);
  });

  it("does not carry a previous failure into the next open", async () => {
    mocks.updateProfile.mockResolvedValue({ success: false, error: "Phone number is invalid" });
    renderActions();
    const dialog = openEditor();
    clickSave();
    await waitFor(() => expect(screen.getByText("Phone number is invalid")).toBeTruthy());

    // Dismiss, then reopen.
    dialog.close();
    openEditor();

    // The stale message used to still be rendered here, describing an attempt the admin had
    // already abandoned.
    expect(screen.queryByText("Phone number is invalid")).toBeNull();
  });

  it("re-seeds the fields from the current member on each open", () => {
    renderActions();
    const dialog = openEditor();

    // Guards the behaviour the original issue feared losing: the inputs reflect the member's
    // current values rather than whatever was typed during an abandoned edit.
    fireEvent.change(screen.getByDisplayValue("Ada Lovelace"), { target: { value: "Discarded" } });
    expect(screen.getByDisplayValue("Discarded")).toBeTruthy();
    dialog.close();

    openEditor();
    expect(screen.getByDisplayValue("Ada Lovelace")).toBeTruthy();
    expect(screen.queryByDisplayValue("Discarded")).toBeNull();
  });
});
