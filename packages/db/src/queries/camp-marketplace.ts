import { and, desc, eq, sql } from "drizzle-orm";

import { dbRls } from "../client";
import { checkPlanLimit } from "../plan-limits";
import { buildRlsToken } from "../rls";
import { listings } from "../schema/schema";
import type { CreateListingInput, PublicListing } from "./public-marketplace";

/** A member acting inside a specific camp (org) — the RLS + gate context. */
export interface CampListingContext {
  supabaseUserId: string;
  orgId: string;
}

const CAMP_COLUMNS = {
  id: listings.id,
  category: listings.category,
  subcategory: listings.subcategory,
  title: listings.title,
  body: listings.body,
  price: listings.price,
  location: listings.location,
  createdAt: listings.createdAt,
} as const;

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 50;

/**
 * Create a camp-scoped, members-only listing (PLA-873). Gated by the
 * `campScopedMarketplace` plan feature — throws PlanLimitError on a plan without
 * it. Runs under the member's RLS token so `listings_insert_own` binds the row
 * to (user_id, org_id).
 */
export async function createCampListing(ctx: CampListingContext, input: CreateListingInput): Promise<{ id: string }> {
  await checkPlanLimit(ctx.orgId, "campScopedMarketplace");

  const [row] = await dbRls.rls(buildRlsToken(ctx), (tx) =>
    tx
      .insert(listings)
      .values({
        userId: ctx.supabaseUserId,
        orgId: ctx.orgId,
        scope: "camp",
        category: input.category,
        subcategory: input.subcategory ?? null,
        title: input.title,
        body: input.body,
        price: input.price ?? null,
        location: input.location ?? null,
        replyEmail: input.replyEmail,
      })
      .returning({ id: listings.id }),
  );
  if (!row) throw new Error("createCampListing: insert returned no row");
  return row;
}

/**
 * Browse a camp's members-only listings (PLA-873). Gated by
 * `campScopedMarketplace`. The explicit `scope='camp'` + `org_id` filter is
 * REQUIRED, not just belt-and-suspenders: SELECT policies are OR'd, and
 * `listings_select_own` exposes the caller's OWN rows regardless of scope/org,
 * so without the org filter a member's own listing from another camp could
 * bleed into this camp's browse. Optional category; optional `query` runs FTS.
 */
export async function listCampListings(
  ctx: CampListingContext,
  opts: { category?: string; query?: string; limit?: number; offset?: number } = {},
): Promise<PublicListing[]> {
  await checkPlanLimit(ctx.orgId, "campScopedMarketplace");

  const limit = Math.min(Math.max(1, opts.limit ?? DEFAULT_LIMIT), MAX_LIMIT);
  const offset = Math.max(0, opts.offset ?? 0);

  const filters = [eq(listings.status, "active"), eq(listings.scope, "camp"), eq(listings.orgId, ctx.orgId)];
  if (opts.category) {
    filters.push(eq(listings.category, opts.category));
  }

  return dbRls.rls(buildRlsToken(ctx), (tx) => {
    const query = opts.query?.trim();
    if (query) {
      const tsquery = sql`websearch_to_tsquery('english', ${query})`;
      return tx
        .select(CAMP_COLUMNS)
        .from(listings)
        .where(and(...filters, sql`${listings.searchVector} @@ ${tsquery}`))
        .orderBy(desc(sql`ts_rank(${listings.searchVector}, ${tsquery})`), desc(listings.createdAt))
        .limit(limit)
        .offset(offset);
    }
    return tx
      .select(CAMP_COLUMNS)
      .from(listings)
      .where(and(...filters))
      .orderBy(desc(listings.createdAt))
      .limit(limit)
      .offset(offset);
  });
}
