"use server";

import { dbAdmin } from "@playa-os/db/client";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import {
  LEADER_EDITABLE_CAMP_YEAR_FIELDS,
  LEADER_EDITABLE_PROFILE_FIELDS,
  type LeaderEditableFields,
  updateGroupMemberProfile,
} from "@playa-os/portal-data/queries/member-groups-edit";
import { addMemberToGroup } from "@playa-os/portal-data/queries/member-groups-ingest";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";

import { enqueueInviteEmail } from "@/lib/members/invite-email";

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

  const email = requiredField(formData, "email");
  const firstName = requiredField(formData, "first_name");
  const lastName = requiredField(formData, "last_name");
  if (!email) return { success: false, error: "Email is required." };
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

  let invited = false;
  if (result.value.created) {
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
 * Leader edits a group member's logistics/contact info (PLA-971 Slice 3).
 *
 * Both boundaries live in the domain fn: `assertLeadsGroupContaining` (relationship, org-scoped)
 * and the server-side field allowlist, which REJECTS anything outside it rather than silently
 * dropping it. This action only shapes form input — it never decides what may be written.
 */
export async function updateGroupMemberAction(formData: FormData): Promise<UpdateGroupMemberResult> {
  const { orgId, profileId } = await requireOrgContext();

  const targetProfileId = requiredField(formData, "target_profile_id");
  if (!targetProfileId) return { success: false, error: "Missing member." };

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
    await updateGroupMemberProfile({ leaderProfileId: profileId, targetProfileId, orgId, fields });
  } catch (err) {
    // ForbiddenError / ValidationError carry user-safe copy; anything else is collapsed.
    const message = err instanceof ForbiddenError || err instanceof ValidationError ? err.message : null;
    if (!message) logError(err, { action: "updateGroupMemberAction", extra: { orgId, targetProfileId } });
    return { success: false, error: message ?? "Couldn't save those changes." };
  }

  invalidate.memberGroup();
  invalidate.memberProfile();
  return { success: true };
}
