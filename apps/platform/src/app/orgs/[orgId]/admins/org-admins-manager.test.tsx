import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { OrgAdminsManager } from "./org-admins-manager";

const ORG = "org-1";

function setup(overrides?: { admins?: Array<Record<string, unknown>> }) {
  const actions = {
    invite: vi.fn().mockResolvedValue({ success: true }),
    changeRole: vi.fn().mockResolvedValue({ success: true }),
    remove: vi.fn().mockResolvedValue({ success: true }),
  };
  const admins = overrides?.admins ?? [
    { id: "sa", name: "Sole Super", email: "sa@test.com", role: "super_admin", status: "active" },
    { id: "a1", name: "Reg Admin", email: "a1@test.com", role: "admin", status: "active" },
  ];
  render(<OrgAdminsManager orgId={ORG} admins={admins as never} pendingInvites={[]} actions={actions} />);
  return { actions };
}

describe("OrgAdminsManager", () => {
  it("disables Demote and Remove on the sole super_admin row", () => {
    setup({ admins: [{ id: "sa", name: "Sole Super", email: "sa@test.com", role: "super_admin", status: "active" }] });
    expect(screen.getByRole("button", { name: /demote/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /remove/i })).toBeDisabled();
  });

  it("enables Remove on a regular admin row and calls the remove action", async () => {
    const { actions } = setup();
    const removeButtons = screen.getAllByRole("button", { name: /remove/i });
    const enabled = removeButtons.find((b) => !(b as HTMLButtonElement).disabled);
    expect(enabled).toBeDefined();
    fireEvent.click(enabled as HTMLElement);
    await waitFor(() => expect(actions.remove).toHaveBeenCalledWith(ORG, "a1"));
  });

  it("submits the invite form with email/first/last/role", async () => {
    const { actions } = setup();
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: "new@test.com" } });
    fireEvent.change(screen.getByLabelText(/first name/i), { target: { value: "New" } });
    fireEvent.change(screen.getByLabelText(/last name/i), { target: { value: "Admin" } });
    fireEvent.click(screen.getByRole("button", { name: /send invite/i }));
    await waitFor(() =>
      expect(actions.invite).toHaveBeenCalledWith(ORG, {
        email: "new@test.com",
        firstName: "New",
        lastName: "Admin",
        role: "admin",
      }),
    );
  });

  it("shows an inline error when an action returns success:false", async () => {
    const actions = {
      invite: vi
        .fn()
        .mockResolvedValue({ success: false, error: "A user with this email already exists in this organization" }),
      changeRole: vi.fn(),
      remove: vi.fn(),
    };
    render(<OrgAdminsManager orgId={ORG} admins={[]} pendingInvites={[]} actions={actions} />);
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: "dup@test.com" } });
    fireEvent.change(screen.getByLabelText(/first name/i), { target: { value: "Dup" } });
    fireEvent.change(screen.getByLabelText(/last name/i), { target: { value: "User" } });
    fireEvent.click(screen.getByRole("button", { name: /send invite/i }));
    expect(await screen.findByText(/already exists/i)).toBeInTheDocument();
  });
});
