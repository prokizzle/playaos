import type { MemberShiftView } from "@playaos/api-client";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MemberShiftOpportunityCard, MemberShiftSchedule } from "./member-shift-schedule";

function shift(id: string, date: string): MemberShiftView["shifts"][number] {
  return {
    signupId: id,
    shiftId: `shift-${id}`,
    shiftTypeName: id,
    shiftDate: date,
    startTime: "09:00:00",
    endTime: "13:00:00",
    status: "confirmed",
    coworkers: [],
  };
}
const view = (shifts: MemberShiftView["shifts"]): MemberShiftView => ({
  year: 2027,
  eventId: null,
  arrivalDate: "2027-08-20",
  departureDate: "2027-09-02",
  shifts,
});

describe("MemberShiftSchedule", () => {
  it("keeps today upcoming, orders dates and preserves supplied coworkers/status without mutating data", () => {
    const today = { ...shift("Today", "2027-08-25"), coworkers: ["Camp Friend"], status: "assigned" };
    const data = view([shift("Tomorrow", "2027-08-26"), shift("Yesterday", "2027-08-24"), today]);
    render(<MemberShiftSchedule data={data} today="2027-08-25" />);
    const upcoming = screen.getByRole("heading", { name: "Upcoming Shifts" }).closest("section");
    expect(upcoming).not.toBeNull();
    const rows = within(upcoming as HTMLElement).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Today");
    expect(rows[1]).toHaveTextContent("Tomorrow");
    expect(rows[0]).toHaveTextContent("Camp Friend");
    expect(rows[0]).toHaveTextContent("assigned");
    expect(screen.getByText("Yesterday")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(data.shifts.map((row) => row.signupId)).toEqual(["Tomorrow", "Yesterday", "Today"]);
  });

  it("renders ISO dates without timezone-induced previous-day labels and limits history to ten by default", () => {
    const data = view(
      Array.from({ length: 12 }, (_, index) => shift(`Past ${index}`, `2027-08-${String(index + 1).padStart(2, "0")}`)),
    );
    render(<MemberShiftSchedule data={data} today="2027-08-20" />);
    expect(screen.getAllByRole("listitem")).toHaveLength(10);
    expect(screen.queryByText("Past 0")).not.toBeInTheDocument();
    expect(screen.getByText("8/12/2027")).toBeInTheDocument();
  });

  it("supports explicit date formatters/actions and empty copy without inventing a signup control", () => {
    const { rerender } = render(
      <MemberShiftSchedule
        data={view([shift("Today", "2027-08-25")])}
        today="2027-08-25"
        formatDate={(date, section) => `${section}: ${date}`}
        renderShiftActions={() => <a href="/details">Details</a>}
      />,
    );
    expect(screen.getByText("upcoming: 2027-08-25")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Details" })).toBeInTheDocument();
    rerender(
      <MemberShiftSchedule
        data={view([])}
        today="2027-08-25"
        copy={{ emptySchedule: "Assignments not published yet" }}
      />,
    );
    expect(screen.getByText("Assignments not published yet")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("MemberShiftOpportunityCard", () => {
  const opportunity = { id: "shift", shiftDate: "2027-08-25", startTime: "09:00:00", endTime: null, shiftType: null };
  it("renders supplied capacity and action without deriving eligibility", () => {
    render(
      <MemberShiftOpportunityCard
        shift={opportunity}
        capacity={{ filled: 3, max: 5 }}
        action={<button type="button">Request place</button>}
        status={<p>Waiting for approval</p>}
      />,
    );
    expect(screen.getByText("3/5 slots filled")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("max", "5");
    expect(screen.getByRole("button", { name: "Request place" })).toBeInTheDocument();
    expect(screen.getByText("Waiting for approval")).toBeInTheDocument();
    expect(screen.getByText(/Wednesday, August 25/)).toBeInTheDocument();
  });
  it("does not fabricate capacity when the maximum is unknown", () => {
    render(<MemberShiftOpportunityCard shift={opportunity} capacity={{ filled: 3, max: null }} />);
    expect(screen.getByText("Capacity unavailable")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.queryByText(/3\//)).not.toBeInTheDocument();
  });
});
