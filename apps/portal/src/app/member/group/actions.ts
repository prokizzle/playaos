"use server";

import { dbAdmin } from "@playa-os/db/client";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { addMemberToGroup } from "@playa-os/portal-data/queries/member-groups-ingest";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";

import { enqueueInviteEmail } from "@/lib/members/invite-email";

export interface AddGroupMemberResult {
  success: boolean;
  error?: string;
  /** True when a brand-new profile was created AND the invite email was enqueued. */
  invited?: boolean;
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
