import { dbAdmin } from "@playa-os/db/client";
import { feeTiers, givebutterTierMappings } from "@playa-os/db/schema";
import { and, eq, isNull } from "drizzle-orm";

/**
 * The scope a scholarship discount code belongs to (ADR-132): an event, or an annual year. Each
 * resolves to its own Base Dues tier, so a code never lands in another scope's Givebutter campaign.
 */
export type ScholarshipCodeScope = { eventId: string } | { year: number };

export interface ScholarshipTierMapping {
  feeTierId: string;
  campaignId: string;
  itemId: string | null;
}

/**
 * The Givebutter campaign and item mapped to a scope's active Base Dues tier (playa-0i3qp.11.4.12).
 * An event reads its own tier; a year reads only that year's annual tier, never an event's Base Dues
 * tier that keeps its year. No mapping returns null: the caller keeps the code local-only. There is
 * deliberately no org-wide fallback to "the first mapping of any kind".
 */
export async function resolveScholarshipTierMapping(
  orgId: string,
  scope: ScholarshipCodeScope,
): Promise<ScholarshipTierMapping | null> {
  const [mapping] = await dbAdmin
    .select({
      feeTierId: givebutterTierMappings.feeTierId,
      campaignId: givebutterTierMappings.campaignId,
      itemId: givebutterTierMappings.itemId,
    })
    .from(givebutterTierMappings)
    .innerJoin(feeTiers, and(eq(feeTiers.id, givebutterTierMappings.feeTierId), eq(feeTiers.orgId, orgId)))
    .where(
      and(
        eq(givebutterTierMappings.orgId, orgId),
        "eventId" in scope
          ? eq(feeTiers.eventId, scope.eventId)
          : and(eq(feeTiers.year, scope.year), isNull(feeTiers.eventId)),
        eq(feeTiers.name, "base_dues"),
        eq(feeTiers.isActive, true),
      ),
    )
    .limit(1);
  return mapping ?? null;
}

/** A stable key for grouping codes by scope, e.g. `event:<id>` or `year:2041`. */
export function scholarshipScopeKey(scope: ScholarshipCodeScope): string {
  return "eventId" in scope ? `event:${scope.eventId}` : `year:${scope.year}`;
}
