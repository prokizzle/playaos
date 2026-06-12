"use server";

import { db } from "@playa-os/db/client";
import { organizations } from "@playa-os/db/schema";
import { insertOrgSchema } from "@playa-os/db/schemas";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache/invalidate";
import { ForbiddenError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { eq } from "drizzle-orm";
import { z } from "zod/v4";

// Derived from generated org schema — column existence is verified at compile time.
// .extend() adds URL and length constraints that are business rules, not DB constraints.
const updateBrandingSchema = insertOrgSchema
  .pick({ logoUrl: true, heroUrl: true, tagline: true, description: true })
  .extend({
    logoUrl: z.string().url().nullable(),
    heroUrl: z.string().url().nullable(),
    tagline: z.string().max(120).nullable(),
    description: z.string().max(500).nullable(),
  });

export type BrandingInput = z.infer<typeof updateBrandingSchema>;

export async function updateBranding(input: BrandingInput) {
  return withErrorHandling(
    async () => {
      const { orgId, role } = await requireOrgContext();
      if (role !== "admin" && role !== "super_admin") {
        throw new ForbiddenError("Only admins can update branding");
      }

      const parsed = updateBrandingSchema.parse(input);

      await db
        .update(organizations)
        .set({
          logoUrl: parsed.logoUrl,
          heroUrl: parsed.heroUrl,
          tagline: parsed.tagline,
          description: parsed.description,
        })
        .where(eq(organizations.id, orgId));

      invalidate.settingsBranding();
    },
    { action: "updateBranding" },
  );
}
