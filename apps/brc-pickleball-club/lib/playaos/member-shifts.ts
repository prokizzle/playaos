import type { PlayaOSClient, Shift, ShiftSignup } from "@playaos/api-client";
import type { MemberShiftSignupState } from "@playaos/ui";
import { listAll, findInPages } from "./pagination";
import { createShiftScopeCheck, isAmbiguousShiftYear, ShiftEventUnavailableError } from "./shift-scope";

export type BrcShiftSignupState = MemberShiftSignupState;
export type ShiftReply<T> =
  | { ok: true; value: T }
  | { ok: false; code: "unauthorized" | "unavailable" | "rejected"; reason: string };

export class MemberShiftYearUnavailableError extends Error {
  constructor() {
    super("The shift schedule is currently unavailable. Please check back later.");
    this.name = "MemberShiftYearUnavailableError";
  }
}

interface ShiftReader {
  claims: { profileId: string; orgId: string };
  client: Pick<PlayaOSClient, "org" | "shifts">;
}
const canceled = (signup: ShiftSignup) =>
  !!signup.canceledAt || signup.status === "canceled" || signup.status === "cancelled";
const waitlisted = (signup: ShiftSignup) => !!signup.waitlistedAt || signup.status === "waitlisted";
export function projectMemberShift(shift: Shift, profileId: string) {
  const active = shift.shiftSignups.filter((signup) => !canceled(signup));
  const mine = active.find((signup) => signup.userId === profileId);
  const filled = active.filter((signup) => !waitlisted(signup)).length;
  const max = shift.selfSignupCapacity ?? shift.maxSlots;
  const state: BrcShiftSignupState = {
    shiftId: shift.id,
    signup: mine ? { id: mine.id, status: waitlisted(mine) ? "waitlisted" : mine.status } : null,
    // These flags describe the supported self-service endpoint, not member eligibility.
    // The API owns the time window; older responses fail closed without a host clock.
    // Publication, eligibility, capacity and waitlist placement are checked on every write.
    availability: {
      canSignup: !mine && max !== null && shift.selfServiceOpen === true,
      canCancel: !!mine && shift.selfServiceOpen === true,
      isFull: max !== null && filled >= max,
      canWaitlist: true,
      ...(shift.selfServiceOpen !== true
        ? {
            reason:
              shift.selfServiceOpen === false
                ? "This shift has already started."
                : "Shift availability is unavailable. Please reload the schedule.",
          }
        : !mine && max === null
          ? { reason: "Shift capacity is unavailable. Please reload the schedule." }
          : {}),
    },
  };
  return { shift, capacity: { filled, max }, state };
}
export function unavailableMemberShift(shiftId: string): BrcShiftSignupState {
  return {
    shiftId,
    signup: null,
    availability: {
      canSignup: false,
      canCancel: false,
      isFull: false,
      canWaitlist: false,
      reason: "This shift is no longer available.",
    },
  };
}
async function activeShiftYear(ctx: ShiftReader): Promise<number> {
  const org = await ctx.client.org.get();
  if (org.id !== ctx.claims.orgId) throw new Error("Camp configuration does not match the signed-in camp.");
  const year = org.configuredActiveCampYear;
  if (typeof year !== "number" || !Number.isInteger(year) || year < 1) {
    throw new MemberShiftYearUnavailableError();
  }
  return year;
}
/** Year-only reads: the API resolves the year to its event; ambiguity or mixed scope is unavailable. */
async function readScoped<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof ShiftEventUnavailableError || isAmbiguousShiftYear(error))
      throw new MemberShiftYearUnavailableError();
    throw error;
  }
}
const listPublished = (ctx: ShiftReader, year: number) => (cursor?: string) =>
  ctx.client.shifts.list({ year, publishedOnly: true, cursor });
const visibleIn = (ctx: ShiftReader, year: number) => {
  const checkScope = createShiftScopeCheck(year);
  return (shift: Shift) => {
    if (shift.orgId !== ctx.claims.orgId) return false;
    checkScope(shift);
    return shift.isPublished === true;
  };
};

export async function readMemberShiftCatalog(ctx: ShiftReader) {
  const year = await activeShiftYear(ctx);
  return readScoped(async () => {
    const shifts = await listAll(listPublished(ctx, year));
    return shifts.filter(visibleIn(ctx, year)).map((shift) => projectMemberShift(shift, ctx.claims.profileId));
  });
}
export async function readMemberShiftState(ctx: ShiftReader, shiftId: string): Promise<BrcShiftSignupState> {
  const year = await activeShiftYear(ctx);
  const visible = visibleIn(ctx, year);
  const shift = await readScoped(() =>
    findInPages(listPublished(ctx, year), (row) => visible(row) && row.id === shiftId),
  );
  return shift ? projectMemberShift(shift, ctx.claims.profileId).state : unavailableMemberShift(shiftId);
}
