import type { DbSchema } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import {
  assertValidProfileStatus,
  assertValidProfileTransition,
  ContractError,
  type ProfileStatus,
} from "@playa-os/portal-data/contracts";
import {
  checkPlanLimit,
  PlanLimitError,
  statusCountsAgainstAdminCap,
  statusCountsAgainstMemberCap,
} from "@playa-os/portal-data/gates/plan-limits";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { buildSupabaseUserMetadata, isDuplicateSupabaseUserError } from "@playa-os/portal-infra/supabase/admin";
import { createServiceClient } from "@playa-os/portal-infra/supabase/server";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

const ASSIGNABLE_MEMBER_ROLES = ["member", "admin", "super_admin"] as const;
type AssignableRole = (typeof ASSIGNABLE_MEMBER_ROLES)[number];

function isAssignableMemberRole(role: unknown): role is AssignableRole {
  return typeof role === "string" && (ASSIGNABLE_MEMBER_ROLES as readonly string[]).includes(role);
}

export type MemberWriteErrorCode = "validation" | "not_found" | "conflict" | "plan_limit" | "internal";

export type MemberWriteResult<T> = { ok: true; value: T } | { ok: false; code: MemberWriteErrorCode; error: string };

export interface CreateMemberInput {
  db: PostgresJsDatabase<DbSchema>;
  orgId: string;
  actorProfileId: string;
  firstName: string;
  lastName: string;
  /** `null` for a roster member with no address on file (ADR-060) — no auth user is created. */
  email: string | null;
  phone?: string | null;
  role?: AssignableRole;
  status?: string;
}

export interface UpdateMemberInput {
  db: PostgresJsDatabase<DbSchema>;
  orgId: string;
  actorProfileId: string;
  profileId: string;
  firstName?: string;
  lastName?: string;
  phone?: string | null;
}

async function createSupabaseUser(email: string, firstName: string, lastName: string): Promise<string> {
  const supabase = createServiceClient();
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: buildSupabaseUserMetadata(firstName, lastName),
  });
  if (error) {
    if (isDuplicateSupabaseUserError(error)) {
      throw new MemberConflict("A user with this email already exists");
    }
    throw new Error(error.message || "Failed to create user");
  }
  if (!data.user?.id) throw new Error("Failed to create user");
  return data.user.id;
}

async function deleteSupabaseUser(supabaseUserId: string): Promise<void> {
  const supabase = createServiceClient();
  const { error } = await supabase.auth.admin.deleteUser(supabaseUserId);
  if (error) {
    const message = error.message?.toLowerCase() ?? "";
    if (message.includes("not found") || message.includes("does not exist")) return;
    throw new Error(error.message || "Failed to delete user");
  }
}

class MemberConflict extends Error {}

/**
 * Create a member (PLA-489). Parameterized by `orgId` so it can be invoked from
 * the admin embed API at src/app/api/embed/v1/admin/members/route.ts. Mirrors
 * the internal `inviteUser` admin action (apps/portal/.../members/actions.ts):
 * gates against the org's plan caps before any external auth write, provisions
 * a Supabase auth user, inserts the org-scoped profile, and compensates the
 * auth user on DB failure. There is no hard-delete counterpart.
 */
export async function createMemberForOrg(input: CreateMemberInput): Promise<MemberWriteResult<{ profileId: string }>> {
  const { db, orgId } = input;
  const role: AssignableRole = input.role ?? "member";
  const status = input.status ?? "active";

  if (!isAssignableMemberRole(role)) {
    return {
      ok: false,
      code: "validation",
      error: `Invalid role. Must be one of: ${ASSIGNABLE_MEMBER_ROLES.join(", ")}`,
    };
  }
  try {
    assertValidProfileStatus(status);
  } catch {
    return { ok: false, code: "validation", error: `Invalid status: ${status}` };
  }

  try {
    // Fail-closed against plan caps before any external auth write.
    if (statusCountsAgainstMemberCap(status)) {
      await checkPlanLimit(orgId, "members");
    }
    if ((role === "admin" || role === "super_admin") && statusCountsAgainstAdminCap(status)) {
      await checkPlanLimit(orgId, "admins");
    }

    // No address means no auth user: Supabase identifies users by email, and this
    // person may never sign in at all (ADR-060). `profiles.supabase_user_id` is
    // nullable with a PARTIAL unique index precisely so account-less profiles are a
    // first-class state, so the profile is created on its own.
    const supabaseUserId = input.email ? await createSupabaseUser(input.email, input.firstName, input.lastName) : null;

    const profileId = crypto.randomUUID();
    try {
      const [inserted] = await db
        .insert(profiles)
        .values({
          id: profileId,
          supabaseUserId,
          email: input.email,
          firstName: input.firstName,
          lastName: input.lastName,
          phone: input.phone ?? null,
          role,
          status,
          orgId,
          referralCode: crypto.randomUUID().slice(0, 8),
        })
        .onConflictDoNothing()
        .returning({ id: profiles.id });
      if (!inserted) {
        throw new MemberConflict("A profile with this email or referral code already exists");
      }
    } catch (dbError) {
      // Only compensate when an auth user was actually created.
      if (supabaseUserId) {
        try {
          await deleteSupabaseUser(supabaseUserId);
        } catch {
          // Compensation failed — surface the original error below.
        }
      }
      throw dbError;
    }

    return { ok: true, value: { profileId } };
  } catch (err) {
    if (err instanceof PlanLimitError) return { ok: false, code: "plan_limit", error: err.message };
    if (err instanceof MemberConflict) return { ok: false, code: "conflict", error: err.message };
    logError(err, { action: "members/admin/createMemberForOrg", extra: { orgId } });
    return { ok: false, code: "internal", error: "Failed to create member" };
  }
}

/**
 * Partial update of a member's editable profile fields (PLA-489). Mirrors the
 * internal `updateProfile` admin action; scoped to `orgId`.
 */
export async function updateMemberForOrg(input: UpdateMemberInput): Promise<MemberWriteResult<{ profileId: string }>> {
  const { db, orgId, profileId } = input;

  const updates: Partial<typeof profiles.$inferInsert> = {};
  if (input.firstName !== undefined) updates.firstName = input.firstName;
  if (input.lastName !== undefined) updates.lastName = input.lastName;
  if (input.phone !== undefined) updates.phone = input.phone;

  try {
    const existing = await db.query.profiles.findFirst({
      columns: { id: true },
      where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    });
    if (!existing) return { ok: false, code: "not_found", error: "Member not found" };

    if (Object.keys(updates).length > 0) {
      await db
        .update(profiles)
        .set(updates)
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
    }

    return { ok: true, value: { profileId } };
  } catch (err) {
    logError(err, { action: "members/admin/updateMemberForOrg", extra: { orgId, profileId } });
    return { ok: false, code: "internal", error: "Failed to update member" };
  }
}

/**
 * Soft-deactivate a member by transitioning their profile status to `inactive`
 * (PLA-489). No hard-delete — the profile + auth user are preserved. Validates
 * the profile state-machine transition; scoped to `orgId`.
 */
export async function deactivateMemberForOrg(input: {
  db: PostgresJsDatabase<DbSchema>;
  orgId: string;
  actorProfileId: string;
  profileId: string;
}): Promise<MemberWriteResult<{ profileId: string; status: "inactive" }>> {
  const { db, orgId, profileId } = input;

  try {
    const existing = await db.query.profiles.findFirst({
      columns: { status: true },
      where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    });
    if (!existing) return { ok: false, code: "not_found", error: "Member not found" };

    assertValidProfileTransition((existing.status ?? null) as ProfileStatus | null, "inactive");

    await db
      .update(profiles)
      .set({ status: "inactive" })
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));

    return { ok: true, value: { profileId, status: "inactive" } };
  } catch (err) {
    // assertValidProfileTransition throws ContractError for an illegal transition.
    if (err instanceof ContractError) {
      return { ok: false, code: "validation", error: err.message };
    }
    logError(err, { action: "members/admin/deactivateMemberForOrg", extra: { orgId, profileId } });
    return { ok: false, code: "internal", error: "Failed to deactivate member" };
  }
}
