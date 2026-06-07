import { db } from "@playa-os/db/client";
import { campKeys } from "@playa-os/db/schema";

import { randomBytes } from "node:crypto";

/**
 * Generate a cryptographically random camp key with the pk_live_ prefix.
 * Format: pk_live_ + 32 hex chars (like Stripe's pk_live_* keys).
 */
function generateCampKey(): string {
  const random = randomBytes(32).toString("hex").slice(0, 32);
  return `pk_live_${random}`;
}

/**
 * Provision a default camp key for an org. Safe to call multiple times —
 * retries with a new random key on the unlikely event of a collision.
 */
export async function provisionCampKey(orgId: string, name = "Default"): Promise<string> {
  // Retry loop for unique constraint collisions (vanishingly rare but possible).
  for (let attempt = 0; attempt < 3; attempt++) {
    const key = generateCampKey();
    try {
      await db.insert(campKeys).values({ orgId, key, name });
      return key;
    } catch {
      // Unique violation — regenerate and retry
      if (attempt === 2) throw new Error("Failed to generate unique camp key after 3 attempts");
    }
  }
  throw new Error("Failed to generate unique camp key");
}

/**
 * Get the first active camp key for an org. Returns null if none exist.
 */
export async function getActiveCampKey(orgId: string): Promise<string | null> {
  const row = await db.query.campKeys.findFirst({
    where: (keys, { and, eq, isNull }) => and(eq(keys.orgId, orgId), isNull(keys.revokedAt)),
    columns: { key: true },
    orderBy: (keys, { asc }) => [asc(keys.createdAt)],
  });
  return row?.key ?? null;
}
