// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock("./actions", () => ({
  updateProfile: vi.fn(),
  updateProfileRole: vi.fn(),
  updateProfileStatus: vi.fn(),
  updateAdminRoles: vi.fn(),
  deleteProfile: vi.fn(),
}));
vi.mock("./import-actions", () => ({
  sendInviteToMember: vi.fn(),
  resendInviteToMember: vi.fn(),
}));

import { MembersMobileCard } from "./members-mobile-card";
import type { MemberRow } from "./use-members-query";

function makeMember(overrides: Partial<MemberRow> = {}): MemberRow {
  return {
    id: "m1",
    name: "Ada Lovelace",
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.com",
    phone: "555-0100",
    role: "member",
    status: "active",
    adminRoles: [],
    isAttendingThisYear: null,
    attendanceResponse: null,
    shelterWizardDone: null,
    shelterStatus: null,
    invitedAt: null,
    createdAt: null,
    ...overrides,
  };
}

describe("MembersMobileCard", () => {
  it("renders the member's name as a link to their detail page", () => {
    render(<MembersMobileCard member={makeMember()} roles={[]} statuses={[]} scopeToken={null} />);
    expect(screen.getByRole("link", { name: "Ada Lovelace" }).getAttribute("href")).toBe("/admin/members/m1");
  });

  it("carries the table's rendered scope into the detail link (#2352 review)", () => {
    render(<MembersMobileCard member={makeMember()} roles={[]} statuses={[]} scopeToken="annual:2031" />);
    expect(screen.getByRole("link", { name: "Ada Lovelace" }).getAttribute("href")).toBe(
      "/admin/members/m1?scope=annual%3A2031",
    );
  });

  it("shows the member's email", () => {
    render(<MembersMobileCard member={makeMember()} roles={[]} statuses={[]} scopeToken={null} />);
    // MemberActions also renders the email inside its (closed) edit dialog, always in the DOM.
    expect(screen.getAllByText("ada@example.com").length).toBeGreaterThanOrEqual(1);
  });

  it("shows role and status badges", () => {
    render(
      <MembersMobileCard
        member={makeMember({ role: "admin", status: "pending" })}
        roles={[]}
        statuses={[]}
        scopeToken={null}
      />,
    );
    expect(screen.getByText("Admin")).toBeTruthy();
    expect(screen.getByText("Pending")).toBeTruthy();
  });

  it("shows shelter status when set up", () => {
    render(
      <MembersMobileCard member={makeMember({ shelterStatus: "set_up" })} roles={[]} statuses={[]} scopeToken={null} />,
    );
    expect(screen.getByText("✓ Set up")).toBeTruthy();
  });
});
