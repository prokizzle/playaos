"use server";
import { ApiClientError } from "@playaos/api-client";
import * as Sentry from "@sentry/nextjs";
import { playaos } from "@/lib/playaos/client";
import { getMemberSession } from "@/lib/playaos/session";
import {
  readMemberShiftState,
  MemberShiftYearUnavailableError,
  type BrcShiftSignupState,
  type ShiftReply,
} from "@/lib/playaos/member-shifts";

// The embed signup answers 403 { code: "not_participant" } when the member has no
// confirmed, attending participation in the shift's event (ADR-132).
const NOT_PARTICIPANT_REASON = "You need a confirmed registration for this event to sign up for its shifts.";

async function run<T>(
  operation: (ctx: NonNullable<Awaited<ReturnType<typeof getMemberSession>>>) => Promise<T>,
): Promise<ShiftReply<T>> {
  try {
    const ctx = await getMemberSession();
    if (!ctx) return { ok: false, code: "unauthorized", reason: "Your session expired. Please sign in again." };
    return { ok: true, value: await operation(ctx) };
  } catch (error) {
    if (error instanceof MemberShiftYearUnavailableError) {
      Sentry.addBreadcrumb({ category: "member-shifts", message: "Shift schedule unavailable", level: "info" });
      return { ok: false, code: "unavailable", reason: error.message };
    }
    const status = typeof error === "object" && error !== null && "status" in error ? error.status : undefined;
    if (typeof status === "number" && status >= 400 && status < 500) {
      Sentry.addBreadcrumb({
        category: "member-shifts",
        message: "Shift request rejected",
        level: "info",
        data: { status },
      });
    } else {
      Sentry.captureException(error, { tags: { kind: "playaos", op: "member-shifts" } });
    }
    if (status === 401)
      return { ok: false, code: "unauthorized", reason: "Your session expired. Please sign in again." };
    if (status === 403 && error instanceof ApiClientError && error.code === "not_participant")
      return { ok: false, code: "rejected", reason: NOT_PARTICIPANT_REASON };
    if (status === 403)
      return { ok: false, code: "rejected", reason: "You do not have permission to change this shift." };
    const rejected = typeof status === "number" && status >= 400 && status < 500 && status !== 429;
    return {
      ok: false,
      code: rejected ? "rejected" : "unavailable",
      reason: rejected
        ? error instanceof ApiClientError && error.message.trim()
          ? error.message
          : "The shift request was rejected. Please reload the schedule and try again."
        : "Shifts are temporarily unavailable. Please try again.",
    };
  }
}
export async function loadShiftSignupState(shiftId: string): Promise<ShiftReply<BrcShiftSignupState>> {
  return run((ctx) => readMemberShiftState(ctx, shiftId));
}
export async function signupForMemberShift(
  shiftId: string,
): Promise<ShiftReply<{ signupId: string; waitlisted: boolean }>> {
  // Keep the embed self-service endpoint for every role, including admins.
  // A member-bound /assign request would turn an admin's signup into a force assignment.
  return run((ctx) => playaos.members.shifts.signup({ shiftId }, { accessToken: ctx.session.accessToken }));
}
export async function cancelMemberShiftSignup(signupId: string): Promise<ShiftReply<void>> {
  return run(async (ctx) => {
    await playaos.members.shifts.cancel(signupId, { accessToken: ctx.session.accessToken });
  });
}
