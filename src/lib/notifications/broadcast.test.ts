import { describe, expect, it } from "vitest";

import { getBroadcastRole, getLinkForCategory } from "./broadcast";

describe("getBroadcastRole", () => {
  it("returns explicit role when provided", () => {
    expect(getBroadcastRole("application_received", "admin")).toBe("admin");
    expect(getBroadcastRole("application_received", "member")).toBe("member");
  });

  it("returns 'admin' for admin-facing categories", () => {
    expect(getBroadcastRole("application_received")).toBe("admin");
    expect(getBroadcastRole("new_applicant_notification")).toBe("admin");
    expect(getBroadcastRole("member_logistics_notification")).toBe("admin");
    expect(getBroadcastRole("interviewer_assigned")).toBe("admin");
    expect(getBroadcastRole("interview_notification")).toBe("admin");
    expect(getBroadcastRole("interview_cancellation_notification")).toBe("admin");
    expect(getBroadcastRole("admin_broadcast")).toBe("admin");
    expect(getBroadcastRole("payment_confirmation")).toBe("admin");
  });

  it("returns null for member-facing categories (no broadcast)", () => {
    expect(getBroadcastRole("application_approved")).toBeNull();
    expect(getBroadcastRole("application_rejected")).toBeNull();
    expect(getBroadcastRole("interview_invite")).toBeNull();
    expect(getBroadcastRole("shift_reminder")).toBeNull();
    expect(getBroadcastRole("payment_reminder")).toBeNull();
  });

  it("returns null for unknown categories", () => {
    expect(getBroadcastRole("unknown_category")).toBeNull();
  });
});

describe("getLinkForCategory", () => {
  it("returns the correct link for known categories", () => {
    expect(getLinkForCategory("application_received")).toBe("/admin/applications");
    expect(getLinkForCategory("payment_confirmation")).toBe("/admin/payments");
    expect(getLinkForCategory("admin_broadcast")).toBe("/admin/dashboard");
  });

  it("returns undefined for unknown categories", () => {
    expect(getLinkForCategory("unknown")).toBeUndefined();
  });
});
