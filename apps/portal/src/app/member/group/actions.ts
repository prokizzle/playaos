"use server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import type { EventAccessActor } from "@playa-os/portal-auth";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { sendPush } from "@playa-os/portal-data/notifications/push";
import { assertLeadsGroupContaining } from "@playa-os/portal-data/queries/member-groups";
import {
  LEADER_EDITABLE_CAMP_YEAR_FIELDS,
  LEADER_EDITABLE_PROFILE_FIELDS,
  type LeaderEditableFields,
  updateGroupMemberProfile,
} from "@playa-os/portal-data/queries/member-groups-edit";
import { addMemberToGroup } from "@playa-os/portal-data/queries/member-groups-ingest";
import { leaveGroup, removeMemberFromGroup } from "@playa-os/portal-data/queries/member-groups-lifecycle";
import { signUpMemberForShift } from "@playa-os/portal-data/shifts/signup-guards";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, eq } from "drizzle-orm";

import { enqueueInviteEmail } from "@/lib/members/invite-email";
import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { type RenderableEventScope, resolveRenderedEventScope } from "@/lib/request-event-scope";

import { groupParticipationScope, groupShiftTimeZone } from "./group-scope";

export interface AddGroupMemberResult {
  success: boolean;
  error?: string;
  /** True when a brand-new profile was created AND the invite email was enqueued. */
  invited?: boolean;
}

export interface UpdateGroupMemberResult {
  success: boolean;
  error?: string;
}

function requiredField(formData: FormData, key: string): string | null {
  const value = formData.get(key);
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

type FormScope = { ok: true; scope: RenderableEventScope } | { ok: false; error: string };

/**
 * Re-authorize the scope the page rendered the form for (ADR-132), from its hidden `scope_token`
 * field — never the event cookie, which another tab may have switched since render. A missing,
 * forged, stale or archived token is a ForbiddenError; it becomes a failed Result so nothing is
 * written. Any other error is infrastructure and propagates.
 */
async function resolveFormScope(actor: EventAccessActor, formData: FormData): Promise<FormScope> {
  try {
    const scope = await resolveRenderedEventScope(
      actor,
      formData.get("scope_token"),
      "mutate_own",
      // Explicit write access: the guard must prove these never open an archived event (ADR-132).
      { ...MEMBER_EVENT_OPTIONS, access: "write" },
    );
    return { ok: true, scope };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, error: err.message };
    throw err;
  }
}

/**
 * Leader ingest (PLA-970 Slice 2): a group leader brings a member into their group.
 *
 * Authorization lives in `addMemberToGroup` — it resolves the caller's led group via
 * `getLeadGroup` and refuses when they lead none, so a non-leader can't reach the write.
 * The org comes from the session, never the form.
 *
 * The invite email is deliberately the caller's job: `@playa-os/portal-data` can't import
 * the portal-app `enqueueInviteEmail`, so the domain fn returns `created` and we act on it
 * here (mirrors the PLA-530 create-then-invite-after-commit split). Best-effort — a failed
 * invite is logged, not thrown, so the member still lands in the group.
 */
export async function addGroupMemberAction(formData: FormData): Promise<AddGroupMemberResult> {
  const { orgId, orgSlug, profileId } = await requireOrgContext();

  // Email is OPTIONAL (ADR-060): a partner, a child, or an RV-mate may have no address
  // at all and still needs to be on the roster for meals, shelter and headcounts.
  const email = requiredField(formData, "email");
  const firstName = requiredField(formData, "first_name");
  const lastName = requiredField(formData, "last_name");
  if (!firstName) return { success: false, error: "First name is required." };
  if (!lastName) return { success: false, error: "Last name is required." };

  const result = await addMemberToGroup({
    orgId,
    leaderProfileId: profileId,
    email,
    firstName,
    lastName,
    phone: requiredField(formData, "phone"),
  });

  if (!result.ok) return { success: false, error: result.error };

  // Inviting is now an explicit choice, not a side effect of creating a profile
  // (PLA-975). Many group members never log in — a partner, a kid, an RV-mate who
  // doesn't want an account — but the camp still needs them on the roster for
  // meals, shelter, vehicle passes and headcounts. Mailing them anyway is noise at
  // best; the leader is their point of contact.
  const sendInvite = formData.get("send_invite") === "true" || formData.get("send_invite") === "on";

  let invited = false;
  if (result.value.created && sendInvite && email) {
    try {
      await enqueueInviteEmail(dbAdmin, {
        orgId,
        profileId: result.value.profileId,
        email,
        name: `${firstName} ${lastName}`.trim(),
        origin: orgOrigin(orgSlug),
      });
      invited = true;
    } catch (err) {
      logError(err, { action: "addGroupMemberAction.invite", extra: { orgId, profileId: result.value.profileId } });
    }
  }

  invalidate.memberGroup();
  return { success: true, invited };
}

/**
 * Send (or re-send) the account invite to a member the leader already added (PLA-975).
 *
 * The counterpart to adding without an invite: a member who was only ever a roster
 * entry can be invited later, when they decide they do want an account.
 *
 * Authorization is `assertLeadsGroupContaining`, the same relational gate every other
 * on-behalf action uses — so a leader can only invite people in the group they lead.
 * Unlike the add path this is NOT best-effort: the leader explicitly asked to send it,
 * so a failure must surface rather than silently report success.
 */
export async function inviteGroupMemberAction(formData: FormData): Promise<AddGroupMemberResult> {
  const { orgId, orgSlug, profileId } = await requireOrgContext();

  const targetProfileId = requiredField(formData, "target_profile_id");
  if (!targetProfileId) return { success: false, error: "Missing member." };

  try {
    await assertLeadsGroupContaining(profileId, targetProfileId, orgId);
  } catch (err) {
    // Only a ForbiddenError means "not authorized". A bare catch would report a database
    // outage as an authorization failure — misleading to the leader and invisible in logs.
    if (err instanceof ForbiddenError) {
      return { success: false, error: "That member isn't in a group you lead." };
    }
    throw err;
  }

  const target = await dbAdmin.query.profiles.findFirst({
    columns: {
      id: true,
      email: true,
      name: true,
      firstName: true,
      lastName: true,
      invitedAt: true,
      supabaseUserId: true,
    },
    where: and(eq(profiles.id, targetProfileId), eq(profiles.orgId, orgId)),
  });
  if (!target) return { success: false, error: "That member isn't in this camp." };
  if (!target.email) {
    return { success: false, error: "Add an email address for this member before inviting them." };
  }
  // The roster hides the invite button once someone has claimed an account, but that is
  // a UI affordance, not a guard — enforce it here too so a crafted request can't mail a
  // sign-in link to a member who is already set up.
  if (target.supabaseUserId) {
    return { success: false, error: "That member already has an account." };
  }

  try {
    await enqueueInviteEmail(dbAdmin, {
      orgId,
      profileId: target.id,
      email: target.email,
      // `""` is not nullish, so `??` would not fall through to the name parts.
      name: target.name?.trim() || `${target.firstName ?? ""} ${target.lastName ?? ""}`.trim() || null,
      origin: orgOrigin(orgSlug),
      // Stamp `invited_at` on the FIRST invite, preserve it on a re-send. This path
      // serves both: a member added without an invite has no timestamp yet, and the
      // roster reads that column to show "Invite sent" — hardcoding `false` here
      // would leave them reading "No account" no matter how often they were invited.
      updateInvitedAt: target.invitedAt === null,
    });
  } catch (err) {
    logError(err, { action: "inviteGroupMemberAction", extra: { orgId, profileId: target.id } });
    return { success: false, error: "Couldn't send the invite. Try again in a moment." };
  }

  invalidate.memberGroup();
  return { success: true, invited: true };
}

/**
 * Leader edits a group member's logistics/contact info (PLA-971 Slice 3).
 *
 * Both boundaries live in the domain fn: `assertLeadsGroupContaining` (relationship, org-scoped)
 * and the server-side field allowlist, which REJECTS anything outside it rather than silently
 * dropping it. This action only shapes form input — it never decides what may be written.
 */
export async function updateGroupMemberAction(formData: FormData): Promise<UpdateGroupMemberResult> {
  const { orgId, profileId, role } = await requireOrgContext();

  const targetProfileId = requiredField(formData, "target_profile_id");
  if (!targetProfileId) return { success: false, error: "Missing member." };

  // The arrival/departure fields belong to the rendered event (or legacy year), so the edit is
  // bound to that scope before anything is written.
  const resolved = await resolveFormScope({ orgId, profileId, role }, formData);
  if (!resolved.ok) return { success: false, error: resolved.error };
  const { scope } = resolved;

  // Only ever forward known-editable inputs. The domain allowlist is the real gate; keeping the
  // form parse narrow means a crafted extra input can't even reach it.
  const fields: LeaderEditableFields = {};
  for (const key of LEADER_EDITABLE_PROFILE_FIELDS) {
    const raw = formData.get(key);
    // An UNCHECKED checkbox is omitted from FormData entirely, so `null` is the browser's way of
    // saying "false" — not "field absent, leave alone". Read it before the null-skip below, or the
    // flag can be set but never cleared.
    if (key === "hasEpipen") {
      fields.hasEpipen = raw === "true" || raw === "on";
      continue;
    }
    if (raw === null) continue;
    if (key === "dietaryRestrictions") {
      const value = typeof raw === "string" ? raw.trim() : "";
      fields.dietaryRestrictions = value
        ? value
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
    } else if (typeof raw === "string") {
      const trimmed = raw.trim();
      (fields as Record<string, unknown>)[key] = trimmed.length > 0 ? trimmed : null;
    }
  }
  for (const key of LEADER_EDITABLE_CAMP_YEAR_FIELDS) {
    const raw = formData.get(key);
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    (fields as Record<string, unknown>)[key] = trimmed.length > 0 ? trimmed : null;
  }

  try {
    await updateGroupMemberProfile({
      leaderProfileId: profileId,
      targetProfileId,
      orgId,
      fields,
      scope: groupParticipationScope(scope),
    });
  } catch (err) {
    // ForbiddenError / ValidationError carry user-safe copy; anything else is collapsed.
    const message = err instanceof ForbiddenError || err instanceof ValidationError ? err.message : null;
    if (!message) logError(err, { action: "updateGroupMemberAction", extra: { orgId, targetProfileId } });
    return { success: false, error: message ?? "Couldn't save those changes." };
  }

  // Same best-effort notification for an edit — a member should know when their details
  // were changed on their behalf, and the audit trail in updateGroupMemberProfile records
  // exactly what changed.
  try {
    await sendPush({
      orgId,
      userIds: [targetProfileId],
      category: "member_logistics_notification",
      title: "Your group leader updated your details",
      body: "Your camp details were updated by your group leader. Open your profile to review them.",
      data: { link: "/member/profile" },
    });
  } catch (err) {
    logError(err, { action: "updateGroupMemberAction.notify", extra: { orgId, targetProfileId } });
  }

  invalidate.memberGroup();
  invalidate.memberProfile();
  if (scope.kind === "event") invalidate.eventDashboard(scope.event.id);
  return { success: true };
}

export interface SignUpGroupMemberResult {
  success: boolean;
  error?: string;
}

/**
 * Sign a group member up for a shift on their behalf (PLA-972 Slice 4) — the headline
 * member-groups capability: one leader covers the crew's shifts instead of each person
 * acting separately.
 *
 * Two independent gates, in this order:
 *  1. RELATIONSHIP — `assertLeadsGroupContaining` confirms the caller actively leads a
 *     group the target is an active member of, org-scoped. CASL cannot express this:
 *     its subjects are bare strings, so a leader passing `signup`/`Shift` for themselves
 *     would pass identically for anyone (ADR-059 rejected per-instance conditions).
 *  2. ELIGIBILITY — the shared `signUpMemberForShift` (PLA-979) runs every guard against
 *     the TARGET: their active status, their arrival/departure window, capacity, and
 *     duplicates. A leader gets no exemption from any of them.
 *
 * The signup is written with `userId` = the member and `signedUpByUserId` = the leader,
 * so the roster can show who acted.
 */
export async function signUpGroupMemberForShiftAction(formData: FormData): Promise<SignUpGroupMemberResult> {
  const { orgId, profileId, role } = await requireOrgContext();

  const targetProfileId = requiredField(formData, "target_profile_id");
  const shiftId = requiredField(formData, "shift_id");
  if (!targetProfileId) return { success: false, error: "Missing member." };
  if (!shiftId) return { success: false, error: "Missing shift." };

  // The picker listed the rendered scope's shifts; the signup is bound to that same scope.
  const resolved = await resolveFormScope({ orgId, profileId, role }, formData);
  if (!resolved.ok) return { success: false, error: resolved.error };
  const { scope } = resolved;

  try {
    await assertLeadsGroupContaining(profileId, targetProfileId, orgId);
  } catch (err) {
    // Only a ForbiddenError means "not authorized" — see the note in
    // inviteGroupMemberAction. Anything else is infrastructure and must propagate.
    if (err instanceof ForbiddenError) {
      return { success: false, error: "That member isn't in a group you lead." };
    }
    throw err;
  }

  try {
    // Event path: every guard read and the signup are bound to the event, in its time zone. The
    // annual path is bound to the rendered scope's year; the guard does not re-read it.
    await signUpMemberForShift({
      orgId,
      targetProfileId,
      actorProfileId: profileId,
      shiftId,
      ...(scope.kind === "event"
        ? { eventId: scope.event.id, timeZone: groupShiftTimeZone(scope) }
        : { annualYear: scope.year }),
    });
  } catch (err) {
    // The eligibility failures are all user-safe and actionable — "this shift is full",
    // "outside the member's attendance dates". Surface them so the leader can pick a
    // different shift rather than seeing a generic error.
    if (err instanceof ConflictError || err instanceof ValidationError || err instanceof ForbiddenError) {
      return { success: false, error: err.message };
    }
    if (err instanceof NotFoundError) return { success: false, error: "That shift isn't available." };
    logError(err, { action: "signUpGroupMemberForShiftAction", extra: { orgId, targetProfileId, shiftId } });
    return { success: false, error: "Couldn't sign them up. Try again in a moment." };
  }

  // Tell the member their leader acted for them (PLA-973). Best-effort: the signup has
  // already committed, so a notification failure must not report the signup as failed.
  try {
    await sendPush({
      orgId,
      userIds: [targetProfileId],
      category: "shift_assignment_notification",
      title: "You've been signed up for a shift",
      body: "Your group leader signed you up for a shift. Check your shifts to see the details.",
      data: { link: "/member/shifts" },
    });
  } catch (err) {
    logError(err, { action: "signUpGroupMemberForShiftAction.notify", extra: { orgId, targetProfileId } });
  }

  invalidate.memberGroup();
  invalidate.memberShifts();
  if (scope.kind === "event") invalidate.eventDashboard(scope.event.id);
  return { success: true };
}

export interface GroupLifecycleResult {
  success: boolean;
  error?: string;
}

/**
 * A member leaves the group they belong to (PLA-976).
 *
 * Opting out is immediate by construction: `assertLeadsGroupContaining` matches only
 * `status='active'` rows, so the moment this lands the leader can no longer edit the
 * member's details or sign them up for shifts. Their profile and camp membership are
 * untouched — leaving a group is not leaving the camp.
 */
export async function leaveGroupAction(): Promise<GroupLifecycleResult> {
  const { orgId, profileId } = await requireOrgContext();

  try {
    await leaveGroup(profileId, orgId);
  } catch (err) {
    // ForbiddenError carries actionable copy ("transfer leadership first"), so surface it.
    if (err instanceof ForbiddenError) return { success: false, error: err.message };
    // NotFoundError means the membership is already gone — a double-submit or a stale
    // page. "Group membership not found" is internal phrasing; say what happened.
    if (err instanceof NotFoundError) {
      return { success: false, error: "You're not in a group any more." };
    }
    logError(err, { action: "leaveGroupAction", extra: { orgId, profileId } });
    return { success: false, error: "Couldn't leave the group. Try again in a moment." };
  }

  invalidate.memberGroup();
  return { success: true };
}

/** A leader removes a member from the group they lead (PLA-976). */
export async function removeGroupMemberAction(formData: FormData): Promise<GroupLifecycleResult> {
  const { orgId, profileId } = await requireOrgContext();

  const targetProfileId = requiredField(formData, "target_profile_id");
  if (!targetProfileId) return { success: false, error: "Missing member." };

  try {
    await removeMemberFromGroup(profileId, targetProfileId, orgId);
  } catch (err) {
    // Only a ForbiddenError means "not authorized" — a bare catch would report an
    // outage as an authorization failure.
    if (err instanceof ForbiddenError) return { success: false, error: err.message };
    logError(err, { action: "removeGroupMemberAction", extra: { orgId, targetProfileId } });
    return { success: false, error: "Couldn't remove that member. Try again in a moment." };
  }

  invalidate.memberGroup();
  return { success: true };
}
