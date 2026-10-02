import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Tier 2 coverage (PLA-211): meetings delegate to the portal-data core, so the
 * action's own job is validation + result mapping + cache invalidation. The core
 * is stubbed.
 */

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockCreateMeetingRecord: vi.fn(),
  mockDeactivateMeeting: vi.fn(),
  mockTrack: vi.fn().mockResolvedValue(undefined),
  mockAdminMeetings: vi.fn(),
  mockMemberMeetings: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@playa-os/portal-data/meetings", () => ({
  createMeeting: h.mockCreateMeetingRecord,
  deactivateMeeting: h.mockDeactivateMeeting,
}));
vi.mock("@playa-os/portal-data/analytics", () => ({
  track: h.mockTrack,
  EVENTS: new Proxy({}, { get: (_t, k) => String(k) }),
}));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminMeetings: h.mockAdminMeetings, memberMeetings: h.mockMemberMeetings },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { createMeeting, deleteMeeting } from "./actions";

function form(overrides: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.set("title", overrides.title ?? "All-hands");
  fd.set("date_options", overrides.date_options ?? JSON.stringify([{ starts_at: "2026-08-20T18:00:00Z" }]));
  fd.set("target_group", overrides.target_group ?? "all_members");
  if (overrides.is_mandatory === "on") fd.set("is_mandatory", "on");
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
  h.mockCreateMeetingRecord.mockResolvedValue({ ok: true, value: { id: "m-1" } });
  h.mockDeactivateMeeting.mockResolvedValue({ ok: true });
});

describe("createMeeting", () => {
  it("maps the form into the core and invalidates both caches", async () => {
    const result = await createMeeting(form({ is_mandatory: "on" }));

    expect(result.success).toBe(true);
    const call = h.mockCreateMeetingRecord.mock.calls[0][0] as {
      orgId: string;
      profileId: string;
      data: { isMandatory: boolean };
    };
    expect(call.orgId).toBe("org-1");
    expect(call.profileId).toBe("admin-1");
    expect(call.data.isMandatory).toBe(true);
    expect(h.mockAdminMeetings).toHaveBeenCalledOnce();
    expect(h.mockMemberMeetings).toHaveBeenCalledOnce();
  });

  it("rejects invalid date_options JSON with VALIDATION", async () => {
    const result = await createMeeting(form({ date_options: "not json" }));

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(h.mockCreateMeetingRecord).not.toHaveBeenCalled();
  });

  it("rejects an unknown target group with VALIDATION", async () => {
    const result = await createMeeting(form({ target_group: "everyone" }));

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(h.mockCreateMeetingRecord).not.toHaveBeenCalled();
  });

  it("maps a core conflict to CONFLICT", async () => {
    h.mockCreateMeetingRecord.mockResolvedValue({ ok: false, code: "conflict", error: "Overlaps another meeting" });

    const result = await createMeeting(form());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("CONFLICT");
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    const result = await createMeeting(form());
    expect(result.success).toBe(false);
    expect(h.mockCreateMeetingRecord).not.toHaveBeenCalled();
  });
});

describe("deleteMeeting", () => {
  it("deactivates and invalidates both caches", async () => {
    const result = await deleteMeeting("m-1");

    expect(result.success).toBe(true);
    expect(h.mockDeactivateMeeting).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1", meetingId: "m-1" }));
    expect(h.mockAdminMeetings).toHaveBeenCalledOnce();
    expect(h.mockMemberMeetings).toHaveBeenCalledOnce();
  });

  it("maps a missing/foreign meeting to NOT_FOUND", async () => {
    h.mockDeactivateMeeting.mockResolvedValue({ ok: false, error: "not found" });

    const result = await deleteMeeting("foreign");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
  });
});
