import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { InviteMemberForm } from "./invite-member-form";

const ALICE = { id: "alice", firstName: "Alice", lastName: "Wonder", email: "alice@campfire.org" };
const BOB = { id: "bob", firstName: "Bob", lastName: "Builder", email: "bob@campfire.org" };

function renderForm(overrides: Partial<Parameters<typeof InviteMemberForm>[0]["actions"]> = {}) {
  const actions = {
    invite: vi.fn().mockResolvedValue({ success: true, data: undefined }),
    getCandidates: vi.fn().mockResolvedValue([ALICE, BOB]),
    ...overrides,
  };
  render(<InviteMemberForm shelterId="shelter-1" actions={actions} />);
  return actions;
}

describe("InviteMemberForm", () => {
  it("fetches the candidate set once on mount, not per keystroke", async () => {
    const actions = renderForm();
    await waitFor(() => expect(screen.getByPlaceholderText("Search members by name...")).not.toBeDisabled());

    const input = screen.getByPlaceholderText("Search members by name...");
    fireEvent.change(input, { target: { value: "al" } });
    fireEvent.change(input, { target: { value: "ali" } });
    fireEvent.change(input, { target: { value: "alic" } });

    expect(actions.getCandidates).toHaveBeenCalledTimes(1);
    expect(actions.getCandidates).toHaveBeenCalledWith("shelter-1");
  });

  it("renders 'First L.' only, never a full name or email", async () => {
    renderForm();
    const input = await screen.findByPlaceholderText("Search members by name...");
    fireEvent.change(input, { target: { value: "ali" } });

    expect(await screen.findByText("Alice W.")).toBeInTheDocument();
    expect(screen.queryByText("Alice Wonder")).not.toBeInTheDocument();
    expect(screen.queryByText("alice@campfire.org")).not.toBeInTheDocument();
  });

  it("shows an empty state with role=status when nothing matches", async () => {
    renderForm();
    const input = await screen.findByPlaceholderText("Search members by name...");
    fireEvent.change(input, { target: { value: "zzz" } });

    expect(await screen.findByRole("status")).toHaveTextContent("No members found");
  });

  it("invites a candidate and removes them from the results on success", async () => {
    const actions = renderForm();
    const input = await screen.findByPlaceholderText("Search members by name...");
    fireEvent.change(input, { target: { value: "ali" } });

    fireEvent.click(await screen.findByRole("button", { name: /invite/i }));

    await waitFor(() => expect(actions.invite).toHaveBeenCalledWith("shelter-1", "alice"));
    expect(await screen.findByText("Invited Alice W.")).toBeInTheDocument();
    expect(screen.queryByText("Alice W.")).not.toBeInTheDocument();
  });

  it("shows the invite action's error message on failure", async () => {
    renderForm({ invite: vi.fn().mockResolvedValue({ success: false, error: "Already invited" }) });
    const input = await screen.findByPlaceholderText("Search members by name...");
    fireEvent.change(input, { target: { value: "ali" } });

    fireEvent.click(await screen.findByRole("button", { name: /invite/i }));

    expect(await screen.findByText("Already invited")).toBeInTheDocument();
  });

  it("recovers from a failed candidate fetch instead of staying disabled forever", async () => {
    renderForm({ getCandidates: vi.fn().mockRejectedValue(new Error("db down")) });

    const input = await screen.findByPlaceholderText("Search members by name...");
    await waitFor(() => expect(input).not.toBeDisabled());
    expect(await screen.findByText("Couldn't load members. Try again.")).toBeInTheDocument();
  });
});
