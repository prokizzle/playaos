import "server-only";
import { dbAdmin, profiles } from "@playa-os/db";
import { lockProfilesForDelete } from "@playa-os/portal-data/members/profile-delete-lock";
import { ConflictError } from "@playa-os/portal-infra/errors/errors";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";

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
    // In id order, the order every profile writer locks in (context/knowledge/patterns/
    // event-row-lock-order.md): two demotions or removals locking these rows unordered could
    // deadlock each other (40P01).
    .orderBy(asc(profiles.id))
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

export const ADMIN_CHANGED_DURING_REMOVAL = "This admin's role changed while they were being removed; try again";

/**
 * Remove an org admin. Lock order (context/knowledge/patterns/event-row-lock-order.md, playa-0i3qp.11.2.48):
 * one id-ordered pass (`lockProfilesForDelete`) over the target FOR UPDATE, the org's other super_admins
 * FOR UPDATE (for the last-super_admin count), and every profile the target referred FOR NO KEY UPDATE.
 * The delete sets those referees' `referred_by_user_id` to NULL; an application transition locks profiles
 * in id order, so a delete that reached a referee late could deadlock with it (40P01).
 *
 * The role and the super_admin set are read before the locks and re-checked under them. A target promoted
 * to super_admin in between had its fellow super_admins unlocked, so the removal refuses with
 * `ConflictError` rather than locking them late. The count uses only the super_admins this removal holds:
 * one promoted in the gap is not counted, which can only refuse, never strand the org.
 */
export async function removeAdmin(orgId: string, callerUserId: string, profileId: string): Promise<void> {
  const org = await requireOrgAccess(orgId, callerUserId);
  if (!org) throw new NotAuthorizedError();
  await dbAdmin.transaction(async (tx) => {
    const unlocked = await adminRole(tx, orgId, profileId);
    const superIds = unlocked === "super_admin" ? await superAdminIds(tx, orgId) : [];
    const locked = await lockProfilesForDelete(tx, orgId, [profileId], {
      alsoLock: superIds,
      alsoLockMode: "update",
    });
    if (locked.size === 0) throw new ValidationError("Profile not found in this organization");
    const current = await adminRole(tx, orgId, profileId);
    if (current === "super_admin" && unlocked !== "super_admin") throw new ConflictError(ADMIN_CHANGED_DURING_REMOVAL);
    if (current === "super_admin") await assertNotLastLockedSuperAdmin(tx, orgId, superIds, profileId);
    await tx.delete(profiles).where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
  });
}

type AdminTx = Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0];

/** The profile's role, refusing a profile outside the org or one that is not an admin. */
async function adminRole(tx: AdminTx, orgId: string, profileId: string): Promise<"admin" | "super_admin"> {
  const [row] = await tx
    .select({ role: profiles.role })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
    .limit(1);
  if (!row) throw new ValidationError("Profile not found in this organization");
  // Only remove existing admins, never an arbitrary member profile.
  if (row.role !== "admin" && row.role !== "super_admin")
    throw new ValidationError("Profile is not an admin of this organization");
  return row.role;
}

async function superAdminIds(tx: AdminTx, orgId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.role, "super_admin")));
  return rows.map((row) => row.id);
}

/** The last-super_admin guard, counted over the super_admin rows this removal already holds. */
async function assertNotLastLockedSuperAdmin(
  tx: AdminTx,
  orgId: string,
  heldIds: readonly string[],
  targetProfileId: string,
): Promise<void> {
  const rows = await tx
    .select({ id: profiles.id, role: profiles.role, status: profiles.status })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, [...heldIds])));
  const remaining = rows.filter(
    (row) =>
      row.id !== targetProfileId && row.role === "super_admin" && ACTIVE_ADMIN_STATUSES.includes(row.status ?? ""),
  ).length;
  if (remaining === 0) throw new ValidationError("Cannot remove or demote the last super admin of this organization");
}
