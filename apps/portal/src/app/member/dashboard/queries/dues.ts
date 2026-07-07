import { dbAdmin } from "@playa-os/db/client";
import { memberDuesStatus } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

/**
 * Whether the member has paid their base dues for the given year.
 * Returns false (not throwing) when no row exists.
 */
export async function hasPaidBaseDues(userId: string, orgId: string, year: number): Promise<boolean> {
  const rows = await dbAdmin
    .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
    .from(memberDuesStatus)
    .where(and(eq(memberDuesStatus.userId, userId), eq(memberDuesStatus.orgId, orgId), eq(memberDuesStatus.year, year)))
    .limit(1);
  return rows[0]?.hasPaidBaseDues === true;
}
