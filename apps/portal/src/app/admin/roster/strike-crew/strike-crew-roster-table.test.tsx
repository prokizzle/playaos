import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { type StrikeCrewRosterRow, StrikeCrewRosterTable } from "./strike-crew-roster-table";

const rows: StrikeCrewRosterRow[] = [
  { id: "1", name: "Ada Lovelace", email: "ada@example.com", role: "member", departureDate: "2026-09-03" },
  { id: "2", name: "Grace Hopper", email: "grace@example.com", role: "admin", departureDate: null },
];

describe("StrikeCrewRosterTable", () => {
  it("renders a row per strike-crew member", () => {
    render(<StrikeCrewRosterTable rows={rows} />);
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("grace@example.com")).toBeInTheDocument();
  });

  it("shows the empty state when no members are on strike crew", () => {
    render(<StrikeCrewRosterTable rows={[]} />);
    expect(screen.getByText("No results.")).toBeInTheDocument();
  });

  it("renders an em dash for a member with no departure date", () => {
    render(<StrikeCrewRosterTable rows={[rows[1]]} />);
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  it("filters the roster by name", () => {
    render(<StrikeCrewRosterTable rows={rows} />);
    fireEvent.change(screen.getByLabelText("Filter strike-crew roster by name"), {
      target: { value: "Ada" },
    });
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.queryByText("Grace Hopper")).not.toBeInTheDocument();
  });
});
