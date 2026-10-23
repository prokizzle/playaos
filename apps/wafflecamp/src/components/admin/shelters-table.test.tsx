import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SheltersTable, type SheltersTableActions } from "./shelters-table";

const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

const baseShelter = {
  id: "shelter-1",
  name: "Shiftpod Alpha",
  shelter_type: "tent",
  rv_length_ft: null,
  rv_amperage: null,
  shelter_length_ft: 10,
  shelter_width_ft: 10,
  shelter_height_ft: 8,
  needs_power: false,
  needs_pumping: false,
  shelter_description: null,
  max_occupants: 4,
  rv_dues_paid: null,
  owner_name: "Owner One",
  members: [
    {
      assignment_id: "assign-owner",
      id: "user-owner",
      name: "Owner One",
      is_owner: true,
      status: "confirmed",
    },
    {
      assignment_id: "assign-pending",
      id: "user-pending",
      name: "Pending Pat",
      is_owner: false,
      status: "pending",
    },
  ],
};

function createActions(overrides: Partial<SheltersTableActions> = {}): SheltersTableActions {
  return {
    updateShelter: vi.fn().mockResolvedValue({ success: true, data: { feesRecalculated: false } }),
    adminDeleteShelter: vi.fn().mockResolvedValue({ success: true }),
    removeShelterAssignment: vi.fn().mockResolvedValue({ success: true }),
    adminAssignToShelter: vi.fn().mockResolvedValue({ success: true }),
    adminTransferOwnership: vi.fn().mockResolvedValue({ success: true }),
    adminSetAssignmentStatus: vi.fn().mockResolvedValue({ success: true }),
    ...overrides,
  };
}

describe("SheltersTable roster actions", () => {
  beforeEach(() => {
    mockRefresh.mockClear();
  });

  it("confirms a pending assignment via adminSetAssignmentStatus", async () => {
    const actions = createActions();
    render(
      <SheltersTable
        shelters={[baseShelter]}
        memberOptions={[{ id: "user-new", name: "New Member" }]}
        actions={actions}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /expand occupants for shiftpod alpha/i }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(actions.adminSetAssignmentStatus).toHaveBeenCalledWith("assign-pending", "confirmed"));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });

  it("makes a non-owner the shelter owner", async () => {
    const actions = createActions();
    render(
      <SheltersTable
        shelters={[baseShelter]}
        memberOptions={[{ id: "user-new", name: "New Member" }]}
        actions={actions}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /expand occupants for shiftpod alpha/i }));
    fireEvent.click(screen.getByRole("button", { name: "Make owner" }));

    await waitFor(() => expect(actions.adminTransferOwnership).toHaveBeenCalledWith("shelter-1", "user-pending"));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });

  it("removes an assignment", async () => {
    const actions = createActions();
    render(
      <SheltersTable
        shelters={[baseShelter]}
        memberOptions={[{ id: "user-new", name: "New Member" }]}
        actions={actions}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /expand occupants for shiftpod alpha/i }));
    const pendingRow = screen.getByText("Pending Pat").closest("div");
    expect(pendingRow).toBeTruthy();
    fireEvent.click(within(pendingRow as HTMLElement).getByRole("button", { name: "Remove" }));

    await waitFor(() => expect(actions.removeShelterAssignment).toHaveBeenCalledWith("assign-pending"));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });

  it("assigns a member from the picker", async () => {
    const actions = createActions();
    render(
      <SheltersTable
        shelters={[baseShelter]}
        memberOptions={[{ id: "user-new", name: "New Member" }]}
        actions={actions}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /expand occupants for shiftpod alpha/i }));
    fireEvent.click(screen.getByRole("button", { name: "Add member" }));
    fireEvent.change(screen.getByRole("combobox", { name: /add member to shiftpod alpha/i }), {
      target: { value: "user-new" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Assign" }));

    await waitFor(() =>
      expect(actions.adminAssignToShelter).toHaveBeenCalledWith("shelter-1", "user-new", {
        forceOverCapacity: false,
      }),
    );
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });

  it("shows fee sync messaging when RV amperage update recalculates fees", async () => {
    const rvShelter = {
      ...baseShelter,
      shelter_type: "rv",
      rv_length_ft: 30,
      rv_amperage: 30,
      shelter_length_ft: null,
      shelter_width_ft: null,
      shelter_height_ft: null,
      members: [
        {
          assignment_id: "assign-owner",
          id: "user-owner",
          name: "Owner One",
          is_owner: true,
          status: "confirmed",
        },
      ],
    };
    const updateShelter = vi.fn().mockResolvedValue({ success: true, data: { feesRecalculated: true } });
    const actions = createActions({ updateShelter });

    render(<SheltersTable shelters={[rvShelter]} memberOptions={[]} actions={actions} />);

    fireEvent.click(screen.getByRole("button", { name: /edit shiftpod alpha/i }));
    fireEvent.change(screen.getByPlaceholderText("Amps"), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateShelter).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/RV addon fees were recalculated/i));
  });
});
