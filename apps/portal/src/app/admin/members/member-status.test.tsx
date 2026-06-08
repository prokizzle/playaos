import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  ASSIGNABLE_STATUSES,
  getRoleColor,
  getRoleLabel,
  getStatusColor,
  getStatusLabel,
  RoleBadge,
  StatusBadge,
} from "./member-status";

describe("getStatusLabel", () => {
  it("returns 'Active' for both 'active' and 'approved'", () => {
    expect(getStatusLabel("active")).toBe("Active");
    expect(getStatusLabel("approved")).toBe("Active");
  });

  it("returns human-readable labels for snake_case statuses", () => {
    expect(getStatusLabel("invite_sent")).toBe("Vibe Check Invite Sent");
    expect(getStatusLabel("interview_scheduled")).toBe("Vibe Check Scheduled");
  });

  it("returns capitalized fallback for unknown statuses", () => {
    expect(getStatusLabel("some_new_status")).toBe("Some New Status");
  });

  it("returns correct labels for all common statuses", () => {
    expect(getStatusLabel("pending")).toBe("Pending");
    expect(getStatusLabel("registered")).toBe("Registered");
    expect(getStatusLabel("rejected")).toBe("Rejected");
    expect(getStatusLabel("inactive")).toBe("Inactive");
    expect(getStatusLabel("waitlisted")).toBe("Waitlisted");
    expect(getStatusLabel("interviewed")).toBe("Vibe Check Complete");
  });
});

describe("getStatusColor", () => {
  it("returns badge-success for active and approved", () => {
    expect(getStatusColor("active")).toBe("badge-success");
    expect(getStatusColor("approved")).toBe("badge-success");
  });

  it("returns badge-ghost for unknown statuses", () => {
    expect(getStatusColor("unknown")).toBe("badge-ghost");
  });
});

describe("getRoleLabel", () => {
  it("returns human-readable role labels", () => {
    expect(getRoleLabel("super_admin")).toBe("Super Admin");
    expect(getRoleLabel("admin")).toBe("Admin");
    expect(getRoleLabel("member")).toBe("Member");
    expect(getRoleLabel("applicant")).toBe("Applicant");
  });

  it("returns capitalized fallback for unknown roles", () => {
    expect(getRoleLabel("camp_lead")).toBe("Camp Lead");
  });
});

describe("getRoleColor", () => {
  it("returns badge-error for admin roles", () => {
    expect(getRoleColor("admin")).toBe("badge-error");
    expect(getRoleColor("super_admin")).toBe("badge-error");
  });

  it("returns badge-ghost for unknown roles", () => {
    expect(getRoleColor("unknown")).toBe("badge-ghost");
  });
});

describe("ASSIGNABLE_STATUSES", () => {
  it("includes active, pending, registered, rejected, inactive (approved excluded — same display label)", () => {
    expect(ASSIGNABLE_STATUSES).toEqual(["active", "pending", "registered", "rejected", "inactive"]);
  });
});

describe("StatusBadge", () => {
  it("renders the correct label and badge class", () => {
    render(<StatusBadge status="approved" />);
    const badge = screen.getByText("Active");
    expect(badge.className).toContain("badge-success");
  });

  it("renders pending with warning style", () => {
    render(<StatusBadge status="pending" />);
    const badge = screen.getByText("Pending");
    expect(badge.className).toContain("badge-warning");
  });
});

describe("RoleBadge", () => {
  it("renders the correct label and badge class", () => {
    // biome-ignore lint/a11y/useValidAriaRole: role is a component prop, not an ARIA role
    render(<RoleBadge role="super_admin" />);
    const badge = screen.getByText("Super Admin");
    expect(badge.className).toContain("badge-error");
  });
});
