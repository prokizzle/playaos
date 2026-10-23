import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AdminStats } from "./admin-stats";

const stats = {
  year: 2026,
  totalHeadcount: 184,
  memberCount: 178,
  adminCount: 6,
  pendingApplications: 2,
  totalCollected: 12345,
  unpaidMembers: 10,
  unpaidAttending: 7,
  confirmedAttending: 137,
  documentCompletion: 88,
  upcomingShifts: 4,
};

describe("AdminStats", () => {
  it("leads the headcount tile with the current year's attending count", () => {
    render(<AdminStats stats={stats} />);

    expect(screen.getByText("Headcount")).toBeInTheDocument();
    expect(screen.getByText("2026 · attending")).toBeInTheDocument();
    expect(screen.getByText("137")).toBeInTheDocument();
    expect(screen.getByText("of 184 in system")).toBeInTheDocument();
    expect(screen.getByText("178 members · 6 admins")).toBeInTheDocument();
  });

  it("keeps the collected tile scoped to attending unpaid members", () => {
    render(<AdminStats stats={stats} />);

    expect(screen.getByText("7 unpaid of 137 attending")).toBeInTheDocument();
  });
});
