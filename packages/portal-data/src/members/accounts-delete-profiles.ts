import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { ConflictError } from "@playa-os/portal-infra/errors";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

/** Only unclaimed placeholder rows can be deleted; global accounts are never removed. */
import { getProfileReferences } from "./account-profile-references";
import { lockProfilesForDelete } from "./profile-delete-lock";

export async function deleteProfiles(orgId: string, profileIds: string[]) {
  const ids = [...new Set(profileIds)];
  if (!ids.length) return { deleted: 0 };
  return dbAdmin.transaction(async (tx) => {
    const eligible = and(
      eq(profiles.orgId, orgId),
      inArray(profiles.id, ids),
      isNull(profiles.supabaseUserId),
      sql`lower(${profiles.firstName}) = 'new'`,
      sql`lower(${profiles.lastName}) = 'user'`,
      sql`coalesce(${profiles.role}, '') <> 'super_admin'`,
    );
    // The eligible set and its referees, in one id-ordered pass (the delete sets the referees'
    // referred_by_user_id to NULL).
    await lockProfilesForDelete(tx, orgId, ids);
    const rows = await tx.select({ id: profiles.id }).from(profiles).where(eligible);
    if (rows.length !== ids.length)
      throw new ConflictError("Only unclaimed placeholder profiles in this camp can be deleted");
    const references = await getProfileReferences(tx);
    for (const reference of references) {
      const table = sql`${sql.identifier("public")}.${sql.identifier(reference.table_name)}`;
      const column = sql.identifier(reference.column_name);
      const [history] = await tx.execute<{ count: number }>(
        sql`select count(*)::int as count from ${table} where ${column} in (${sql.join(
          ids.map((id) => sql`${id}::uuid`),
          sql`,`,
        )})`,
      );
      if (history?.count)
        throw new ConflictError(
          `Resolve the profile's ${reference.table_name} records before deleting; camp history cannot be discarded.`,
        );
    }
    // ADR-096 financial attribution remains protected by the database RESTRICT FK.
    const deleted = await tx.delete(profiles).where(eligible).returning({ id: profiles.id });
    return { deleted: deleted.length };
  });
}
