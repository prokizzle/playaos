import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AuditTimeline } from "./audit-timeline.js";

describe("AuditTimeline (ui-kit)", () => {
  it("renders the empty state when both sources are empty", () => {
    render(<AuditTimeline emailLogs={[]} webhookLogs={[]} />);
    expect(screen.getByText("No audit events recorded yet.")).toBeInTheDocument();
  });

  it("renders an email event with its subject and recipient", () => {
    render(
      <AuditTimeline
        emailLogs={[
          {
            id: "e1",
            email_type: "member_approved",
            subject: "You're approved",
            sent_at: "2026-05-28T10:00:00.000Z",
            opened_at: "2026-05-28T10:05:00.000Z",
            clicked_at: null,
            user: { name: "Ada Lovelace" },
          },
        ]}
        webhookLogs={[]}
      />,
    );
    expect(screen.getByText("You're approved")).toBeInTheDocument();
    expect(screen.getByText("member_approved")).toBeInTheDocument();
    expect(screen.getByText("Opened")).toBeInTheDocument();
    expect(screen.getByText("To: Ada Lovelace")).toBeInTheDocument();
  });

  it("renders a webhook event with provider, status, and error", () => {
    render(
      <AuditTimeline
        emailLogs={[]}
        webhookLogs={[
          {
            id: "w1",
            provider: "givebutter",
            event_type: "donation.created",
            processing_status: "failed",
            error_message: "boom",
            created_at: "2026-05-28T11:00:00.000Z",
          },
        ]}
      />,
    );
    expect(screen.getByText("donation.created")).toBeInTheDocument();
    expect(screen.getByText("givebutter")).toBeInTheDocument();
    expect(screen.getByText("failed")).toBeInTheDocument();
    expect(screen.getByText("boom")).toBeInTheDocument();
  });

  it("sorts newest-first across both sources and honors limit", () => {
    render(
      <AuditTimeline
        limit={1}
        emailLogs={[
          {
            id: "old",
            email_type: "x",
            subject: "older email",
            sent_at: "2026-05-28T09:00:00.000Z",
            opened_at: null,
            clicked_at: null,
            user: null,
          },
        ]}
        webhookLogs={[
          {
            id: "new",
            provider: "stripe",
            event_type: "newer.webhook",
            processing_status: "processed",
            error_message: null,
            created_at: "2026-05-28T12:00:00.000Z",
          },
        ]}
      />,
    );
    expect(screen.getByText("newer.webhook")).toBeInTheDocument();
    expect(screen.queryByText("older email")).not.toBeInTheDocument();
  });
});
