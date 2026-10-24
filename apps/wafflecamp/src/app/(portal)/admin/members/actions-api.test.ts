import { ApiClientError } from "@playaos/api-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  operation: vi.fn(),
  imports: vi.fn(),
  detail: vi.fn(),
  history: vi.fn(),
  admin: vi.fn(),
  service: vi.fn(),
}));
vi.mock("@/lib/playaos/request", () => ({ requirePlayaosAdmin: mocks.admin }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: mocks.service, createClient: vi.fn() }));
vi.mock("@/lib/analytics", () => ({
  EVENTS: {
    PROFILE_ROLE_UPDATED: "role",
    PROFILE_STATUS_UPDATED: "status",
    PROFILE_UPDATED_ADMIN: "profile",
    PROFILE_DELETED: "delete",
    USER_INVITED: "invite",
  },
  identifyFromDb: vi.fn(),
  track: vi.fn(),
}));
vi.mock("@/lib/cache", () => ({ invalidate: new Proxy({}, { get: () => vi.fn() }) }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logInfo: vi.fn(), logWarning: vi.fn() }));
vi.mock("@/lib/email/client", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/storyblok/email-content", () => ({ getEmailSendProps: vi.fn() }));

import { profileSchema } from "@/app/(portal)/member/profile/profile-form.schema";

import {
  adminCancelMeetingRsvp,
  adminRsvpToMeeting,
  adminSetBikeInterest,
  deleteProfile,
  getProfileById,
  getProfileEditHistory,
  inviteUser,
  updateAdminRoles,
  updateAttendanceResponse,
  updateProfileFull,
  updateProfileRole,
} from "./actions";
import { bulkCreateUsers, sendInviteToMember, sendWelcomeEmails, validateImportEmails } from "./import-actions";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("PLAYAOS_BACKEND__MEMBERS", "playaos");
  mocks.admin.mockResolvedValue({
    session: { getCurrentMember: async () => ({ id: "admin" }) },
    members: {
      adminOperation: mocks.operation,
      adminImportOperation: mocks.imports,
      adminDetail: mocks.detail,
      getSelfProfileYear: vi.fn().mockResolvedValue(2031),
      adminHistory: mocks.history,
    },
  });
  mocks.operation.mockResolvedValue({ success: true });
  mocks.imports.mockResolvedValue({ sent: 1, failed: 0 });
  mocks.service.mockImplementation(() => {
    throw new Error("Legacy DB reached");
  });
});
afterEach(() => vi.unstubAllEnvs());
describe("admin member API cutover", () => {
  it("routes grant and revoke operations to the server capability guard", async () => {
    expect(await updateProfileRole("target", "member")).toEqual({ success: true });
    expect(mocks.operation).toHaveBeenCalledWith({ action: "role", profileId: "target", role: "member" });
    expect(await updateAdminRoles("target", [])).toEqual({ success: true });
    expect(mocks.operation).toHaveBeenLastCalledWith({ action: "admin_roles", profileId: "target", adminRoles: [] });
    expect(mocks.service).not.toHaveBeenCalled();
  });
  it("surfaces denied privilege changes without retrying against legacy", async () => {
    mocks.operation.mockRejectedValue(new Error("Only super admins"));
    expect(await updateProfileRole("target", "admin")).toEqual({ error: "Only super admins" });
    expect(mocks.service).not.toHaveBeenCalled();
  });
  it("keeps attendance nullable and separate from full profile edits", async () => {
    expect((await updateAttendanceResponse("target", null)).success).toBe(true);
    expect(mocks.operation).toHaveBeenCalledWith(
      expect.objectContaining({ action: "attendance", profileId: "target", attendanceResponse: null }),
    );
    const data = profileSchema.parse({ first_name: "Ada", last_name: "Lovelace", attendance_response: "attending" });
    expect((await updateProfileFull("target", data)).success).toBe(true);
    expect(mocks.operation.mock.lastCall?.[0].campYear).not.toHaveProperty("attendanceResponse");
  });
  it("uses explicit target IDs for admin RSVP actions", async () => {
    expect((await adminRsvpToMeeting("target", "meeting", "date")).success).toBe(true);
    expect(mocks.operation).toHaveBeenLastCalledWith({
      action: "meeting_rsvp",
      profileId: "target",
      meetingId: "meeting",
      dateOptionId: "date",
    });
    await adminCancelMeetingRsvp("target", "meeting");
    expect(mocks.operation).toHaveBeenLastCalledWith({
      action: "meeting_cancel",
      profileId: "target",
      meetingId: "meeting",
    });
  });
  it("validates bike preference combinations before sending a mutation", async () => {
    expect((await adminSetBikeInterest("target", { wants_bike_rental: true })).success).toBe(false);
    expect(mocks.operation).not.toHaveBeenCalled();
  });
  it("deletes the camp profile through the API rather than deleting an auth account", async () => {
    expect(await deleteProfile("target")).toEqual({ success: true });
    expect(mocks.operation).toHaveBeenLastCalledWith({ action: "delete", profileId: "target" });
    expect(mocks.service).not.toHaveBeenCalled();
  });
  it("preserves invitation choices", async () => {
    const form = new FormData();
    for (const [key, value] of Object.entries({
      first_name: "Ada",
      last_name: "Lovelace",
      email: "ada@example.com",
      role: "member",
      status: "active",
      send_invite: "on",
      virgin_burner: "on",
    }))
      form.set(key, value);
    expect(await inviteUser(form)).toEqual({ success: true });
    expect(mocks.operation).toHaveBeenCalledWith(
      expect.objectContaining({ action: "invite", sendInvite: true, virginBurner: true, email: "ada@example.com" }),
    );
  });
  it("reads detail and history without legacy queries", async () => {
    mocks.detail.mockResolvedValue({ id: "target" });
    mocks.history.mockResolvedValue({ data: [{ id: "log" }] });
    expect(await getProfileById("target")).toEqual({ id: "target" });
    expect(mocks.detail).toHaveBeenCalledWith("target", 2031);
    expect(await getProfileEditHistory("target")).toEqual([{ id: "log", editorName: "Unknown" }]);
    expect(mocks.service).not.toHaveBeenCalled();
  });
  it("distinguishes unavailable member/history reads from absent records or empty history", async () => {
    mocks.detail.mockRejectedValue(new ApiClientError(503, "UNAVAILABLE", "Member read failed"));
    await expect(getProfileById("target")).rejects.toThrow("Member read failed");
    mocks.detail.mockRejectedValue(new ApiClientError(404, "NOT_FOUND", "Member not found"));
    expect(await getProfileById("target")).toBeNull();
    mocks.history.mockRejectedValue(new Error("History read failed"));
    await expect(getProfileEditHistory("target")).rejects.toThrow("History read failed");
    mocks.history.mockResolvedValue({ data: [] });
    expect(await getProfileEditHistory("target")).toEqual([]);
  });

  it("targets the backend camp year for detail attendance, profile travel and bike writes", async () => {
    expect((await updateAttendanceResponse("target", "attending")).success).toBe(true);
    expect(mocks.operation).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: "attendance",
        profileId: "target",
        year: 2031,
        attendanceResponse: "attending",
      }),
    );
    expect(
      (
        await updateProfileFull("target", {
          first_name: "Future",
          last_name: "Camper",
          arrival_date: "2031-08-25",
          container_item_count: 0,
        })
      ).success,
    ).toBe(true);
    expect(mocks.operation).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: "profile",
        profileId: "target",
        year: 2031,
        campYear: expect.objectContaining({ arrivalDate: "2031-08-25" }),
      }),
    );
    expect(await adminSetBikeInterest("target", { wants_bike_rental: false })).toMatchObject({
      success: true,
      data: { year: 2031 },
    });
    expect(mocks.operation).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: "bike_interest", profileId: "target", year: 2031, wantsBikeRental: false }),
    );
  });
  it("requires admin authorization before any mutation", async () => {
    mocks.admin.mockRejectedValue(new Error("Admin access required"));
    expect(await deleteProfile("target")).toEqual({ error: "Admin access required" });
    expect(mocks.operation).not.toHaveBeenCalled();
  });
});
describe("admin member import API cutover", () => {
  it("maps imported row identities from server results", async () => {
    const row = {
      first_name: "Ada",
      last_name: "Lovelace",
      name: "Ada Lovelace",
      email: "ada@example.com",
      role: "member",
      status: "active",
      attending_this_year: true,
    };
    mocks.imports.mockResolvedValue({
      created: 1,
      failed: 0,
      errors: [],
      createdRows: [{ index: 0, profileId: "new-profile" }],
    });
    expect(await bulkCreateUsers([row])).toMatchObject({
      success: true,
      data: { created: 1, createdRows: [{ row, userId: "new-profile" }] },
    });
    expect(mocks.imports).toHaveBeenCalledWith(
      expect.objectContaining({ action: "import", rows: [expect.objectContaining({ attendingThisYear: true })] }),
    );
  });
  it("sends only trusted profile IDs for welcome mail", async () => {
    await sendWelcomeEmails([
      {
        row: {
          first_name: "Ada",
          last_name: "Lovelace",
          name: "Ada",
          email: "untrusted@example.com",
          role: "member",
          status: "active",
        },
        userId: "target",
      },
    ]);
    expect(mocks.imports).toHaveBeenCalledWith({ action: "welcome", profileIds: ["target"] });
    await sendInviteToMember("target");
    expect(mocks.imports).toHaveBeenLastCalledWith({ action: "invite_existing", profileId: "target" });
  });
  it("validates duplicate emails within the server's organization", async () => {
    mocks.imports.mockResolvedValue({ duplicates: ["ada@example.com"] });
    expect(await validateImportEmails(["ada@example.com"])).toMatchObject({
      success: true,
      data: { duplicates: ["ada@example.com"] },
    });
    expect(mocks.service).not.toHaveBeenCalled();
  });
});
