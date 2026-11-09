import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  PROFILE_ID,
  INTERVIEWER_ROW_ID,
  applicationsTable,
  profilesTable,
  interviewBookingsTable,
  mockApplicationUpdates,
  mockProfileUpdates,
  mockTx,
} = vi.hoisted(() => {
  const PROFILE_ID = "profile-id-for-interviewer";
  const INTERVIEWER_ROW_ID = "interviewer-row-id";
  const applicationsTable = Symbol("applications");
  const profilesTable = Symbol("profiles");
  const interviewBookingsTable = Symbol("interview_bookings");
  const mockApplicationUpdates: unknown[] = [];
  const mockProfileUpdates: unknown[] = [];

  const mockTx = {
    execute: vi.fn().mockResolvedValue(undefined),
    select: vi.fn(() => ({
      from: vi.fn(() => ({ where: vi.fn().mockResolvedValue([{ status: "invite_sent" }]) })),
    })),
    query: {
      interviewBookings: {
        findFirst: vi.fn().mockResolvedValue(undefined),
      },
    },
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([
          {
            id: "booking-1",
            startsAt: "2026-08-20T15:00:00.000Z",
            endsAt: "2026-08-20T15:30:00.000Z",
          },
        ]),
      }),
    }),
    update: vi.fn().mockImplementation((table: symbol) => ({
      set: (values: unknown) => {
        if (table === applicationsTable) mockApplicationUpdates.push(values);
        if (table === profilesTable) mockProfileUpdates.push(values);
        return {
          where: vi.fn().mockResolvedValue(undefined),
        };
      },
    })),
  };

  return {
    PROFILE_ID,
    INTERVIEWER_ROW_ID,
    applicationsTable,
    profilesTable,
    interviewBookingsTable,
    mockApplicationUpdates,
    mockProfileUpdates,
    mockTx,
  };
});

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        leftJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([
            {
              id: INTERVIEWER_ROW_ID,
              userId: PROFILE_ID,
              googleCalendarId: null,
              profileName: "Interviewer Name",
              profileEmail: null,
            },
          ]),
        }),
      }),
    }),
    query: {
      applications: {
        findFirst: vi.fn().mockResolvedValue({ id: "app-1", userId: "applicant-profile" }),
      },
    },
    transaction: vi.fn(async (fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx)),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    }),
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  applications: applicationsTable,
  interviewBookings: interviewBookingsTable,
  interviewers: Symbol("interviewers"),
  profiles: profilesTable,
}));

vi.mock("../config/org-branding", () => ({
  getOrgName: vi.fn().mockResolvedValue("Test Camp"),
}));

vi.mock("../email/client", () => ({
  sendEmail: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock("../email/email-content", () => ({
  getEmailSendProps: vi.fn().mockResolvedValue({
    subject: "Subject",
    templateContent: {},
    baseContent: {},
  }),
}));

vi.mock("../email/templates/interview-confirmation", () => ({
  InterviewConfirmationEmail: vi.fn().mockReturnValue(null),
}));

vi.mock("../notifications/push", () => ({
  sendPush: vi.fn().mockResolvedValue(undefined),
  pushNoop: vi.fn(),
}));

vi.mock("../google/tokens", () => ({
  getValidGoogleAccessToken: vi.fn(),
}));

vi.mock("../google/calendar", () => ({
  createCalendarEvent: vi.fn(),
  cancelCalendarEvent: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

// The org, profile and application locks run against real rows in the RLS run; here they echo the
// applicant the booking passed first.
const lock = vi.hoisted(() => ({
  lockApplicationProfiles: vi.fn(
    async (_tx: unknown, _orgId: string, _applicationId: string, ids: readonly (string | null | undefined)[]) => {
      const present = ids.filter((id): id is string => typeof id === "string");
      return { userId: present[0], eventId: null, profiles: new Set(present) };
    },
  ),
}));
vi.mock("../applications/profile-write-lock", () => lock);

vi.mock("../contracts/application-profile-sync", () => ({
  assertApplicationProfileSync: vi.fn(),
}));

import { InterviewConfirmationEmail } from "../email/templates/interview-confirmation";
import { createInterviewBooking } from "./booking";

describe("createInterviewBooking", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApplicationUpdates.length = 0;
    mockProfileUpdates.length = 0;
  });

  it("passes org-scoped campName into InterviewConfirmationEmail (PLA-1101)", async () => {
    await createInterviewBooking({
      applicationId: "app-1",
      orgId: "org-1",
      bookingLinkId: "link-1",
      interviewerId: INTERVIEWER_ROW_ID,
      candidateName: "Applicant",
      candidateEmail: "applicant@example.com",
      candidateTimezone: "America/Los_Angeles",
      startsAt: new Date("2026-08-20T15:00:00.000Z"),
      endsAt: new Date("2026-08-20T15:30:00.000Z"),
    });

    expect(InterviewConfirmationEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        campName: "Test Camp",
      }),
    );
  });

  it("writes assignedInterviewerId as the interviewer's profile id, not interviewers.id (PLA-479)", async () => {
    const result = await createInterviewBooking({
      applicationId: "app-1",
      orgId: "org-1",
      bookingLinkId: "link-1",
      interviewerId: INTERVIEWER_ROW_ID,
      candidateName: "Applicant",
      candidateEmail: "applicant@example.com",
      candidateTimezone: "America/Los_Angeles",
      startsAt: new Date("2026-08-20T15:00:00.000Z"),
      endsAt: new Date("2026-08-20T15:30:00.000Z"),
    });

    expect(result.success).toBe(true);
    expect(mockApplicationUpdates).toHaveLength(1);
    expect(mockApplicationUpdates[0]).toMatchObject({
      assignedInterviewerId: PROFILE_ID,
      status: "interview_scheduled",
    });
    expect(mockApplicationUpdates[0]).not.toMatchObject({
      assignedInterviewerId: INTERVIEWER_ROW_ID,
    });
  });
  const bookingInput = {
    applicationId: "app-1",
    orgId: "org-1",
    bookingLinkId: "link-1",
    interviewerId: INTERVIEWER_ROW_ID,
    candidateName: "Applicant",
    candidateEmail: "applicant@example.com",
    candidateTimezone: "America/Los_Angeles",
    startsAt: new Date("2026-08-20T15:00:00.000Z"),
    endsAt: new Date("2026-08-20T15:30:00.000Z"),
  };

  it("takes the slot lock, then the applicant's and interviewer's profiles, before the application", async () => {
    expect((await createInterviewBooking(bookingInput)).success).toBe(true);

    expect(lock.lockApplicationProfiles).toHaveBeenCalledWith(expect.anything(), "org-1", "app-1", [
      "applicant-profile",
      PROFILE_ID,
    ]);
    expect(mockTx.execute.mock.invocationCallOrder[0]).toBeLessThan(
      lock.lockApplicationProfiles.mock.invocationCallOrder[0],
    );
    expect(lock.lockApplicationProfiles.mock.invocationCallOrder[0]).toBeLessThan(
      mockTx.select.mock.invocationCallOrder[0],
    );
  });

  it("refuses the slot when the applicant changed between the read and the lock", async () => {
    lock.lockApplicationProfiles.mockResolvedValueOnce({ userId: "someone-else", eventId: null, profiles: new Set() });

    expect(await createInterviewBooking(bookingInput)).toMatchObject({ success: false, status: 409 });
    expect(mockApplicationUpdates).toHaveLength(0);
  });

  it("refuses the slot when the application was deleted before the lock", async () => {
    const { NotFoundError } = await import("@playa-os/portal-infra/errors/errors");
    lock.lockApplicationProfiles.mockRejectedValueOnce(new NotFoundError("Application"));

    expect(await createInterviewBooking(bookingInput)).toMatchObject({ success: false, status: 409 });
    expect(mockApplicationUpdates).toHaveLength(0);
  });
});
