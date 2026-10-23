import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { QueueStatusPanel, type QueueStatusRow } from "./QueueStatusPanel";

const rows: QueueStatusRow[] = [
  {
    queue_name: "gb_webhook_replay",
    depth: 2,
    max_read_ct: 1,
    oldest_enqueued_at: "2026-06-05T12:00:00.000Z",
    archived_count: 3,
    latest_archived_at: "2026-06-05T13:00:00.000Z",
  },
  {
    queue_name: "gb_refund_apply",
    depth: 0,
    max_read_ct: 0,
    oldest_enqueued_at: null,
    archived_count: 0,
    latest_archived_at: null,
  },
];

describe("QueueStatusPanel", () => {
  it("renders queue depth and archive status", () => {
    render(<QueueStatusPanel rows={rows} />);

    expect(screen.getByText("Webhook replay")).toBeInTheDocument();
    expect(screen.getByText("Refund apply")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getAllByText("None")).toHaveLength(2);
  });

  it("shows RPC errors without hiding the table shell", () => {
    render(<QueueStatusPanel rows={[]} error="permission denied" />);

    expect(screen.getByText("Queue status unavailable: permission denied")).toBeInTheDocument();
    expect(screen.getByText("No queue status available")).toBeInTheDocument();
  });
});
