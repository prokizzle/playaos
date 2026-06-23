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

  it("resets to the first page when filtering from a later page", () => {
    // 30 rows at pageSize 25: Ada is on page 1, the Crew rows spill onto page 2.
    const many: StrikeCrewRosterRow[] = [
      { id: "ada", name: "Ada Lovelace", email: "ada@example.com", role: "member", departureDate: "2026-09-03" },
      ...Array.from({ length: 29 }, (_, i) => ({
        id: `crew-${i}`,
        name: `Crew ${String(i).padStart(2, "0")}`,
        email: `crew${i}@example.com`,
        role: "member",
        departureDate: null,
      })),
    ];
    render(<StrikeCrewRosterTable rows={many} />);

    fireEvent.click(screen.getByRole("button", { name: "Go to next page" }));
    expect(screen.queryByText("Ada Lovelace")).not.toBeInTheDocument();

    // Filtering to a page-1 match must snap back to page 1, not strand us on an empty page 2.
    fireEvent.change(screen.getByLabelText("Filter strike-crew roster by name"), {
      target: { value: "Ada" },
    });
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
  });
});
