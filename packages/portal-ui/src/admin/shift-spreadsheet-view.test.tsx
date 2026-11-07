import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ShiftSpreadsheetView } from "./shift-spreadsheet-view";

const shifts = [
  {
    id: "shift-1",
    shift_date: "2026-08-25",
    start_time: "08:00",
    end_time: "10:00",
    max_slots: 4,
    shift_type_name: "Breakfast",
    signups: [{ id: "signup-1", user_id: "u-1", member_name: "Ada", status: "confirmed", role: "volunteer" }],
  },
];

function handlers() {
  return {
    onRemoveSignup: vi.fn().mockResolvedValue({ success: true }),
    onDeleteShift: vi.fn().mockResolvedValue({ success: true }),
    onUpdateShift: vi.fn().mockResolvedValue({ success: true }),
    onUpdateRole: vi.fn().mockResolvedValue({ success: true }),
    onAssignMember: vi.fn().mockResolvedValue({ success: true, data: undefined }),
    fetchAvailableMembers: vi.fn().mockResolvedValue({ members: [] }),
    fetchRoster: vi.fn().mockResolvedValue({ roster: [] }),
  };
}

/** Expand the shift's row so its signup panel renders. */
function expandShift() {
  const cell = screen.getAllByText("Breakfast").find((el) => el.closest("tbody"));
  if (!cell) throw new Error("shift row not rendered");
  fireEvent.click(cell);
}

describe("ShiftSpreadsheetView", () => {
  it("offers delete, remove and add-member controls when writable", () => {
    render(<ShiftSpreadsheetView shifts={shifts} {...handlers()} />);

    expect(screen.getByTitle("Delete shift")).toBeInTheDocument();
    expandShift();
    expect(screen.getByTitle("Remove")).toBeInTheDocument();
    expect(screen.getByText("+ Add Member")).toBeInTheDocument();
  });

  it("renders an archived event read-only: no mutation controls, even when handlers are passed", () => {
    const h = handlers();
    render(<ShiftSpreadsheetView shifts={shifts} readOnly {...h} />);

    expect(screen.queryByTitle("Delete shift")).not.toBeInTheDocument();
    expandShift();
    // "Ada" also shows in the row's assigned summary; the signup row is the one with her status.
    const signupRow = screen
      .getAllByText("Ada")
      .map((el) => el.closest("tr"))
      .find((row) => row?.textContent?.includes("confirmed"));
    if (!signupRow) throw new Error("signup row not rendered");
    expect(screen.queryByTitle("Remove")).not.toBeInTheDocument();
    expect(screen.queryByText("+ Add Member")).not.toBeInTheDocument();
    // The role is shown as text, not an editable select.
    expect(within(signupRow).queryByRole("combobox")).not.toBeInTheDocument();
    expect(within(signupRow).getByText("Volunteer")).toBeInTheDocument();
    for (const fn of [h.onRemoveSignup, h.onDeleteShift, h.onUpdateShift, h.onUpdateRole, h.onAssignMember]) {
      expect(fn).not.toHaveBeenCalled();
    }
  });
});
