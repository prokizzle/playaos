// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getOrgAuditTimelineMock, requireOrgAccessMock } = vi.hoisted(() => ({
  getOrgAuditTimelineMock: vi.fn(),
  requireOrgAccessMock: vi.fn(),
}));
vi.mock("./data", () => ({ getOrgAuditTimeline: getOrgAuditTimelineMock }));
vi.mock("@/lib/platform-auth", () => ({
  requirePlatformUser: vi.fn().mockResolvedValue({ id: "sub-1", email: "a@b.co", firstName: "A", lastName: "B" }),
  requireOrgAccess: (...a: unknown[]) => requireOrgAccessMock(...a),
}));

import OrgAuditPage from "./page";

describe("OrgAuditPage", () => {
  beforeEach(() => {
    getOrgAuditTimelineMock.mockReset();
    requireOrgAccessMock.mockReset();
    requireOrgAccessMock.mockResolvedValue({ id: "org-9", name: "Camp", slug: "camp" });
  });

  it("renders the AuditTimeline with loaded webhook + email events", async () => {
    getOrgAuditTimelineMock.mockResolvedValue({
      emailLogs: [
        {
          id: "e1",
          email_type: "member_approved",
          subject: "Welcome",
          sent_at: "2026-05-28T10:00:00.000Z",
          opened_at: null,
          clicked_at: null,
          user: { name: "Ada" },
        },
      ],
      webhookLogs: [
        {
          id: "w1",
          provider: "givebutter",
          event_type: "donation.created",
          processing_status: "processed",
          error_message: null,
          created_at: "2026-05-28T11:00:00.000Z",
        },
      ],
      nextCursor: null,
    });

    const ui = await OrgAuditPage({ params: Promise.resolve({ orgId: "org-9" }) });
    render(ui);

    expect(screen.getByText("Welcome")).toBeInTheDocument();
    expect(screen.getByText("donation.created")).toBeInTheDocument();
    // Read-only: no mutation controls.
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("renders the empty timeline when there are no events", async () => {
    getOrgAuditTimelineMock.mockResolvedValue({ emailLogs: [], webhookLogs: [], nextCursor: null });
    const ui = await OrgAuditPage({ params: Promise.resolve({ orgId: "org-9" }) });
    render(ui);
    expect(screen.getByText("No audit events recorded yet.")).toBeInTheDocument();
  });

  it("renders the not-found state when requireOrgAccess returns null", async () => {
    requireOrgAccessMock.mockResolvedValue(null);
    const ui = await OrgAuditPage({ params: Promise.resolve({ orgId: "org-9" }) });
    render(ui);
    expect(screen.getByText(/not found/i)).toBeInTheDocument();
    expect(getOrgAuditTimelineMock).not.toHaveBeenCalled();
  });
});
