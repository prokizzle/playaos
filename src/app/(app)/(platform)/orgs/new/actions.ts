"use server";

import { auth, clerkClient, currentUser } from "@clerk/nextjs/server";
import { count, eq } from "drizzle-orm";
import { z } from "zod/v4";

import { PLANS } from "@/config/plans";
import type { OrgPreset } from "@/lib/casl/presets";
import { buildPresetFeatures } from "@/lib/casl/presets";
import { seedOrgAbilities } from "@/lib/casl/seed-org-abilities";
import { db } from "@/lib/drizzle";
import { organizations, profiles } from "@/lib/drizzle/schema/schema";
import { insertOrgSchema } from "@/lib/drizzle/schemas/organizations";

import crypto from "node:crypto";

// Derived from generated org schema — name and slug are verified against DB column definitions.
// .extend() adds length, regex, and preset enum constraints (business rules, not DB constraints).
const schema = insertOrgSchema.pick({ name: true, slug: true }).extend({
  name: z.string().min(2).max(80),
  slug: z
    .string()
    .min(2)
    .max(30)
    .regex(/^[a-z0-9-]+$/, "Slug must be lowercase letters, numbers, and hyphens only"),
  preset: z.enum([
    "theme_camp",
    "art_car",
    "mutant_vehicle",
    "festival_camp",
    "regional_camp",
    "membership",
    "operations",
    "lite",
    "other",
  ]),
});

const inviteSchema = z.object({
  email: z.string().email(),
  role: z.enum(["admin", "super_admin"]),
});

const RESERVED = new Set(["app", "www", "api", "studio", "status", "docs", "help", "admin"]);

export async function createOrg(
  formData: FormData,
): Promise<{ success: true; slug: string } | { success: false; error: unknown }> {
  const { userId } = await auth();
  if (!userId) return { success: false, error: "Not authenticated" };

  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { success: false, error: parsed.error.flatten() };

  const { name, slug, preset } = parsed.data;

  const invitesRaw = formData.get("invites");
  const invites: { email: string; role: string }[] = [];
  if (invitesRaw && typeof invitesRaw === "string") {
    try {
      const parsed_invites = JSON.parse(invitesRaw);
      if (Array.isArray(parsed_invites)) {
        for (const invite of parsed_invites) {
          const result = inviteSchema.safeParse(invite);
          if (result.success) invites.push(result.data);
        }
      }
    } catch {
      // Ignore malformed invites
    }
  }

  if (RESERVED.has(slug)) return { success: false, error: { slug: "This slug is reserved" } };

  // Check slug availability
  const existing = await db.query.organizations.findFirst({
    where: eq(organizations.slug, slug),
    columns: { id: true },
  });
  if (existing) return { success: false, error: { slug: "This slug is already taken" } };

  // Check if user has reached org creation limit (new orgs always start on free plan)
  const [orgCountRow] = await db
    .select({ count: count() })
    .from(organizations)
    .where(eq(organizations.ownerClerkUserId, userId));
  const existingOrgCount = orgCountRow?.count ?? 0;
  const freePlan = PLANS.free;
  if (existingOrgCount >= freePlan.maxCamps) {
    return {
      success: false,
      error: `Your account can create up to ${freePlan.maxCamps} organization${freePlan.maxCamps === 1 ? "" : "s"} on the Free plan. Upgrade an existing organization to create more.`,
    };
  }

  // Create Clerk organization
  const clerk = await clerkClient();
  const clerkOrg = await clerk.organizations.createOrganization({ name, createdBy: userId });

  // Build features JSONB from preset
  const featureAbility = buildPresetFeatures(preset as OrgPreset);
  const features = featureAbility.rules.reduce(
    (acc, rule) => {
      acc[rule.subject as string] = !rule.inverted;
      return acc;
    },
    {} as Record<string, boolean>,
  );

  // Insert org row
  const [org] = await db
    .insert(organizations)
    .values({
      clerkOrgId: clerkOrg.id,
      name,
      slug,
      preset,
      features,
      plan: "free",
      ownerClerkUserId: userId,
    })
    .returning();

  // Seed default CASL role abilities
  await seedOrgAbilities(org.id);

  // Create owner's admin profile in the new org
  const clerkUser = await currentUser();
  const ownerEmail = clerkUser?.emailAddresses?.[0]?.emailAddress ?? "";
  await db
    .insert(profiles)
    .values({
      id: crypto.randomUUID(),
      clerkUserId: userId,
      email: ownerEmail,
      firstName: clerkUser?.firstName ?? "",
      lastName: clerkUser?.lastName ?? "",
      referralCode: crypto.randomUUID().slice(0, 8),
      orgId: org.id,
      role: "super_admin",
      status: "active",
    })
    .onConflictDoNothing();

  // Send org invitations (best-effort)
  for (const invite of invites) {
    try {
      await clerk.organizations.createOrganizationInvitation({
        organizationId: clerkOrg.id,
        emailAddress: invite.email,
        role: invite.role === "super_admin" ? "org:admin" : "org:member",
      });
    } catch {
      // Non-fatal
    }
  }

  return { success: true, slug };
}
