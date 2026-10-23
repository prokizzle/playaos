import type React from "react";

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode; [key: string]: unknown }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { ApplicationKanban } from "./application-kanban";

const baseProfile = {
  id: "p1",
  name: "Alice Applicant",
  email: "alice@example.com",
};

describe("ApplicationKanban", () => {
  it("renders the Application Started column as the first column", () => {
    render(
      <ApplicationKanban
        applications={[
          {
            id: "a1",
            status: "draft",
            burning_man_before: null,
            assigned_interviewer_id: null,
            created_at: new Date().toISOString(),
            profile: baseProfile,
          },
        ]}
        actions={{ sendInterviewInvite: vi.fn() }}
      />,
    );
    const headings = screen.getAllByRole("heading", { level: 3 });
    expect(headings[0]).toHaveTextContent("Application Started");
    expect(screen.getByText("Alice Applicant")).toBeInTheDocument();
  });

  it("renames the pending column to Application Submitted", () => {
    render(<ApplicationKanban applications={[]} actions={{ sendInterviewInvite: vi.fn() }} />);
    expect(screen.getByRole("heading", { level: 3, name: "Application Submitted" })).toBeInTheDocument();
  });

  it("does not show an Invite button on draft cards", () => {
    render(
      <ApplicationKanban
        applications={[
          {
            id: "a1",
            status: "draft",
            burning_man_before: null,
            assigned_interviewer_id: null,
            created_at: new Date().toISOString(),
            profile: baseProfile,
          },
        ]}
        actions={{ sendInterviewInvite: vi.fn() }}
      />,
    );
    expect(screen.queryByRole("button", { name: /invite/i })).not.toBeInTheDocument();
  });
});
