// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DeleteAccountForm } from "./delete-account-form";

function confirm() {
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.change(screen.getByLabelText("Type DELETE MY ACCOUNT"), { target: { value: "DELETE MY ACCOUNT" } });
}
describe("global account deletion confirmation", () => {
  it("requires both cross-camp acknowledgement and exact confirmation", async () => {
    const deleteAccount = vi.fn().mockResolvedValue({ ok: true });
    render(<DeleteAccountForm actions={{ deleteAccount }} />);
    const button = screen.getByRole("button", { name: "Delete my account permanently" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(
      screen.getByText(/Signed agreements, financial records, and operational history can still contain/),
    ).toBeTruthy();
    confirm();
    fireEvent.click(button);
    await waitFor(() =>
      expect(deleteAccount).toHaveBeenCalledWith({ confirmation: "DELETE MY ACCOUNT", allCamps: true }),
    );
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("deleted"));
  });
  it("keeps failure visible and permits the same confirmed request to retry", async () => {
    const deleteAccount = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: "Auth deletion incomplete. Retry here." })
      .mockResolvedValueOnce({ ok: true });
    render(<DeleteAccountForm actions={{ deleteAccount }} />);
    confirm();
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Retry here"));
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("status")).toBeTruthy());
    expect(deleteAccount).toHaveBeenCalledTimes(2);
  });
});
