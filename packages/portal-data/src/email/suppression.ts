import { dbAdmin } from "@playa-os/db/client";
import { suppressedAddresses } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

export type SuppressionReason = "hard_bounce" | "complaint" | "manual";

function normalize(address: string): string {
  return address.trim().toLowerCase();
}

/**
 * Check if an address is suppressed for the given org.
 * Case-insensitive comparison.
 */
export async function isSuppressed(address: string, orgId: string): Promise<boolean> {
  const row = await dbAdmin.query.suppressedAddresses.findFirst({
    where: and(eq(suppressedAddresses.address, normalize(address)), eq(suppressedAddresses.orgId, orgId)),
    columns: { id: true },
  });
  return row !== null && row !== undefined;
}

/**
 * Suppress an address. Idempotent — unique constraint violations are silently ignored.
 * Propagates non-collision errors.
 */
export async function suppressAddress(
  address: string,
  orgId: string,
  reason: SuppressionReason,
  sourceEmailId?: string,
): Promise<void> {
  try {
    await dbAdmin.insert(suppressedAddresses).values({
      address: normalize(address),
      orgId,
      reason,
      sourceEmailId: sourceEmailId ?? null,
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // Already suppressed — no-op
  }
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && (err as { code: string }).code === "23505";
}
