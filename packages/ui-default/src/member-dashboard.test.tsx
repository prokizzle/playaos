import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { MemberDashboard, type MemberDashboardView, MemberProfileSummary } from "./member-dashboard";

function data(): MemberDashboardView {
  return {
    profile: { firstName: "Sam", name: "Sam Member", playaName: null, homeCity: "Austin", bio: null },
    yearsAttended: [2025, 2027, 2026],
    upcomingShiftCount: 0,
    importantDates: [{ id: "date", title: "Camp opens", date: "2027-08-01" }],
    pendingDocuments: [{ id: "agreement", name: "Agreement" }],
    upcomingMeetings: [
      {
        id: "meeting",
        title: "Orientation",
        earliestDate: "2027-08-02T01:00:00Z",
        isMandatory: true,
        hasRsvped: false,
      },
    ],
  };
}
it("presents host readiness and next action without inferring completion from profile or shift fields", () => {
  render(
    <MemberDashboard
      data={data()}
      links={{ shifts: "/work", documents: "/agreements" }}
      nextAction={<a href="/api-selected-step">Continue preparation</a>}
      readiness={{
        percent: 37,
        sections: [
          {
            id: "travel",
            title: "Travel",
            items: [
              { id: "complete", label: "Confirmed", status: "complete" },
              { id: "pending", label: "Awaiting placement", status: "pending" },
              {
                id: "missing",
                label: "Arrival details",
                status: "incomplete",
                href: "/travel",
                actionLabel: "Add travel",
              },
            ],
          },
        ],
      }}
    />,
  );
  expect(screen.getByRole("progressbar", { name: "Camp Readiness" })).toHaveAttribute("value", "37");
  expect(screen.getByText("Awaiting placement")).toBeTruthy();
  expect(screen.getByText(/Pending/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Continue preparation" })).toHaveAttribute("href", "/api-selected-step");
  expect(screen.getByRole("link", { name: "View shifts" })).toHaveAttribute("href", "/work");
  expect(
    within(screen.getByRole("region", { name: "Shifts" })).getByRole("heading", { level: 2, name: "Shifts" }),
  ).toBeTruthy();
});
it("keeps meeting instant formatting host-configured and date-only events on their calendar date", () => {
  const formatMeetingDate = vi.fn(() => "Aug 1 Pacific");
  render(<MemberDashboard data={data()} links={{ meetings: "/rsvp" }} formatMeetingDate={formatMeetingDate} />);
  expect(formatMeetingDate).toHaveBeenCalledWith("2027-08-02T01:00:00Z");
  expect(screen.getByText("Aug 1 Pacific")).toBeTruthy();
  expect(screen.getByText("Sun, Aug 1")).toHaveAttribute("datetime", "2027-08-01");
  expect(screen.getByText(/mandatory meeting/)).toBeTruthy();
});
it("omits disabled modules, complete checklists and empty meetings without showing an error", () => {
  const snapshot = { ...data(), importantDates: [], upcomingMeetings: [], pendingDocuments: [] };
  render(
    <MemberDashboard
      data={snapshot}
      links={{}}
      modules={{ profile: false, shifts: false }}
      gettingStarted={{ items: [{ id: "paid", label: "Dues paid", status: "complete" }] }}
      readiness={{ percent: 100, sections: [] }}
    />,
  );
  expect(screen.queryByRole("region", { name: "Your profile" })).toBeNull();
  expect(screen.queryByText("Upcoming Meetings")).toBeNull();
  expect(screen.queryByText("Getting Started")).toBeNull();
  expect(screen.queryByText("Camp Readiness")).toBeNull();
  expect(screen.getByText("No upcoming dates")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});
it("keeps loading and unavailable states distinct and exposes host retry", () => {
  const { rerender } = render(<MemberDashboard data={null} links={{}} loading />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading camp status");
  rerender(
    <MemberDashboard
      data={null}
      links={{}}
      error="Temporarily unavailable"
      retry={<a href="/retry">Retry status</a>}
    />,
  );
  expect(screen.getByRole("alert")).toHaveTextContent("Temporarily unavailable");
  expect(screen.getByRole("link", { name: "Retry status" })).toHaveAttribute("href", "/retry");
});
it("uses shared profile summary with host avatar, descending attendance and configurable placeholders", () => {
  render(
    <MemberProfileSummary
      profile={data().profile}
      yearsAttended={data().yearsAttended}
      href="/profile"
      avatar={<span>Host avatar</span>}
      copy={{ emptyBio: "Tell camp about yourself", attendanceLabel: "burns" }}
    />,
  );
  expect(screen.getByRole("link", { name: "Edit profile" })).toHaveAttribute("href", "/profile");
  expect(screen.getByText("Host avatar")).toBeTruthy();
  expect(screen.getByText("Tell camp about yourself")).toBeTruthy();
  const region = screen.getByRole("region", { name: "Your profile" });
  expect(
    within(region).getByText("2027").compareDocumentPosition(within(region).getByText("2025")) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});
it("preserves configured checklist order, optional suggestions and host slots", () => {
  render(
    <MemberDashboard
      data={data()}
      links={{}}
      header={<h1>Camp home</h1>}
      afterGettingStarted={<p>Photo module</p>}
      footer={<p>Dietary module</p>}
      gettingStarted={{
        title: "Prepare",
        items: [
          { id: "last", label: "Host selected first", status: "incomplete" },
          { id: "first", label: "Host selected second", status: "complete" },
        ],
        suggestions: [
          {
            id: "community",
            label: "Community",
            status: "incomplete",
            href: "https://camp.example/chat",
            external: true,
            actionLabel: "Join",
          },
        ],
      }}
    />,
  );
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Camp home");
  const items = within(screen.getByRole("region", { name: "Prepare" })).getAllByRole("listitem");
  expect(items[0]).toHaveTextContent("Host selected first");
  expect(screen.getByRole("link", { name: "Join" })).toHaveAttribute("target", "_blank");
  const suggestion = screen.getByRole("link", { name: "Join" }).closest("li");
  expect(suggestion).not.toHaveTextContent("Incomplete");
  expect(suggestion?.querySelector("svg")).toBeNull();
  expect(items[0]).toHaveTextContent("Incomplete");
  expect(items[0].querySelector("svg")).not.toBeNull();
  expect(screen.getByText("Photo module")).toBeTruthy();
  expect(screen.getByText("Dietary module")).toBeTruthy();
});
