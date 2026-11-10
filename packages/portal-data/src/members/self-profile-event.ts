import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema/profiles";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq, inArray, ne } from "drizzle-orm";

import { notifyAdminsOfMemberChange } from "../notifications/logistics";
import { writeOwnProfile } from "../participation/own-profile-write";
import type { ParticipationPatch } from "../participation/write";
import { isEventCampLogisticsEnabled, loadEventCapabilityContext } from "./event-requirement-status";
import { type MemberSelfProfilePatch, memberSelfProfilePatchSchema, TRAVEL_CHANGE_FIELDS } from "./self-profile";

/** Basic travel keys an event without camp logistics still takes: dates, their times, and attendance. */
const BASE_EVENT_KEYS = new Set(["arrivalDate", "arrivalTime", "departureDate", "departureTime", "attendanceResponse"]);

export type SelfProfileEventResult =
  | { ok: true; value: { profileId: string; year: number; eventId: string } }
  | { ok: false; code: "not_found" | "validation"; error: string };

/**
 * `PATCH /api/v1/members/me/profile` on the event path (ADR-132): the profile row and the event's
 * participation in one transaction, through the writer the portal profile page uses
 * (`writeOwnProfile`), so both surfaces share its lock order and its refusals. An archived event
 * throws `EventReadOnlyError` from inside that transaction.
 *
 * Refused as validation: attendance history (annual only), camp details on an event without camp
 * logistics, an ineligible referrer, a member with no visible participation in the event, and a
 * date that conflicts with the stored opposite date.
 */
export async function updateMemberSelfProfileForEvent(
  orgId: string,
  profileId: string,
  scope: { eventId: string; year: number },
  input: MemberSelfProfilePatch,
): Promise<SelfProfileEventResult> {
  const payload = memberSelfProfilePatchSchema.parse(input);
  if (payload.yearsAttended !== undefined)
    return validation("Attendance history is annual: send yearsAttended without eventId");
  const patch: ParticipationPatch = payload.campYear ?? {};
  if (Object.keys(patch).some((key) => !BASE_EVENT_KEYS.has(key))) {
    const capability = await loadEventCapabilityContext(orgId, scope.eventId);
    if (!isEventCampLogisticsEnabled(capability)) return validation("This event does not collect camp details");
  }
  const profileUpdate = payload.profile ?? {};
  if (profileUpdate.referredByUserId && !(await isEligibleReferrer(orgId, profileId, profileUpdate.referredByUserId)))
    return validation("Invalid referrer");

  let preEdit: Record<string, unknown> | undefined;
  try {
    ({ preEdit } = await writeOwnProfile({ orgId, profileId }, { eventId: scope.eventId }, profileUpdate, patch));
  } catch (error) {
    if (error instanceof NotFoundError) return { ok: false, code: "not_found", error: "Member not found" };
    // Every domain refusal is a 400: no participation, or a date that conflicts with the stored
    // opposite date. Anything else is a real failure.
    if (error instanceof ValidationError) return validation(error.message);
    throw error;
  }
  await notifyTravelChanges(orgId, profileId, scope.eventId, preEdit, patch);
  return { ok: true, value: { profileId, year: scope.year, eventId: scope.eventId } };
}

function validation(error: string): SelfProfileEventResult {
  return { ok: false, code: "validation", error };
}

async function isEligibleReferrer(orgId: string, profileId: string, referrerId: string): Promise<boolean> {
  const referrer = await dbAdmin.query.profiles.findFirst({
    columns: { id: true },
    where: and(
      eq(profiles.orgId, orgId),
      eq(profiles.id, referrerId),
      ne(profiles.id, profileId),
      inArray(profiles.role, ["member", "admin", "super_admin"]),
    ),
  });
  return referrer !== undefined;
}

/**
 * After commit: tell admins which travel values changed, as the annual save does, naming the event
 * so the queue payload and push data say which event was edited (an omitted id reads camp-wide).
 */
async function notifyTravelChanges(
  orgId: string,
  profileId: string,
  eventId: string,
  preEdit: Record<string, unknown> | undefined,
  patch: ParticipationPatch,
): Promise<void> {
  const values: Record<string, unknown> = patch;
  const changes: string[] = [];
  for (const [key, label] of TRAVEL_CHANGE_FIELDS) {
    if (values[key] === undefined) continue;
    const before = preEdit?.[key] || null;
    const after = values[key] || null;
    if (String(before) !== String(after)) changes.push(`${label}: ${before || "not set"} → ${after || "not set"}`);
  }
  if (changes.length === 0) return;
  const member = await dbAdmin.query.profiles.findFirst({
    columns: { firstName: true, lastName: true },
    where: and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)),
  });
  notifyAdminsOfMemberChange({
    orgId,
    memberId: profileId,
    memberName: `${member?.firstName ?? ""} ${member?.lastName ?? ""}`.trim(),
    changeType: "Travel Details",
    changeDetails: changes,
    eventId,
  });
}
