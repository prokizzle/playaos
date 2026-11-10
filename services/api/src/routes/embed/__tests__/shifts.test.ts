import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedRequest: (...a: unknown[]) => auth.fn(...a),
}));
const signUpMock = vi.hoisted(() => vi.fn());
const cancelMock = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-data/shifts/signup", () => ({
  signUpForShift: (...a: unknown[]) => signUpMock(...a),
  cancelShiftSignup: (...a: unknown[]) => cancelMock(...a),
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

import { embedShifts, INACTIVE_MEMBER_SHIFT_ERROR } from "../shifts";

/** A db whose only signup belongs to another member, on a shift of a draft event. */
function draftEventForeignSignupDb() {
  const db = {
    query: {
      shiftSignups: {
        findFirst: vi
          .fn()
          .mockResolvedValue({ id: "signup-1", userId: "someone-else", shiftId: "shift-1", eventId: "event-1" }),
      },
      events: { findFirst: vi.fn().mockResolvedValue({ status: "draft" }) },
    },
    execute: vi
      .fn()
      .mockResolvedValue([
        { id: "shift-1", event_id: "event-1", shift_date: "2026-08-25", start_time: "09:00", max_slots: 6 },
      ]),
    delete: vi.fn(),
    transaction: <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };
  return db;
}

const signup = (body: unknown) =>
  embedShifts.request("/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  auth.fn.mockReset();
  auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "prof-1", profileStatus: "active", error: null });
  signUpMock.mockReset();
  cancelMock.mockReset();
});

describe("POST /api/embed/v1/shifts/signup", () => {
  it("answers 403 not_participant for a member outside the shift's event", async () => {
    signUpMock.mockResolvedValue({
      ok: false,
      code: "not_participant",
      error: "Member is not a participant of this shift's event",
    });
    const res = await signup({ shiftId: "shift-1" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "Member is not a participant of this shift's event",
      code: "not_participant",
    });
    expect(signUpMock).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", userId: "prof-1", shiftId: "shift-1" }),
    );
  });

  it.each([
    ["already_started", 400],
    ["not_published", 400],
    ["shift_not_found", 404],
    ["already_signed_up", 409],
    ["event_read_only", 403],
    ["feature_disabled", 403],
    ["attendance_required", 400],
    ["outside_attendance", 400],
    ["internal", 500],
  ] as const)("maps %s to %i", async (code, status) => {
    signUpMock.mockResolvedValue({ ok: false, code, error: "nope" });
    const res = await signup({ shiftId: "shift-1" });
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: "nope", code });
  });

  it("returns 201 for a signup and 200 when waitlisted", async () => {
    signUpMock.mockResolvedValueOnce({ ok: true, value: { signupId: "s-1", waitlisted: false } });
    expect((await signup({ shiftId: "shift-1" })).status).toBe(201);
    signUpMock.mockResolvedValueOnce({ ok: true, value: { signupId: "s-2", waitlisted: true } });
    expect((await signup({ shiftId: "shift-1" })).status).toBe(200);
  });
});

describe("DELETE /api/embed/v1/shifts/signups/:signupId", () => {
  it.each([
    ["shift_already_started", 400],
    ["not_your_signup", 403],
    ["event_read_only", 403],
    ["signup_not_found", 404],
    ["internal", 500],
  ] as const)("maps %s to %i", async (code, status) => {
    cancelMock.mockResolvedValue({ ok: false, code, error: "nope" });
    const res = await embedShifts.request("/signups/signup-1", { method: "DELETE" });
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: "nope", code });
  });

  it("answers another member's signup on a draft event as 404, not 403 (ADR-128)", async () => {
    const actual = await vi.importActual<typeof import("@playa-os/portal-data/shifts/signup")>(
      "@playa-os/portal-data/shifts/signup",
    );
    const db = draftEventForeignSignupDb();
    cancelMock.mockImplementation((input: Parameters<typeof actual.cancelShiftSignup>[0]) =>
      actual.cancelShiftSignup({ ...input, db: db as never }),
    );
    const res = await embedShifts.request("/signups/signup-1", { method: "DELETE" });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "signup_not_found" });
    expect(db.delete).not.toHaveBeenCalled();
  });
});

describe("embed shift writes require an active member (playa-0i3qp.11.71)", () => {
  const cancel = () => embedShifts.request("/signups/signup-1", { method: "DELETE" });

  it.each(["pending", "registered", "applicant", null])(
    "refuses a %s profile with 403 FORBIDDEN and writes nothing",
    async (profileStatus) => {
      auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "prof-1", profileStatus, error: null });

      for (const res of [await signup({ shiftId: "shift-1" }), await cancel()]) {
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: INACTIVE_MEMBER_SHIFT_ERROR, code: "FORBIDDEN" });
      }
      expect(signUpMock).not.toHaveBeenCalled();
      expect(cancelMock).not.toHaveBeenCalled();
    },
  );

  it("lets an active member sign up and cancel", async () => {
    signUpMock.mockResolvedValue({ ok: true, value: { signupId: "s-1", waitlisted: false } });
    cancelMock.mockResolvedValue({ ok: true, value: { canceled: true, promotedSignupId: null } });

    expect((await signup({ shiftId: "shift-1" })).status).toBe(201);
    expect((await cancel()).status).toBe(200);
    expect(signUpMock).toHaveBeenCalledWith(expect.objectContaining({ userId: "prof-1" }));
    expect(cancelMock).toHaveBeenCalledWith(expect.objectContaining({ userId: "prof-1", signupId: "signup-1" }));
  });
});
