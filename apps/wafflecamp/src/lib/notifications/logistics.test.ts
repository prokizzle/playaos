import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetAppUrl,
  mockSendEmail,
  mockSendPush,
  mockGetEmailSendProps,
  mockCreateServiceClient,
  mockLogError,
  mockLogInfo,
  mockLogWarning,
} = vi.hoisted(() => ({
  mockGetAppUrl: vi.fn(),
  mockSendEmail: vi.fn(),
  mockSendPush: vi.fn(),
  mockGetEmailSendProps: vi.fn(),
  mockCreateServiceClient: vi.fn(),
  mockLogError: vi.fn(),
  mockLogInfo: vi.fn(),
  mockLogWarning: vi.fn(),
}));

vi.mock("@/lib/app-url", () => ({
  getAppUrl: () => mockGetAppUrl(),
}));

vi.mock("@/lib/email/client", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

vi.mock("@/lib/notifications/push", () => ({
  sendPush: (...args: unknown[]) => mockSendPush(...args),
}));

vi.mock("@/lib/storyblok/email-content", () => ({
  getEmailSendProps: (...args: unknown[]) => mockGetEmailSendProps(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => mockCreateServiceClient(),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
  logInfo: (...args: unknown[]) => mockLogInfo(...args),
  logWarning: (...args: unknown[]) => mockLogWarning(...args),
}));

vi.mock("@/lib/email/templates/member-change-notification", () => ({
  MemberChangeNotificationEmail: (props: unknown) => ({ type: "mock-template", props }),
}));

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));

import { notifyAdminsOfMemberChange } from "./logistics";

const flushTasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

describe("notifyAdminsOfMemberChange", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAppUrl.mockReturnValue("https://wafflecamp.com");
    mockGetEmailSendProps.mockResolvedValue({
      subject: "Member changed profile",
      templateContent: { heading: "h" },
      baseContent: { footer: "f" },
    });
    mockSendEmail.mockResolvedValue({ success: true });
    mockSendPush.mockResolvedValue(undefined);
  });

  it("logs and exits when admin lookup fails", async () => {
    mockCreateServiceClient.mockReturnValue({
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            contains: vi.fn().mockResolvedValue({
              data: null,
              error: new Error("db failed"),
            }),
          }),
        }),
      }),
    });

    notifyAdminsOfMemberChange({
      memberName: "Waffle Camper",
      memberId: "member-1",
      changeType: "Profile",
      changeDetails: ["Updated name"],
    });
    await flushTasks();

    expect(mockLogError).toHaveBeenCalledWith(expect.any(Error), {
      action: "notifyAdminsOfMemberChange",
      extra: { changeType: "Profile" },
    });
  });

  it("logs info when no admins are opted in", async () => {
    mockCreateServiceClient.mockReturnValue({
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            contains: vi.fn().mockResolvedValue({
              data: [],
              error: null,
            }),
          }),
        }),
      }),
    });

    notifyAdminsOfMemberChange({
      memberName: "Waffle Camper",
      memberId: "member-2",
      changeType: "Shelter",
      changeDetails: ["Joined shelter"],
    });
    await flushTasks();

    expect(mockLogInfo).toHaveBeenCalledWith("No admins opted into logistics notifications", {
      action: "notifyAdminsOfMemberChange",
    });
  });

  it("sends emails and push notifications to opted-in admins", async () => {
    mockCreateServiceClient.mockReturnValue({
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            contains: vi.fn().mockResolvedValue({
              data: [
                { id: "admin-1", email: "admin1@example.com" },
                { id: "admin-2", email: "admin2@example.com" },
              ],
              error: null,
            }),
          }),
        }),
      }),
    });

    notifyAdminsOfMemberChange({
      memberName: "Waffle Camper",
      memberId: "member-3",
      changeType: "Profile",
      changeDetails: ["Updated phone", "Updated city"],
    });
    await flushTasks();

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "member_change_notification",
      {
        memberName: "Waffle Camper",
        changeType: "Profile",
        profileUrl: "https://wafflecamp.com/admin/members/member-3",
      },
      { defaultSubject: "Waffle Camper updated their profile" },
    );
    expect(mockSendEmail).toHaveBeenCalledTimes(2);
    expect(mockSendPush).toHaveBeenCalledWith({
      userIds: ["admin-1", "admin-2"],
      title: "Member Update",
      body: "Waffle Camper updated their profile",
      category: "member_logistics_notification",
    });
  });
});

describe("notifyAdminsOfMemberChange under PLAYAOS_BACKEND=playaos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    backendFlag.backend = "playaos";
  });

  afterEach(() => {
    backendFlag.backend = "legacy";
  });

  it("does not read legacy profiles or send, and logs a skip line", async () => {
    notifyAdminsOfMemberChange({
      memberName: "Waffle Camper",
      memberId: "member-1",
      changeType: "Profile",
      changeDetails: ["Updated name"],
    });
    await flushTasks();

    expect(mockCreateServiceClient).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockSendPush).not.toHaveBeenCalled();
    expect(mockLogWarning).toHaveBeenCalledWith(expect.stringContaining("PLAYAOS_BACKEND=playaos"), {
      action: "notifyAdminsOfMemberChange.skipped.playaosBackend",
      extra: { changeType: "Profile" },
    });
  });
});
