import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { AdminActivityFeed } from "./admin-activity-feed";

it("distinguishes loading and read failure from empty activity", () => {
  const { rerender } = render(<AdminActivityFeed entries={[]} loading />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading activity");
  expect(screen.queryByText("No activity yet.")).toBeNull();
  rerender(<AdminActivityFeed entries={[]} error="Activity unavailable" />);
  expect(screen.getByRole("alert")).toHaveTextContent("Activity unavailable");
  expect(screen.queryByText("No activity yet.")).toBeNull();
  rerender(<AdminActivityFeed entries={[]} />);
  expect(screen.getByText("No activity yet.")).toBeVisible();
});
it("preserves host order and unknown event/date evidence without formatting invalid timestamps", () => {
  render(
    <AdminActivityFeed
      entries={[
        { id: "future", label: "future_action", timestamp: "not-a-date", actor: "By: Administrator" },
        { id: "null", label: "", timestamp: null },
        { id: "valid", label: "Approved", timestamp: "2027-01-01T00:00:00Z" },
      ]}
      formatDate={() => "Formatted date"}
    />,
  );
  expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("future_action");
  expect(screen.getByText("not-a-date")).toBeVisible();
  expect(screen.getByText("Unknown date")).toBeVisible();
  expect(screen.getByText("Unknown activity")).toBeVisible();
  expect(screen.getByText("Formatted date").closest("time")).toHaveAttribute("dateTime", "2027-01-01T00:00:00Z");
});
it("renders typed host detail slots and message content as text", () => {
  render(
    <AdminActivityFeed
      entries={[
        {
          id: "message",
          label: "Reply received",
          timestamp: null,
          subject: "<script>unsafe</script>",
          body: "Applicant response",
        },
      ]}
      renderDetails={(entry) => <p>Detail for {entry.id}</p>}
    />,
  );
  expect(screen.getByText("<script>unsafe</script>")).toBeVisible();
  expect(screen.getByText("Applicant response")).toBeVisible();
  expect(screen.getByText("Detail for message")).toBeVisible();
});
