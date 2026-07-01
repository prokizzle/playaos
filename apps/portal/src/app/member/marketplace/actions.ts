"use server";

import { createCampListing } from "@playa-os/db";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { z } from "zod";

const LISTING_CATEGORIES = [
  "for_sale",
  "free",
  "wanted",
  "services",
  "gigs",
  "housing",
  "lost_found",
  "rides",
  "community",
  "missed_connections",
] as const;

const listingSchema = z.object({
  category: z.enum(LISTING_CATEGORIES),
  title: z.string().trim().min(1).max(100),
  body: z.string().trim().min(1).max(5000),
  replyEmail: z.string().trim().email(),
  price: z.coerce.number().int().nonnegative().max(1_000_000).optional(),
  location: z.string().trim().max(200).optional(),
  subcategory: z.string().trim().max(100).optional(),
});

/**
 * Post a camp-scoped, members-only listing. The `campScopedMarketplace` plan gate
 * is enforced inside createCampListing → withErrorHandling maps the PlanLimitError
 * to `{ success: false, code: "PLAN_LIMIT", error }` for the form to display.
 */
export async function createCampListingAction(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, supabaseUserId } = await requireOrgContext();
      const parsed = listingSchema.safeParse({
        category: formData.get("category"),
        title: formData.get("title"),
        body: formData.get("body"),
        replyEmail: formData.get("replyEmail"),
        price: (formData.get("price") as string) || undefined,
        location: (formData.get("location") as string) || undefined,
        subcategory: (formData.get("subcategory") as string) || undefined,
      });
      // Throw a ValidationError (not a raw ZodError) so withErrorHandling surfaces the
      // specific message instead of the generic "Something went wrong" UNKNOWN bucket.
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid listing.");
      }
      const { id } = await createCampListing({ supabaseUserId, orgId }, parsed.data);
      invalidate.memberMarketplace();
      return { id };
    },
    { action: "createCampListing" },
  );
}
