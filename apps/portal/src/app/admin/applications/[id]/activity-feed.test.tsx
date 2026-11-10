// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ActivityItem } from "../message-actions";
import { ActivityFeed } from "./activity-feed";

function auditItem(overrides: Partial<ActivityItem> = {}): ActivityItem {
  return {
    id: "log-1",
    type: "audit",
    timestamp: new Date().toISOString(),
    action: "interviewer_assigned",
    actor_name: "Admin One",
    details: {},
    ...overrides,
  };
}

describe("ActivityFeed — interviewer_assigned detail (PLA-93)", () => {
  it("shows an empty-state message with no items", () => {
    render(<ActivityFeed items={[]} />);
    expect(screen.getByText("No activity yet.")).toBeInTheDocument();
  });

  it("says the feed could not load instead of showing the empty state (playa-0i3qp.11.82)", () => {
    render(<ActivityFeed items={[]} loadError />);
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load activity. Refresh to try again.");
    expect(screen.queryByText("No activity yet.")).not.toBeInTheDocument();
  });

  it("renders a from → to reassignment line when there was a previous interviewer", () => {
    render(
      <ActivityFeed
        items={[
          auditItem({
            details: {
              interviewer_id: "new-id",
              interviewer_name: "New Interviewer",
              previous_interviewer_id: "old-id",
              previous_interviewer_name: "Old Interviewer",
            },
          }),
        ]}
      />,
    );

    expect(screen.getByText("Old Interviewer → New Interviewer")).toBeInTheDocument();
  });

  it("renders just the new interviewer's name on a first assignment (no previous)", () => {
    render(
      <ActivityFeed
        items={[
          auditItem({
            details: {
              interviewer_id: "new-id",
              interviewer_name: "New Interviewer",
              previous_interviewer_id: null,
              previous_interviewer_name: null,
            },
          }),
        ]}
      />,
    );

    expect(screen.getByText("New Interviewer")).toBeInTheDocument();
  });

  it("renders 'Unassigned' when the interviewer was removed", () => {
    render(
      <ActivityFeed
        items={[
          auditItem({
            details: {
              interviewer_id: null,
              interviewer_name: null,
              previous_interviewer_id: "old-id",
              previous_interviewer_name: "Old Interviewer",
            },
          }),
        ]}
      />,
    );

    expect(screen.getByText("Old Interviewer → Unassigned")).toBeInTheDocument();
  });

  it("shows 'Interviewer' (not 'Unassigned') for a legacy row with an id but no stored name (Copilot finding, PR #1830)", () => {
    render(
      <ActivityFeed
        items={[
          auditItem({
            details: {
              // Pre-PLA-93 audit rows only ever stored interviewer_id, no _name field.
              interviewer_id: "legacy-id",
            },
          }),
        ]}
      />,
    );

    expect(screen.getByText("Interviewer")).toBeInTheDocument();
    expect(screen.queryByText("Unassigned")).not.toBeInTheDocument();
  });
});
