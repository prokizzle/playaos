import { and, eq, inArray, sql } from "drizzle-orm";

import { dbAdmin } from "./client";
import { checkPlanLimit } from "./plan-limits";
import { organizations, profiles } from "./schema/schema";
import type { Tx } from "./tx";

const ADMIN_ROLES = ["admin", "super_admin"] as const;

export interface ActivateAdminInvitesInput {
  supabaseUserId: string;
  orgId?: string;
}

export interface ActivatedAdminInvite {
  profileId: string;
  orgId: string;
}

async function findPendingOrgIds(tx: Tx, supabaseUserId: string, orgId?: string): Promise<string[]> {
  const pendingOrgs = await tx
    .select({ orgId: profiles.orgId })
    .from(profiles)
    .where(
      and(
        eq(profiles.supabaseUserId, supabaseUserId),
        ...(orgId ? [eq(profiles.orgId, orgId)] : []),
        eq(profiles.status, "invite_sent"),
        inArray(profiles.role, ADMIN_ROLES),
      ),
    );

  return [...new Set(pendingOrgs.map((row) => row.orgId))].sort();
}

async function lockOrg(tx: Tx, orgId: string): Promise<void> {
  const [orgRow] = await tx.execute(sql`SELECT id FROM ${organizations} WHERE id = ${orgId} FOR UPDATE`);
  if (!orgRow) throw new Error(`Organization not found: ${orgId}`);
}

async function activateOrgAdminInvites(tx: Tx, supabaseUserId: string, orgId: string): Promise<ActivatedAdminInvite[]> {
  const pending = await tx
    .select({ profileId: profiles.id, orgId: profiles.orgId })
    .from(profiles)
    .where(
      and(
        eq(profiles.supabaseUserId, supabaseUserId),
        eq(profiles.orgId, orgId),
        eq(profiles.status, "invite_sent"),
        inArray(profiles.role, ADMIN_ROLES),
      ),
    );

  if (pending.length === 0) return [];

  await checkPlanLimit(orgId, "members", tx);
  await checkPlanLimit(orgId, "admins", tx);

  await tx
    .update(profiles)
    .set({ status: "active" })
    .where(
      and(
        eq(profiles.supabaseUserId, supabaseUserId),
        eq(profiles.orgId, orgId),
        eq(profiles.status, "invite_sent"),
        inArray(profiles.role, ADMIN_ROLES),
      ),
    );

  return pending;
}

export async function activateAdminInvitesForSupabaseUser({
  supabaseUserId,
  orgId,
}: ActivateAdminInvitesInput): Promise<ActivatedAdminInvite[]> {
  return dbAdmin.transaction(async (tx) => {
    const planTx = tx as Tx;
    const orgIds = await findPendingOrgIds(planTx, supabaseUserId, orgId);
    const activated: ActivatedAdminInvite[] = [];

    for (const pendingOrgId of orgIds) {
      await lockOrg(planTx, pendingOrgId);
      const rows = await activateOrgAdminInvites(planTx, supabaseUserId, pendingOrgId);
      activated.push(...rows);
    }

    return activated;
  });
}
