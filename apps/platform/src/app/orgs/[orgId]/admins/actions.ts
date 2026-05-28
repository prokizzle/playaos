"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import type { LimitName } from "@playa-os/db";
import { db, profiles, runWithCapGate, statusCountsAgainstAdminCap, statusCountsAgainstMemberCap } from "@playa-os/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { inviteAuthAppUser } from "@/lib/auth-app-client";
import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import { changeAdminRole, removeAdmin } from "./data";

export type ActionResult = { success: true } | { success: false; error: string };

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

interface InviteAdminInput {
  email: string;
  firstName: string;
  lastName: string;
  role: "admin" | "super_admin";
}

function toError(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}

// Server actions are callable endpoints, so validate the payload at the boundary rather
// than trusting the UI form to enforce shape.
const inviteAdminSchema = z.object({
  email: z.string().email(),
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
  role: z.enum(["admin", "super_admin"]),
});

export async function inviteAdminAction(orgId: string, input: InviteAdminInput): Promise<ActionResult> {
  try {
    const parsed = inviteAdminSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const { email, firstName, lastName, role } = parsed.data;
    const user = await requirePlatformUser();
    const org = await requireOrgAccess(orgId, user.id);
    if (!org) return { success: false, error: "You don't have access to this organization." };

    // invite_sent profiles do NOT consume the member/admin cap by design:
    // MEMBER_CAP_STATUSES / ADMIN_CAP_STATUSES are ["approved","active"] only, so a
    // pending invite holds no slot until activation. Both predicates are therefore
    // false for "invite_sent" and limitNames is empty; runWithCapGate is still used
    // for its per-org lock (serialises the email dup-check below). The admin cap MUST be
    // enforced when the invite is ACTIVATED (invite_sent → active/approved) in the
    // login-completion/activation path — a tracked follow-up outside this admin-management
    // slice; otherwise inviting N+1 admins and letting them activate bypasses the admin cap
    // (the PR #158 member-cap-bypass class). The predicate calls are kept verbatim so the
    // accounting stays in lockstep with @playa-os/db if a counted status is ever used.
    const limitNames: LimitName[] = [];
    if (statusCountsAgainstMemberCap("invite_sent")) limitNames.push("members");
    if (statusCountsAgainstAdminCap("invite_sent")) limitNames.push("admins");

    const profileId = crypto.randomUUID();
    await runWithCapGate(orgId, limitNames, async (tx) => {
      const [existing] = await tx
        .select({ id: profiles.id, status: profiles.status, supabaseUserId: profiles.supabaseUserId })
        .from(profiles)
        .where(and(eq(profiles.email, email), eq(profiles.orgId, orgId)))
        .limit(1);
      if (existing) {
        // Allow re-inviting over an ORPHANED invite: a prior invite whose Supabase
        // provisioning failed (rolled back, or whose rollback delete itself failed) leaves
        // an invite_sent row with no supabaseUserId. Without this, that stale row would
        // permanently block re-invites to the same email. A profile that has a
        // supabaseUserId (successfully invited/activated) or any other status is a real conflict.
        if (existing.status === "invite_sent" && !existing.supabaseUserId) {
          await tx.delete(profiles).where(and(eq(profiles.id, existing.id), eq(profiles.orgId, orgId)));
        } else {
          throw new Error("A user with this email already exists in this organization");
        }
      }
      await tx.insert(profiles).values({
        id: profileId,
        email,
        firstName,
        lastName,
        role,
        status: "invite_sent",
        orgId,
        referralCode: crypto.randomUUID().slice(0, 8),
      });
      // No onConflictDoNothing: the email conflict is already handled above, so any
      // remaining unique violation (e.g. referralCode) is a real error that must surface
      // and roll back rather than be silently dropped (which would report a phantom success).
    });

    // Provision the Supabase account via the apps/auth invite endpoint (HTTP).
    // On failure, roll back the just-created profile (the profiles_status_check
    // constraint forbids an "invite_failed" status, so deletion is the recovery).
    try {
      const invited = await inviteAuthAppUser({ email, redirectTo: `https://${BASE_DOMAIN}` });
      if (invited.userId) {
        await db
          .update(profiles)
          .set({ supabaseUserId: invited.userId })
          .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
      }
    } catch (err) {
      // Best-effort rollback of the just-created invite_sent profile; surface the
      // original invite error even if this cleanup delete itself fails.
      try {
        await db.delete(profiles).where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
      } catch {
        // swallow — the original `err` is the actionable failure
      }
      throw err;
    }

    revalidatePath(`/orgs/${orgId}/admins`);
    return { success: true };
  } catch (err) {
    // Let Next's control-flow errors (e.g. requirePlatformUser → redirect("/login"))
    // propagate instead of being flattened into a { success: false } message.
    unstable_rethrow(err);
    return { success: false, error: toError(err) };
  }
}

export async function changeAdminRoleAction(
  orgId: string,
  profileId: string,
  role: "admin" | "super_admin" | "member",
): Promise<ActionResult> {
  try {
    const user = await requirePlatformUser();
    await changeAdminRole(orgId, user.id, profileId, role);
    revalidatePath(`/orgs/${orgId}/admins`);
    return { success: true };
  } catch (err) {
    // Let Next's control-flow errors (e.g. requirePlatformUser → redirect("/login"))
    // propagate instead of being flattened into a { success: false } message.
    unstable_rethrow(err);
    return { success: false, error: toError(err) };
  }
}

export async function removeAdminAction(orgId: string, profileId: string): Promise<ActionResult> {
  try {
    const user = await requirePlatformUser();
    await removeAdmin(orgId, user.id, profileId);
    revalidatePath(`/orgs/${orgId}/admins`);
    return { success: true };
  } catch (err) {
    // Let Next's control-flow errors (e.g. requirePlatformUser → redirect("/login"))
    // propagate instead of being flattened into a { success: false } message.
    unstable_rethrow(err);
    return { success: false, error: toError(err) };
  }
}
