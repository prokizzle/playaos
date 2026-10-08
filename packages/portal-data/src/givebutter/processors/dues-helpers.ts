/**
 * Shared dues-categorization helpers for the Givebutter webhook processors
 * (ticket.created + transaction.succeeded). Extracted from process-ticket.ts
 * (PLA-823) so process-payment.ts can reuse them without duplication.
 */

import type { dbAdmin as DbType } from "@playa-os/db/client";
import { feeTiers } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

type Tx = Parameters<Parameters<(typeof DbType)["transaction"]>[0]>[0];

export type DuesType =
  | "base_dues"
  | "rv_30amp"
  | "rv_50amp"
  | "donation"
  | "other"
  | "standard_dues"
  | "supporter_dues"
  | "patron_dues"
  | "tier_dues";

const TIER_DUES_SLUGS = ["base_dues", "standard_dues", "supporter_dues", "patron_dues"] as const;

export function categorizeLineItem(title: string): string {
  const text = title.toLowerCase();
  if (text.includes("base") && text.includes("dues")) return "base_dues";
  if (text.includes("donat") || text.includes("gift")) return "donation";
  if (text.includes("rv") || text.includes("amp") || text.includes("trailer")) return "rv_dues";
  return "other";
}

/**
 * Determines the specific dues_type enum value from a line-item / ticket title.
 * Maps to the PostgreSQL enum: base_dues, standard_dues, supporter_dues,
 * patron_dues, rv_30amp, rv_50amp, donation, other.
 */
export function determineDuesType(title: string): DuesType {
  const text = title.toLowerCase();
  // Dues tiers (check specific tiers before generic "base")
  if (text.includes("patron")) return "patron_dues";
  if (text.includes("supporter")) return "supporter_dues";
  if (text.includes("standard")) return "standard_dues";
  if (text.includes("base") && text.includes("dues")) return "base_dues";
  // RV add-ons
  if (text.includes("50") && (text.includes("amp") || text.includes("rv"))) return "rv_50amp";
  if (text.includes("30") && (text.includes("amp") || text.includes("rv"))) return "rv_30amp";
  if (text.includes("rv") || text.includes("trailer")) return "rv_30amp"; // Default RV to 30amp
  // Other
  if (text.includes("donat") || text.includes("gift")) return "donation";
  return "other";
}

/**
 * Resolve fee_tier_id for tier dues. Preserves the specific duesType (e.g. base_dues)
 * and only adds the fee_tier_id pointer when a matching tier row exists — the
 * dues_summary / member_dues_status views filter on the specific enum values, so the
 * original enum must survive (PLA-235). The fee_tiers UNIQUE constraint includes
 * org_id, so scope the lookup by org_id to avoid cross-tenant pointers.
 */
export async function resolveTierDues(
  tx: Tx,
  duesType: DuesType,
  year: number,
  orgId: string,
): Promise<{ duesType: DuesType; feeTierId: string | null }> {
  if (!TIER_DUES_SLUGS.includes(duesType as (typeof TIER_DUES_SLUGS)[number])) {
    return { duesType, feeTierId: null };
  }
  // The base tier's fee_tiers name is `base_dues` itself (D2); the other tiers drop the suffix.
  const slug = duesType === "base_dues" ? "base_dues" : (duesType as string).replace(/_dues$/, "");
  const [ft] = await tx
    .select({ id: feeTiers.id })
    .from(feeTiers)
    .where(and(eq(feeTiers.name, slug), eq(feeTiers.year, year), eq(feeTiers.orgId, orgId)))
    .limit(1);
  return { duesType, feeTierId: ft?.id ?? null };
}
