import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  token: vi.fn(),
  link: vi.fn(),
  app: vi.fn(),
  profile: vi.fn(),
  booking: vi.fn(),
  people: vi.fn(),
  patterns: vi.fn(),
  overrides: vi.fn(),
  bookings: vi.fn(),
  create: vi.fn(),
  generate: vi.fn(),
  busy: vi.fn(),
  person: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      bookingLinks: { findFirst: m.link },
      applications: { findFirst: m.app },
      profiles: { findFirst: m.profile },
      interviewBookings: { findFirst: m.booking, findMany: m.bookings },
      interviewers: { findMany: m.people, findFirst: m.person },
      interviewerAvailability: { findMany: m.patterns },
      availabilityOverrides: { findMany: m.overrides },
    },
  },
}));
vi.mock("./tokens", () => ({ resolveToken: m.token }));
vi.mock("./booking", () => ({ createInterviewBooking: m.create }));
vi.mock("./public-slot-engine", () => ({ generateSlots: m.generate }));
vi.mock("../google/calendar", () => ({ getFreeBusy: m.busy, cancelCalendarEvent: vi.fn() }));
vi.mock("../google/tokens", () => ({ getValidGoogleAccessToken: vi.fn().mockResolvedValue("secret") }));
vi.mock("../email/client", () => ({ sendEmail: vi.fn() }));
vi.mock("../email/email-content", () => ({ getEmailSendProps: vi.fn() }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import {
  bookPublicInterview,
  getPublicBooking,
  getPublicBookingSlots,
  publicBookingInputSchema,
} from "./public-booking";

const PERSON = "11111111-1111-4111-8111-111111111111";
beforeEach(() => {
  vi.clearAllMocks();
  m.token.mockResolvedValue({ orgId: "org-a", applicationId: "app-a", bookingLinkId: "link-a" });
  m.link.mockResolvedValue({ title: "Interview", description: null, durationMinutes: 30, maxDaysAhead: 30 });
  m.app.mockResolvedValue({
    id: "app-a",
    userId: "user-a",
    status: "invite_sent",
    assignedInterviewerId: "profile-interviewer",
  });
  m.profile.mockResolvedValue({ id: "user-a", name: "Correct person", email: "correct@example.com" });
  m.booking.mockResolvedValue(null);
  m.people.mockResolvedValue([
    { id: PERSON, userId: "profile-interviewer", googleCalendarId: "primary", schedulingType: "google" },
  ]);
  m.person.mockResolvedValue({
    id: PERSON,
    userId: "profile-interviewer",
    googleCalendarId: "primary",
    schedulingType: "google",
  });
  m.patterns.mockResolvedValue([]);
  m.overrides.mockResolvedValue([]);
  m.bookings.mockResolvedValue([]);
  m.busy.mockResolvedValue([]);
  m.generate.mockReturnValue([]);
  m.create.mockResolvedValue({
    success: true,
    data: { bookingId: "book-a", startsAt: "2027-01-01T12:00:00.000Z", endsAt: "2027-01-01T12:30:00.000Z" },
  });
});
describe("public booking capability", () => {
  it("rejects expired/missing tokens before applicant reads", async () => {
    m.token.mockResolvedValue(null);
    await expect(getPublicBooking("token", "org-a")).rejects.toThrow("expired");
    expect(m.profile).not.toHaveBeenCalled();
  });
  it("rejects a valid token belonging to another org", async () => {
    await expect(getPublicBooking("token", "org-b")).rejects.toThrow("expired");
    expect(m.link).not.toHaveBeenCalled();
  });
  it("does not reveal applicants outside scheduling status", async () => {
    m.app.mockResolvedValue({ status: "approved" });
    await expect(getPublicBooking("token", "org-a")).rejects.toThrow("inactive");
    expect(m.profile).not.toHaveBeenCalled();
  });
  it("derives applicant identity and rechecks availability inside booking transaction", async () => {
    await bookPublicInterview(
      "token",
      { slotStart: "2027-01-01T12:00:00.000Z", interviewerId: PERSON, candidateTimezone: "UTC" },
      "org-a",
    );
    const input = m.create.mock.calls[0][0];
    expect(input).toMatchObject({
      orgId: "org-a",
      applicationId: "app-a",
      candidateName: "Correct person",
      candidateEmail: "correct@example.com",
    });
    expect(m.busy).toHaveBeenCalledTimes(1);
    const db = (await import("@playa-os/db/client")).dbAdmin;
    expect(await input.validateAvailability(db)).toBe(false);
    m.generate.mockReturnValue([
      { start: new Date("2027-01-01T12:00:00.000Z"), end: new Date("2027-01-01T12:30:00.000Z"), interviewerId: PERSON },
    ]);
    expect(await input.validateAvailability(db)).toBe(true);
    // Busy data was fetched before the transaction; the locked revalidation never calls Google.
    expect(m.busy).toHaveBeenCalledTimes(1);
  });
  it("throws EventReadOnlyError when an archived event refuses the booking (playa-0i3qp.11.2.39)", async () => {
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
    m.create.mockResolvedValueOnce({
      success: false,
      error: "This event is archived and read-only",
      status: 403,
      code: "EVENT_READ_ONLY",
    });
    await expect(
      bookPublicInterview(
        "token",
        { slotStart: "2027-01-01T12:00:00.000Z", interviewerId: PERSON, candidateTimezone: "UTC" },
        "org-a",
      ),
    ).rejects.toBeInstanceOf(EventReadOnlyError);
  });
  it("fails the locked revalidation closed when the pre-transaction busy fetch failed", async () => {
    m.busy.mockRejectedValue(new Error("offline"));
    m.generate.mockReturnValue([
      { start: new Date("2027-01-01T12:00:00.000Z"), end: new Date("2027-01-01T12:30:00.000Z"), interviewerId: PERSON },
    ]);
    await bookPublicInterview(
      "token",
      { slotStart: "2027-01-01T12:00:00.000Z", interviewerId: PERSON, candidateTimezone: "UTC" },
      "org-a",
    );
    const input = m.create.mock.calls[0][0];
    const db = (await import("@playa-os/db/client")).dbAdmin;
    expect(await input.validateAvailability(db)).toBe(false);
    expect(m.busy).toHaveBeenCalledTimes(1);
  });
  it("fails closed when Google busy lookup fails", async () => {
    m.busy.mockRejectedValue(new Error("offline"));
    expect(await getPublicBookingSlots("token", "org-a")).toEqual({ slots: [] });
    expect(m.generate).not.toHaveBeenCalled();
  });
  it("rejects caller-supplied applicant identity and invalid timezone", () => {
    const input = { slotStart: "2027-01-01T12:00:00.000Z", interviewerId: PERSON, candidateTimezone: "UTC" };
    expect(publicBookingInputSchema.safeParse({ ...input, applicationId: "other" }).success).toBe(false);
    expect(publicBookingInputSchema.safeParse({ ...input, candidateTimezone: "invalid/timezone" }).success).toBe(false);
  });
});
