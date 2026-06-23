import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { type BuildWeekRosterRow, BuildWeekRosterTable } from "./build-week-roster-table";

const rows: BuildWeekRosterRow[] = [
  { id: "1", name: "Ada Lovelace", email: "ada@example.com", role: "member", buildArrivalDate: "2026-08-20" },
  { id: "2", name: "Grace Hopper", email: "grace@example.com", role: "admin", buildArrivalDate: null },
];

describe("BuildWeekRosterTable", () => {
  it("renders a row per build-week member", () => {
    render(<BuildWeekRosterTable rows={rows} />);
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("grace@example.com")).toBeInTheDocument();
  });

  it("shows the empty state when no members are confirmed for build week", () => {
    render(<BuildWeekRosterTable rows={[]} />);
    expect(screen.getByText("No results.")).toBeInTheDocument();
  });

  it("renders an em dash for a member with no build-arrival date", () => {
    render(<BuildWeekRosterTable rows={[rows[1]]} />);
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  it("filters the roster by name", () => {
    render(<BuildWeekRosterTable rows={rows} />);
    fireEvent.change(screen.getByLabelText("Filter build-week roster by name"), {
      target: { value: "Ada" },
    });
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.queryByText("Grace Hopper")).not.toBeInTheDocument();
  });

  it("resets to the first page when filtering from a later page", () => {
    // 30 rows at pageSize 25: Ada is on page 1, the Crew rows spill onto page 2.
    const many: BuildWeekRosterRow[] = [
      { id: "ada", name: "Ada Lovelace", email: "ada@example.com", role: "member", buildArrivalDate: "2026-08-20" },
      ...Array.from({ length: 29 }, (_, i) => ({
        id: `crew-${i}`,
        name: `Crew ${String(i).padStart(2, "0")}`,
        email: `crew${i}@example.com`,
        role: "member",
        buildArrivalDate: null,
      })),
    ];
    render(<BuildWeekRosterTable rows={many} />);

    fireEvent.click(screen.getByRole("button", { name: "Go to next page" }));
    expect(screen.queryByText("Ada Lovelace")).not.toBeInTheDocument();

    // Filtering to a page-1 match must snap back to page 1, not strand us on an empty page 2.
    fireEvent.change(screen.getByLabelText("Filter build-week roster by name"), {
      target: { value: "Ada" },
    });
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
  });
});
