import { flagLegacyMirrorWrite } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { accountMergeLogs, profiles } from "@playa-os/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq, inArray, sql } from "drizzle-orm";

// These references identify the subject/beneficiary, rather than a historical actor.
import { getProfileReferences } from "./account-profile-references";
import { lockProfilesForDelete } from "./profile-delete-lock";

const TRANSFERABLE = new Set([
  "applications.user_id",
  "member_camp_years.user_id",
  "dues_payments.user_id",
  "dues_payments.paid_by_user_id",
  "payments.user_id",
]);
/** Camp profile remediation never deletes or rewrites global Auth identities/resources. */
export async function mergeCampProfiles(orgId: string, actorId: string, primaryId: string, duplicateId: string) {
  if (primaryId === duplicateId) throw new ValidationError("Cannot merge a profile with itself");
  if (actorId === duplicateId) throw new ConflictError("You cannot merge away your own profile");
  try {
    return await dbAdmin.transaction(async (tx) => {
      // One id-ordered pass over the duplicate, its referees (the delete sets their
      // referred_by_user_id to NULL) and the survivor. The survivor takes FOR UPDATE because the
      // auth transfer below may change its supabase_user_id, a unique-key column.
      await lockProfilesForDelete(tx, orgId, [duplicateId], { alsoLock: [primaryId], alsoLockMode: "update" });
      const rows = await tx
        .select()
        .from(profiles)
        .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, [primaryId, duplicateId])));
      const primary = rows.find((row) => row.id === primaryId);
      const duplicate = rows.find((row) => row.id === duplicateId);
      if (!primary || !duplicate) throw new NotFoundError("Profile");
      if (primary.supabaseUserId && duplicate.supabaseUserId && primary.supabaseUserId !== duplicate.supabaseUserId)
        throw new ConflictError(
          "These profiles use different sign-in accounts. Resolve their account linkage before merging camp profiles.",
        );
      if (duplicate.role === "super_admin" && primary.role !== "super_admin")
        throw new ConflictError("Keep the super admin profile as the primary account");
      // Detect every FK before any delete, including future schema additions. Unknown
      // history must be resolved explicitly; a cascade is never considered a transfer.
      const references = await getProfileReferences(tx);
      for (const reference of references) {
        const table = sql`${sql.identifier("public")}.${sql.identifier(reference.table_name)}`;
        const column = sql.identifier(reference.column_name);
        const [dependent] = await tx.execute<{ count: number; foreign_count: number }>(
          sql`select count(*)::int as count, ${reference.has_org ? sql`count(*) filter (where org_id is distinct from ${orgId}::uuid)::int` : sql`0`} as foreign_count from ${table} where ${column} = ${duplicateId}::uuid`,
        );
        if (!dependent?.count) continue;
        if (dependent.foreign_count)
          throw new ConflictError(
            "This profile has records belonging to another camp; resolve their attribution before merging.",
          );
        if (!reference.has_org || !TRANSFERABLE.has(`${reference.table_name}.${reference.column_name}`))
          throw new ConflictError(
            `Resolve the duplicate's ${reference.table_name} records before merging; their history cannot be discarded.`,
          );
        if (reference.table_name === "member_camp_years") await flagLegacyMirrorWrite(tx);
        await tx.execute(
          sql`update ${table} set ${column} = ${primaryId}::uuid where ${column} = ${duplicateId}::uuid and org_id = ${orgId}::uuid`,
        );
      }
      if (!primary.supabaseUserId && duplicate.supabaseUserId) {
        await tx
          .update(profiles)
          .set({ supabaseUserId: null })
          .where(and(eq(profiles.orgId, orgId), eq(profiles.id, duplicateId)));
        await tx
          .update(profiles)
          .set({ supabaseUserId: duplicate.supabaseUserId })
          .where(and(eq(profiles.orgId, orgId), eq(profiles.id, primaryId)));
      }
      await tx.insert(accountMergeLogs).values({
        orgId,
        primaryProfileId: primaryId,
        mergedBy: actorId,
        mergedProfileEmail: duplicate.email,
        mergedAuthProvider: duplicate.supabaseUserId ? "supabase" : null,
        details: {
          duplicateProfileId: duplicateId,
          authTransferred: !primary.supabaseUserId && Boolean(duplicate.supabaseUserId),
          globalIdentityChanged: false,
        },
      });
      await tx.delete(profiles).where(and(eq(profiles.orgId, orgId), eq(profiles.id, duplicateId)));
      return {
        authTransferred: !primary.supabaseUserId && Boolean(duplicate.supabaseUserId),
        primaryProfileId: primaryId,
        mergedProfileEmail: duplicate.email,
      };
    });
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
    if (code === "23505" || code === "23503")
      throw new ConflictError(
        "These profiles have conflicting camp records. Resolve overlapping applications, camp years or financial attribution before merging.",
      );
    throw error;
  }
}
