import { dbAdmin } from "@playa-os/db/client";
import { campKeys } from "@playa-os/db/schema";
import { sql } from "drizzle-orm";

import { randomBytes } from "node:crypto";

/**
 * Generate a cryptographically random camp key with the pk_live_ prefix.
 * Format: pk_live_ + 32 hex chars (like Stripe's pk_live_* keys).
 */
function generateCampKey(): string {
  const random = randomBytes(16).toString("hex");
  return `pk_live_${random}`;
}

/**
 * Provision a default camp key for an org. Retries on unique constraint
 * collisions (vanishingly rare). Propagates non-collision errors immediately.
 */
export async function provisionCampKey(orgId: string, name = "Default"): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const key = generateCampKey();
    try {
      await dbAdmin.insert(campKeys).values({ orgId, key, name });
      return key;
    } catch (err) {
      // Only retry on unique key collisions (23505); propagate everything else.
      if (isUniqueViolation(err)) {
        if (attempt === 2) throw new Error("Failed to generate unique camp key after 3 attempts");
        continue;
      }
      throw err;
    }
  }
  throw new Error("Failed to generate unique camp key");
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && (err as { code: string }).code === "23505";
}

/**
 * Get the first active camp key for an org. Returns null if none exist.
 */
export async function getActiveCampKey(orgId: string): Promise<string | null> {
  const row = await dbAdmin.query.campKeys.findFirst({
    where: (keys, { and, eq, isNull }) => and(eq(keys.orgId, orgId), isNull(keys.revokedAt)),
    columns: { key: true },
    orderBy: (keys, { asc }) => [asc(keys.createdAt)],
  });
  return row?.key ?? null;
}

/** Return an active key, creating one for organizations provisioned before camp keys existed. */
export async function getOrProvisionCampKey(orgId: string): Promise<string> {
  return dbAdmin.transaction(async (tx) => {
    // Serialize legacy lazy provisioning per org so concurrent /apply requests
    // cannot create multiple active keys for the same organization.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${orgId}, 0))`);
    const existing = await tx.query.campKeys.findFirst({
      where: (keys, { and, eq, isNull }) => and(eq(keys.orgId, orgId), isNull(keys.revokedAt)),
      columns: { key: true },
      orderBy: (keys, { asc }) => [asc(keys.createdAt)],
    });
    if (existing) return existing.key;

    const key = generateCampKey();
    await tx.insert(campKeys).values({ orgId, key, name: "Default" });
    return key;
  });
}
