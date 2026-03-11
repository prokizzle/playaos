"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";

import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache/invalidate";
import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";

const updateBrandingSchema = z.object({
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
        throw new Error("Only admins can update branding");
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
