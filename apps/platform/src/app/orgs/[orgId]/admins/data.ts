import "server-only";
import { dbAdmin, profiles } from "@playa-os/db";
import { and, desc, eq, inArray, ne } from "drizzle-orm";

import { requireOrgAccess } from "@/lib/platform-auth";

export interface OrgAdminRow {
  id: string;
  name: string | null;
  email: string | null;
  role: string | null;
  status: string | null;
}

// A super_admin only "covers" the org if they can actually administer it, so a
// never-accepted invite_sent profile does NOT count toward the last-super_admin guard —
// otherwise the sole active super_admin could be removed while only a pending invite
// remains, stranding the org with zero usable super_admins.
const ACTIVE_ADMIN_STATUSES = ["active", "approved"];

export class NotAuthorizedError extends Error {
  readonly code = "not_authorized" as const;
  constructor() {
    // Human-readable: this message is surfaced directly to the user via the action result.
    super("You don't have access to this organization.");
    this.name = "NotAuthorizedError";
  }
}
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export async function listOrgAdmins(orgId: string): Promise<OrgAdminRow[]> {
  return (
    dbAdmin
      .select({
        id: profiles.id,
        name: profiles.name,
        email: profiles.email,
        role: profiles.role,
        status: profiles.status,
      })
      .from(profiles)
      // Exclude invite_sent: a pending admin invite belongs under "Pending invites" only,
      // not also in the active Admins table (the two lists must not overlap).
      .where(
        and(
          eq(profiles.orgId, orgId),
          inArray(profiles.role, ["admin", "super_admin"]),
          ne(profiles.status, "invite_sent"),
        ),
      )
      .orderBy(desc(profiles.createdAt))
  );
}

export async function listPendingInvites(orgId: string): Promise<OrgAdminRow[]> {
  return (
    dbAdmin
      .select({
        id: profiles.id,
        name: profiles.name,
        email: profiles.email,
        role: profiles.role,
        status: profiles.status,
      })
      .from(profiles)
      // Admin invites only — invite_sent is also used by applicant/member flows, which must
      // not surface in the Admins UI.
      .where(
        and(
          eq(profiles.orgId, orgId),
          eq(profiles.status, "invite_sent"),
          inArray(profiles.role, ["admin", "super_admin"]),
        ),
      )
      .orderBy(desc(profiles.createdAt))
  );
}

// Runs inside a transaction with the org's super_admin rows locked FOR UPDATE so the
// count + the caller's mutation are atomic — two concurrent demotions/removals can't each
// observe the other as the "remaining" super_admin and strand the org (TOCTOU).
async function assertNotLastSuperAdmin(
  tx: Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0],
  orgId: string,
  targetProfileId: string,
): Promise<void> {
  // Lock ALL of the org's super_admin rows (not just the others): locking only the other
  // rows lets two concurrent demotions/removals of different super_admins acquire disjoint
  // locks and both proceed, stranding the org with zero. Counting excludes the target.
  const supers = await tx
    .select({ id: profiles.id, status: profiles.status })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.role, "super_admin")))
    .for("update");
  const remaining = supers.filter(
    (row) => row.id !== targetProfileId && ACTIVE_ADMIN_STATUSES.includes(row.status ?? ""),
  ).length;
  if (remaining === 0) throw new ValidationError("Cannot remove or demote the last super admin of this organization");
}

export async function changeAdminRole(
  orgId: string,
  callerUserId: string,
  profileId: string,
  role: "admin" | "super_admin" | "member",
): Promise<void> {
  const org = await requireOrgAccess(orgId, callerUserId);
  if (!org) throw new NotAuthorizedError();
  await dbAdmin.transaction(async (tx) => {
    const [current] = await tx
      .select({ role: profiles.role })
      .from(profiles)
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
      .limit(1);
    if (!current) throw new ValidationError("Profile not found in this organization");
    // Only operate on existing admins — blocks promoting an arbitrary member to admin via
    // this endpoint (which would also sidestep the admin cap).
    if (current.role !== "admin" && current.role !== "super_admin")
      throw new ValidationError("Profile is not an admin of this organization");
    if (current.role === "super_admin" && role !== "super_admin") await assertNotLastSuperAdmin(tx, orgId, profileId);
    // NOTE: this only re-grades existing admins (guarded above), so it can't grow the admin
    // count past the plan cap. Admin-cap enforcement on invite ACTIVATION (invite_sent →
    // active/approved) remains a tracked follow-up — see actions.ts (the PR #158 bypass class).
    await tx
      .update(profiles)
      .set({ role })
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
  });
}

export async function removeAdmin(orgId: string, callerUserId: string, profileId: string): Promise<void> {
  const org = await requireOrgAccess(orgId, callerUserId);
  if (!org) throw new NotAuthorizedError();
  await dbAdmin.transaction(async (tx) => {
    const [current] = await tx
      .select({ role: profiles.role })
      .from(profiles)
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
      .limit(1);
    if (!current) throw new ValidationError("Profile not found in this organization");
    // Only remove existing admins, never an arbitrary member profile.
    if (current.role !== "admin" && current.role !== "super_admin")
      throw new ValidationError("Profile is not an admin of this organization");
    if (current.role === "super_admin") await assertNotLastSuperAdmin(tx, orgId, profileId);
    await tx.delete(profiles).where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
  });
}
