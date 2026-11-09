"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import type { LimitName } from "@playa-os/db";
import {
  activateAdminInvitesForSupabaseUser,
  dbAdmin,
  profiles,
  runWithCapGate,
  statusCountsAgainstAdminCap,
  statusCountsAgainstMemberCap,
} from "@playa-os/db";
import { lockProfilesForDelete } from "@playa-os/portal-data/members/profile-delete-lock";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { inviteAuthAppUser } from "@/lib/auth-app-client";
import { AUTH_APP_URL } from "@/lib/auth-app-url";
import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import { changeAdminRole, removeAdmin } from "./data";

export type ActionResult = { success: true } | { success: false; error: string };

interface InviteAdminInput {
  email: string;
  firstName: string;
  lastName: string;
  role: "admin" | "super_admin";
}

function toError(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}

// Snapshot of a pre-existing profile we convert in place, so a failed invite can
// restore it. Named so the rollback can re-annotate a local and sidestep the
// closure-assignment narrowing (the field is only assigned inside runWithCapGate).
// Matches the select column types: firstName/lastName are notNull; role/status/
// supabaseUserId are nullable.
type ReusedProfile = {
  id: string;
  role: string | null;
  status: string | null;
  firstName: string;
  lastName: string;
  supabaseUserId: string | null;
};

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

    let profileId = crypto.randomUUID();
    // When we reuse a pre-existing pre-activation profile (rather than inserting a
    // fresh one), capture its prior state so a later provisioning failure can
    // restore the row instead of deleting data we did not create.
    const rollback: { reused: ReusedProfile | null } = { reused: null };
    await runWithCapGate(orgId, limitNames, async (tx) => {
      const [existing] = await tx
        .select({
          id: profiles.id,
          status: profiles.status,
          role: profiles.role,
          firstName: profiles.firstName,
          lastName: profiles.lastName,
          supabaseUserId: profiles.supabaseUserId,
        })
        .from(profiles)
        .where(and(eq(profiles.email, email), eq(profiles.orgId, orgId)))
        .limit(1);
      if (existing) {
        // A profile in a cap-consuming status (approved/active) is a real conflict:
        // that person already has a live membership in this org, so making them an
        // admin is a role change (changeAdminRole), not a fresh invite. Reuse the
        // cap predicates so this stays in lockstep with @playa-os/db's status sets.
        const existingStatus = existing.status ?? "";
        if (statusCountsAgainstMemberCap(existingStatus) || statusCountsAgainstAdminCap(existingStatus)) {
          throw new Error("A user with this email already exists in this organization");
        }
        // Otherwise the existing row is pre-activation — an orphaned invite whose
        // Supabase provisioning failed, or a pending applicant auto-created by the
        // application→profile sync trigger. Convert it into this admin invite IN
        // PLACE so the row id (and any application records linked to it) survive,
        // rather than blocking. Reset supabaseUserId so provisioning re-links cleanly.
        profileId = existing.id;
        rollback.reused = existing;
        await tx
          .update(profiles)
          .set({ firstName, lastName, role, status: "invite_sent", supabaseUserId: null })
          .where(and(eq(profiles.id, existing.id), eq(profiles.orgId, orgId)));
        return;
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
      // No onConflictDoNothing: the email conflict is handled above, so any remaining
      // unique violation (e.g. referralCode) is a real error that must surface and
      // roll back rather than be silently dropped (which would report a phantom success).
    });

    // Provision the Supabase account via the apps/auth invite endpoint (HTTP).
    // On failure, roll back the just-created profile (the profiles_status_check
    // constraint forbids an "invite_failed" status, so deletion is the recovery).
    try {
      const invited = await inviteAuthAppUser({ email, redirectTo: `${AUTH_APP_URL}/accept-invite` });
      if (invited.userId) {
        await dbAdmin
          .update(profiles)
          .set({ supabaseUserId: invited.userId })
          .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
        if (invited.existed) {
          await activateAdminInvitesForSupabaseUser({ supabaseUserId: invited.userId, orgId });
        }
      }
    } catch (err) {
      // Best-effort rollback; surface the original invite error even if cleanup fails.
      // Read from the object property (declared type) rather than a closure-narrowed
      // local, so TS keeps the union here — the field is only assigned inside the gate.
      const snapshot = rollback.reused;
      try {
        if (snapshot) {
          // We converted a pre-existing profile in place — RESTORE it, don't delete.
          // Deleting here would destroy the applicant's row (and any records linked
          // to it) that existed before this invite attempt.
          await dbAdmin
            .update(profiles)
            .set({
              firstName: snapshot.firstName,
              lastName: snapshot.lastName,
              role: snapshot.role,
              status: snapshot.status,
              supabaseUserId: snapshot.supabaseUserId,
            })
            .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
        } else {
          // We inserted a fresh row — deleting it is the correct recovery (the
          // profiles_status_check constraint forbids an "invite_failed" status). Lock it and any
          // profile it referred first, in id order, like every profile delete (playa-0i3qp.11.2.48).
          await dbAdmin.transaction(async (tx) => {
            await lockProfilesForDelete(tx, orgId, [profileId]);
            await tx.delete(profiles).where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
          });
        }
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
