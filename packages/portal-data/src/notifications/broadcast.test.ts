import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockInsertValues } = vi.hoisted(() => ({
  mockInsertValues: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    insert: vi.fn().mockReturnValue({ values: mockInsertValues }),
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  notificationLog: Symbol("notificationLog"),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logWarning: vi.fn(),
}));

import { dbAdmin } from "@playa-os/db/client";
import { logWarning } from "@playa-os/portal-infra/errors/logger";

import { broadcastNotification, getBroadcastRole, getLinkForCategory } from "./broadcast";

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

describe("broadcastNotification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("inserts a notification_log row when orgId is provided", async () => {
    await broadcastNotification({
      role: "admin",
      title: "New Application",
      body: "Someone applied",
      category: "application_received",
      link: "/admin/applications",
      orgId: "org-1",
    });

    expect(dbAdmin.insert).toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "New Application",
        body: "Someone applied",
        category: "application_received",
        orgId: "org-1",
        status: "sent",
      }),
    );
  });

  it("returns without inserting when orgId is missing", async () => {
    await broadcastNotification({
      role: "member",
      title: "Hello",
      body: "World",
      category: "some_category",
    });

    expect(dbAdmin.insert).not.toHaveBeenCalled();
  });

  it("does not throw when DB insert fails, logs a warning instead", async () => {
    mockInsertValues.mockRejectedValueOnce(new Error("DB error"));

    await expect(
      broadcastNotification({
        role: "admin",
        title: "Fail",
        body: "body",
        category: "admin_broadcast",
        orgId: "org-1",
      }),
    ).resolves.toBeUndefined();

    expect(logWarning).toHaveBeenCalledWith(
      "broadcastNotification failed",
      expect.objectContaining({
        action: "broadcastNotification",
        extra: expect.objectContaining({
          error: expect.objectContaining({ name: "Error", message: "DB error", stack: expect.any(String) }),
        }),
      }),
    );
  });
});
