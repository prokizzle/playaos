import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AdminMemberShelterPanel, type AdminMemberShelterPanelActions } from "./admin-member-shelter-panel";

const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

const shelterOptions = [
  { id: "shelter-a", name: "Shelter A" },
  { id: "shelter-b", name: "Shelter B" },
];

function createActions(overrides: Partial<AdminMemberShelterPanelActions> = {}): AdminMemberShelterPanelActions {
  return {
    adminAssignToShelter: vi.fn().mockResolvedValue({ success: true }),
    adminMoveAssignment: vi.fn().mockResolvedValue({ success: true }),
    removeShelterAssignment: vi.fn().mockResolvedValue({ success: true }),
    ...overrides,
  };
}

describe("AdminMemberShelterPanel", () => {
  beforeEach(() => {
    mockRefresh.mockClear();
  });

  it("assigns a member with no current shelter", async () => {
    const actions = createActions();
    render(
      <AdminMemberShelterPanel memberId="user-1" assignment={null} shelterOptions={shelterOptions} actions={actions} />,
    );

    expect(screen.getByText("No shelter assignment")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/assign to shelter/i), { target: { value: "shelter-a" } });
    fireEvent.click(screen.getByRole("button", { name: "Assign" }));

    await waitFor(() =>
      expect(actions.adminAssignToShelter).toHaveBeenCalledWith("shelter-a", "user-1", {
        forceOverCapacity: false,
      }),
    );
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });

  it("moves an assigned member to another shelter", async () => {
    const actions = createActions();
    render(
      <AdminMemberShelterPanel
        memberId="user-1"
        assignment={{
          assignmentId: "assign-1",
          status: "confirmed",
          isOwner: false,
          shelter: { id: "shelter-a", name: "Shelter A", shelterType: "tent" },
        }}
        shelterOptions={shelterOptions}
        actions={actions}
      />,
    );

    expect(screen.getByText("Shelter A")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/move to shelter/i), { target: { value: "shelter-b" } });
    fireEvent.click(screen.getByRole("button", { name: "Move" }));

    await waitFor(() =>
      expect(actions.adminMoveAssignment).toHaveBeenCalledWith("user-1", "shelter-b", {
        forceOverCapacity: false,
      }),
    );
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });

  it("leaves by removing the current assignment", async () => {
    const actions = createActions();
    render(
      <AdminMemberShelterPanel
        memberId="user-1"
        assignment={{
          assignmentId: "assign-1",
          status: "confirmed",
          isOwner: true,
          shelter: { id: "shelter-a", name: "Shelter A", shelterType: "rv" },
        }}
        shelterOptions={shelterOptions}
        actions={actions}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Leave" }));

    await waitFor(() => expect(actions.removeShelterAssignment).toHaveBeenCalledWith("assign-1"));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });

  it("links to the admin shelters page", () => {
    render(
      <AdminMemberShelterPanel
        memberId="user-1"
        assignment={null}
        shelterOptions={shelterOptions}
        actions={createActions()}
      />,
    );

    expect(screen.getByRole("link", { name: "Open shelters" })).toHaveAttribute("href", "/admin/shelters");
  });
});
