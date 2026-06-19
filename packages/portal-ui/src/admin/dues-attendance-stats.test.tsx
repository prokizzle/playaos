import type { AttendanceSegment } from "@playa-os/portal-data/queries/dues-attendance-segments";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DuesAttendanceStats } from "./dues-attendance-stats";

const segments: AttendanceSegment[] = [
  { key: "attending", label: "Attending", memberCount: 10, paidBaseDues: 8, totalCollected: 4000, paymentRate: 80 },
  { key: "undecided", label: "Undecided", memberCount: 3, paidBaseDues: 1, totalCollected: 500, paymentRate: 33 },
  { key: "no_response", label: "No Response", memberCount: 5, paidBaseDues: 0, totalCollected: 0, paymentRate: 0 },
  {
    key: "not_attending",
    label: "Not Attending",
    memberCount: 2,
    paidBaseDues: 0,
    totalCollected: 0,
    paymentRate: 0,
  },
];

describe("DuesAttendanceStats", () => {
  it("renders a labelled card per segment", () => {
    render(<DuesAttendanceStats segments={segments} />);
    for (const label of ["Attending", "Undecided", "No Response", "Not Attending"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it("shows member counts and the paid/rate/collected sub-line", () => {
    render(<DuesAttendanceStats segments={segments} />);
    expect(screen.getByText("10")).toBeInTheDocument();
    expect(screen.getByText(`8 paid base (80%) · $${(4000).toLocaleString()}`)).toBeInTheDocument();
  });
});
