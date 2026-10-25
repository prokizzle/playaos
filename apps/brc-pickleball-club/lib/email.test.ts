import { beforeEach, afterEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ send: vi.fn(), capture: vi.fn() }));
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: m.send };
  },
}));
vi.mock("@sentry/nextjs", () => ({ captureException: m.capture }));
const application = {
  name: "Person",
  email: "person@example.test",
  phone: "",
  playaName: "",
  city: "City",
  burnYears: "0",
  skill: "beginner",
  housing: "tent",
  bikeInterest: false,
  contribution: "",
  notes: "Private notes",
};
beforeEach(() => {
  vi.resetModules();
  m.send.mockReset();
  m.capture.mockReset();
  vi.stubEnv("RESEND_API_KEY", "synthetic-key");
  m.send.mockResolvedValue({ data: { id: "provider-receipt" }, error: null });
});
afterEach(() => vi.unstubAllEnvs());
it("uses distinct stable provider idempotency keys for optional organizer and applicant delivery", async () => {
  const { sendOrganizerNotification, sendApplicantConfirmation } = await import("./email");
  await sendOrganizerNotification(application, { idempotencyKey: "app/organizer" });
  await sendApplicantConfirmation(application, { idempotencyKey: "app/applicant" });
  expect(m.send.mock.calls.map((call) => call[1])).toEqual([
    { idempotencyKey: "app/organizer" },
    { idempotencyKey: "app/applicant" },
  ]);
});
it("does not log raw provider errors or claim a receipt that is missing", async () => {
  const { sendOrganizerNotification } = await import("./email");
  m.send.mockResolvedValue({ data: null, error: { name: "Private applicant content", message: "Private response" } });
  expect(await sendOrganizerNotification(application)).toEqual({ ok: false, reason: "provider-error" });
  m.send.mockRejectedValue(new Error("Private notes"));
  expect(await sendOrganizerNotification(application)).toEqual({ ok: false, reason: "exception" });
  m.send.mockResolvedValue({ data: null, error: null });
  expect(await sendOrganizerNotification(application)).toEqual({ ok: false, reason: "unconfirmed" });
  expect(m.capture).not.toHaveBeenCalled();
});
