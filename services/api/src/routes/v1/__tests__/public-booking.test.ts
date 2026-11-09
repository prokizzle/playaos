import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { beforeEach, expect, it, vi } from "vitest";

const validate = vi.fn();
const details = vi.fn();
const book = vi.fn();
const cancel = vi.fn();
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  validateApiKey: validate,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
}));
vi.mock("@playa-os/portal-data/scheduling/public-booking", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/portal-data/scheduling/public-booking")>(
    "@playa-os/portal-data/scheduling/public-booking",
  );
  return {
    ...actual,
    getPublicBooking: details,
    bookPublicInterview: book,
    cancelPublicInterview: cancel,
    getPublicBookingSlots: vi.fn().mockResolvedValue({ slots: [] }),
  };
});
const { publicBookingRouter } = await import("../public-booking");
const { errorHandler } = await import("../../../middleware/error-handler");
publicBookingRouter.onError(errorHandler);
const TOKEN = "11111111-1111-4111-8111-111111111111";
const headers = { Authorization: "Bearer pk_live_test", "Content-Type": "application/json" };
beforeEach(() => {
  vi.clearAllMocks();
  validate.mockResolvedValue({
    orgId: "org-a",
    keyId: "key",
    scopes: ["applications:read", "applications:write"],
    plan: "free",
  });
  details.mockResolvedValue({
    title: "Interview",
    description: null,
    durationMinutes: 30,
    candidateName: "Applicant",
    candidateEmail: "a@example.com",
    booking: null,
  });
  cancel.mockResolvedValue({ cancelled: true });
});
it("uses org key plus opaque capability without requiring a member login", async () => {
  expect((await publicBookingRouter.request(`/public/booking/${TOKEN}`, { headers })).status).toBe(200);
  expect(details).toHaveBeenCalledWith(TOKEN, "org-a");
});
it("rejects requests without org authentication", async () => {
  expect((await publicBookingRouter.request(`/public/booking/${TOKEN}`)).status).toBe(401);
  expect(details).not.toHaveBeenCalled();
});
it("rejects identity injection before mutation", async () => {
  const response = await publicBookingRouter.request(`/public/booking/${TOKEN}/book`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      slotStart: "2027-01-01T12:00:00.000Z",
      interviewerId: TOKEN,
      candidateTimezone: "UTC",
      applicationId: TOKEN,
    }),
  });
  expect(response.status).toBe(400);
  expect(book).not.toHaveBeenCalled();
});
it("answers 403 EVENT_READ_ONLY when the application's event is archived (playa-0i3qp.11.2.39)", async () => {
  book.mockRejectedValueOnce(new EventReadOnlyError());
  const response = await publicBookingRouter.request(`/public/booking/${TOKEN}/book`, {
    method: "POST",
    headers,
    body: JSON.stringify({ slotStart: "2027-01-01T12:00:00.000Z", interviewerId: TOKEN, candidateTimezone: "UTC" }),
  });
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
});
it("passes token and API org into cancellation", async () => {
  const response = await publicBookingRouter.request(`/public/booking/${TOKEN}/cancel`, {
    method: "POST",
    headers,
    body: JSON.stringify({ bookingId: TOKEN }),
  });
  expect(response.status).toBe(200);
  expect(cancel).toHaveBeenCalledWith(TOKEN, TOKEN, "org-a");
});
