import type { ReactNode } from "react";

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DuesPageTabs } from "./dues-page-tabs";

vi.mock("@playa-os/portal-ui/admin/dues-attendance-stats", () => ({
  DuesAttendanceStats: () => <div>attendance-stats</div>,
}));

vi.mock("@playa-os/portal-ui/admin/dues-engagement-funnel", () => ({
  DuesEngagementFunnel: () => <div>engagement-funnel</div>,
}));

vi.mock("@playa-os/portal-ui/admin/unpaid-members", () => ({
  UnpaidMembers: ({ members }: { members: { name: string }[] }) => (
    <div>unpaid:{members.map((m) => m.name).join(",")}</div>
  ),
}));

vi.mock("@playaos/ui-kit", () => ({
  StatCard: ({ label }: { label: string }) => <div>{label}</div>,
  Card: ({ title, children }: { title?: string; children?: ReactNode }) => (
    <div>
      {title}
      {children}
    </div>
  ),
}));

const baseProps = {
  totalCollected: 100,
  paidBaseDues: 1,
  totalMembers: 2,
  baseCollected: 50,
  paidRvDues: 0,
  totalRvOwners: 0,
  rvCollected: 0,
  donationCollected: 10,
  donorCount: 1,
  attendanceSegments: [],
  engagementFunnel: {
    totalMembers: 2,
    attending: 1,
    attendingPaidBase: 1,
    attendingRate: 50,
    attendingPaidRate: 100,
  },
  summary: [
    {
      year: 2026,
      duesType: "base_dues",
      displayName: "Base",
      tierPrice: "100",
      memberCount: 1,
      totalCollected: "100",
      paymentCount: 1,
    },
  ],
  membersByDuesType: {
    base_dues: [{ userId: "u1", name: "Ada", email: "ada@x.com", total: 100 }],
  },
  unpaidBase: [
    {
      user_id: "u2",
      name: "Bob",
      email: "bob@x.com",
      member_status: "active",
      total_paid: 0,
      balance: 0,
    },
  ],
  unpaidRv: [],
  paidBase: [
    {
      userId: "u1",
      name: "Ada",
      email: "ada@x.com",
      hasPaidRvDues: false,
      rvType: null,
      totalPaid: 100,
    },
  ],
  donors: [{ userId: "u1", name: "Ada", email: "ada@x.com", totalDonations: 10 }],
  rvMembers: [],
  actions: {
    sendNudge: vi.fn(),
    sendBulkNudge: vi.fn(),
  },
};

describe("DuesPageTabs", () => {
  it("switches tabs and filters unpaid members by search", () => {
    render(<DuesPageTabs {...baseProps} />);

    expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Total Collected")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Unpaid/ }));
    expect(screen.getByText("unpaid:Bob")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search members by name or email"), {
      target: { value: "zzz" },
    });
    expect(screen.getByText("unpaid:")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Paid/ }));
    expect(screen.getByLabelText("Search members by name or email")).toHaveValue("");
    expect(screen.getAllByText("Ada").length).toBeGreaterThan(0);
  });
});
