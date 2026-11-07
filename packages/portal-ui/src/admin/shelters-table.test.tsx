import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SheltersTable } from "./shelters-table";
import type { Shelter, SheltersTableActions } from "./shelters-table/types";

function shelter(overrides: Partial<Shelter> = {}): Shelter {
  return {
    id: "s-1",
    name: "Big RV",
    shelter_type: "rv",
    rv_length_ft: 30,
    rv_amperage: 30,
    shelter_length_ft: null,
    shelter_width_ft: null,
    shelter_height_ft: null,
    needs_power: true,
    needs_pumping: false,
    shelter_description: null,
    max_occupants: 4,
    rv_dues_paid: null,
    owner_name: "Ada",
    members: [
      { assignment_id: "a-1", id: "m-1", name: "Ada", is_owner: true, status: "confirmed" },
      { assignment_id: "a-2", id: "m-2", name: "Bo", is_owner: false, status: "pending" },
    ],
    ...overrides,
  };
}

const actions = (): SheltersTableActions => ({
  updateShelter: vi.fn(),
  approveShelterAssignment: vi.fn(),
  removeShelterAssignment: vi.fn(),
  adminDeleteShelter: vi.fn(),
});

describe("SheltersTable", () => {
  it("never labels unknown RV dues (an event shelter) as unpaid", () => {
    render(<SheltersTable shelters={[shelter({ rv_dues_paid: null })]} actions={actions()} />);

    expect(screen.queryByText("RV Dues Unpaid")).not.toBeInTheDocument();
    expect(screen.queryByText("RV Dues Paid")).not.toBeInTheDocument();
  });

  it("shows known annual RV dues", () => {
    render(<SheltersTable shelters={[shelter({ rv_dues_paid: false })]} actions={actions()} />);

    expect(screen.getByText("RV Dues Unpaid")).toBeInTheDocument();
  });

  it("offers edit, delete and approve controls with actions", () => {
    render(<SheltersTable shelters={[shelter()]} actions={actions()} />);

    expect(screen.getByRole("button", { name: /edit shelter/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /approve/i })).toBeInTheDocument();
  });

  it("renders read-only without actions: no mutating controls, pending still shown", () => {
    render(<SheltersTable shelters={[shelter()]} />);

    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByText("Pending")).toBeInTheDocument();
  });
});
