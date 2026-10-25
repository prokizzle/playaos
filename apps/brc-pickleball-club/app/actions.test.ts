import { ApiClientError } from "@playaos/api-client";
import { beforeEach, expect, it, vi } from "vitest";
import { submitInterest } from "./actions";
const m = vi.hoisted(() => ({
  create: vi.fn(),
  organizer: vi.fn(),
  applicant: vi.fn(),
  sheet: vi.fn(),
  analytics: vi.fn(),
  breadcrumb: vi.fn(),
  message: vi.fn(),
}));
vi.mock("../lib/playaos/client", () => ({ playaos: { applications: { create: m.create } } }));
vi.mock("../lib/email", () => ({ sendOrganizerNotification: m.organizer, sendApplicantConfirmation: m.applicant }));
vi.mock("../lib/sheetdb", () => ({ appendInterestRow: m.sheet }));
vi.mock("../lib/posthog", () => ({ capturePostHogServer: m.analytics }));
vi.mock("@sentry/nextjs", () => ({ addBreadcrumb: m.breadcrumb, captureMessage: m.message }));
const id = "11111111-1111-4111-8111-111111111111",
  key = "22222222-2222-4222-8222-222222222222";
const previous = { status: "idle" as const, message: "" };
function form(overrides: Record<string, string> = {}) {
  const data = new FormData();
  for (const [name, value] of Object.entries({
    submissionId: key,
    principlesConsent: "yes",
    name: "  Prince  ",
    email: " Person@Example.test ",
    city: " Test City ",
    burnYears: "0",
    skill: "beginner",
    housing: "tent",
    phone: "",
    playaName: "Original playa name",
    contribution: "Original contribution",
    notes: "Original notes",
    ...overrides,
  }))
    data.set(name, value);
  return data;
}
beforeEach(() => {
  for (const mock of Object.values(m)) mock.mockReset();
  m.create.mockResolvedValue({ applicationId: id, year: 2031, replayed: false });
  m.organizer.mockResolvedValue({ ok: true });
  m.applicant.mockResolvedValue({ ok: true });
  m.sheet.mockResolvedValue({ ok: true });
});
it("waits for canonical acceptance before any optional delivery", async () => {
  let accept: ((value: { applicationId: string; year: number; replayed: false }) => void) | undefined;
  m.create.mockReturnValue(
    new Promise((resolve) => {
      accept = resolve;
    }),
  );
  const submitted = submitInterest(previous, form());
  expect(m.create).toHaveBeenCalledOnce();
  expect(m.organizer).not.toHaveBeenCalled();
  expect(m.applicant).not.toHaveBeenCalled();
  expect(m.sheet).not.toHaveBeenCalled();
  accept?.({ applicationId: id, year: 2031, replayed: false });
  expect((await submitted).status).toBe("success");
  expect(m.organizer).toHaveBeenCalledWith(expect.anything(), { idempotencyKey: `brc-interest/${id}/organizer` });
  expect(m.applicant).toHaveBeenCalledWith(expect.anything(), { idempotencyKey: `brc-interest/${id}/applicant` });
  expect(m.sheet).toHaveBeenCalledOnce();
});
it("retains all real answers while omitting manufactured identity and acknowledgements", async () => {
  await submitInterest(previous, form());
  const payload = m.create.mock.calls[0][0];
  expect(payload.agrees_to_principles).toBe(true);
  expect(payload).toMatchObject({
    submission_id: key,
    first_name: "Prince",
    last_name: "",
    email: "person@example.test",
    custom_fields: {
      brc: {
        schemaVersion: 1,
        name: "  Prince  ",
        email: " Person@Example.test ",
        city: " Test City ",
        phone: "",
        playaName: "Original playa name",
        burnYears: "0",
        pickleballLevel: "beginner",
        housing: "tent",
        bikeInterest: false,
        principlesConsent: true,
        contribution: "Original contribution",
        notes: "Original notes",
      },
    },
  });
  for (const field of [
    "birthday",
    "acknowledged_expectations",
    "how_heard",
    "ticket_status",
    "build_available",
    "strike_available",
  ])
    expect(payload).not.toHaveProperty(field);
});
it.each([
  new Error("Private applicant upstream body"),
  new ApiClientError(409, "duplicate", "Private duplicate body"),
  new ApiClientError(409, "submission_conflict", "Private mismatched answers"),
])("does not claim acceptance or send optional delivery without a valid receipt", async (error) => {
  m.create.mockRejectedValue(error);
  const result = await submitInterest(previous, form());
  expect(result.status).toBe("error");
  expect(m.organizer).not.toHaveBeenCalled();
  expect(m.applicant).not.toHaveBeenCalled();
  expect(m.sheet).not.toHaveBeenCalled();
  expect(JSON.stringify([m.breadcrumb.mock.calls, m.message.mock.calls])).not.toContain("Private");
  expect(m.message).toHaveBeenCalledWith(
    "BRC canonical submission not confirmed",
    expect.objectContaining({ tags: expect.objectContaining({ op: "interest-create" }) }),
  );
});
it("does not treat a malformed acknowledgement as saved", async () => {
  m.create.mockResolvedValue({ applicationId: "not-a-receipt" });
  expect((await submitInterest(previous, form())).status).toBe("error");
  expect(m.organizer).not.toHaveBeenCalled();
});
it.each([true, undefined])(
  "never replays optional delivery without an explicit fresh receipt (%s)",
  async (replayed) => {
    m.create.mockResolvedValue({ applicationId: id, year: 2031, ...(replayed === undefined ? {} : { replayed }) });
    const result = await submitInterest(previous, form());
    expect(result.status).toBe("success");
    expect(result.applicationId).toBe(id);
    expect(result.delivery).toBe("unknown");
    expect(m.organizer).not.toHaveBeenCalled();
    expect(m.applicant).not.toHaveBeenCalled();
    expect(m.sheet).not.toHaveBeenCalled();
    expect(m.message).toHaveBeenCalled();
  },
);
it("recovers a lost acknowledgement with the same key and sends no replay mail", async () => {
  m.create
    .mockRejectedValueOnce(new Error("Response lost"))
    .mockResolvedValueOnce({ applicationId: id, year: 2031, replayed: true });
  expect((await submitInterest(previous, form())).status).toBe("error");
  expect((await submitInterest(previous, form())).status).toBe("success");
  expect(m.create.mock.calls.map((call) => call[0].submission_id)).toEqual([key, key]);
  expect(m.organizer).not.toHaveBeenCalled();
  expect(m.sheet).not.toHaveBeenCalled();
});
it("keeps canonical acceptance when mirrors, email, or analytics fail and records bounded metadata only", async () => {
  m.organizer.mockRejectedValue(new Error("Person@Example.test PRIVATE BODY"));
  m.applicant.mockResolvedValue({ ok: false, reason: "PRIVATE BODY" });
  m.sheet.mockRejectedValue(new Error("Original notes"));
  m.analytics.mockRejectedValue(new Error("Analytics outage"));
  const result = await submitInterest(previous, form());
  expect(result.status).toBe("success");
  expect(result.delivery).toBe("unknown");
  expect(result.message).toContain("Application saved");
  expect(m.message).toHaveBeenCalledWith(
    "BRC application delivery requires review",
    expect.objectContaining({
      contexts: { delivery: { applicationId: id, organizer: "unknown", applicant: "unknown", sheetdb: "unknown" } },
    }),
  );
  const telemetry = JSON.stringify([m.breadcrumb.mock.calls, m.message.mock.calls, m.analytics.mock.calls]);
  for (const secret of ["Person@Example.test", "Original notes", "Original contribution", "Test City", "PRIVATE BODY"])
    expect(telemetry).not.toContain(secret);
  expect(telemetry).toContain(id);
  expect(m.sheet).toHaveBeenCalledOnce();
});
it("validates before persistence and does not invent a missing retry key", async () => {
  expect((await submitInterest(previous, form({ email: "invalid", submissionId: "" }))).status).toBe("error");
  expect(m.create).not.toHaveBeenCalled();
});
it("concurrent matching receipts only start delivery for the explicitly fresh response", async () => {
  m.create
    .mockResolvedValueOnce({ applicationId: id, year: 2031, replayed: false })
    .mockResolvedValueOnce({ applicationId: id, year: 2031, replayed: true });
  const results = await Promise.all([submitInterest(previous, form()), submitInterest(previous, form())]);
  expect(results.map((result) => result.status)).toEqual(["success", "success"]);
  expect(m.organizer).toHaveBeenCalledOnce();
  expect(m.applicant).toHaveBeenCalledOnce();
  expect(m.sheet).toHaveBeenCalledOnce();
});
it("keeps honeypot responses neutral without canonical writes or delivery", async () => {
  expect((await submitInterest(previous, form({ website: "bot" }))).status).toBe("success");
  expect(m.create).not.toHaveBeenCalled();
  expect(m.organizer).not.toHaveBeenCalled();
});

it.each([undefined, "", "false", "no", "true"])(
  "requires an explicitly checked principles acknowledgement (%s)",
  async (value) => {
    const data = form();
    data.delete("principlesConsent");
    if (value !== undefined) data.set("principlesConsent", value);
    const result = await submitInterest(previous, data);
    expect(result.status).toBe("error");
    expect(result.errors?.principlesConsent).toContain("10 Principles");
    expect(m.create).not.toHaveBeenCalled();
    expect(m.organizer).not.toHaveBeenCalled();
  },
);
it.each(["exception", "unconfirmed", "provider-error", "http-500", "http-503"])(
  "keeps an attempted but unconfirmed delivery unknown (%s)",
  async (reason) => {
    m.organizer.mockResolvedValue({ ok: false, reason });
    m.sheet.mockResolvedValue({ ok: false, reason });
    await submitInterest(previous, form());
    expect(m.message).toHaveBeenCalledWith(
      "BRC application delivery requires review",
      expect.objectContaining({
        contexts: { delivery: { applicationId: id, organizer: "unknown", applicant: "accepted", sheetdb: "unknown" } },
      }),
    );
  },
);
it("records missing delivery configuration as not attempted, never a known transport failure", async () => {
  m.organizer.mockResolvedValue({ ok: false, reason: "no-api-key" });
  m.sheet.mockResolvedValue({ ok: false, reason: "no-endpoint" });
  await submitInterest(previous, form());
  expect(m.message).toHaveBeenCalledWith(
    "BRC application delivery requires review",
    expect.objectContaining({
      contexts: {
        delivery: { applicationId: id, organizer: "not_attempted", applicant: "accepted", sheetdb: "not_attempted" },
      },
    }),
  );
});
