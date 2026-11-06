"use server";

import type { OrgPreset } from "@playa-os/casl";
import { buildPresetFeatures, seedOrgAbilities } from "@playa-os/casl";
import { campKeys, dbAdmin, insertOrgSchema, organizations, PLANS, profiles, seedDefaultChecklist } from "@playa-os/db";
import { count, eq } from "drizzle-orm";
import { z } from "zod/v4";

import { getPlatformUser } from "@/lib/platform-auth";

import crypto, { randomBytes } from "node:crypto";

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
    "nonprofit",
    "operations",
    "lite",
    "other",
  ]),
});

const RESERVED = new Set(["app", "www", "api", "studio", "status", "docs", "help", "admin"]);

export async function createOrg(
  formData: FormData,
): Promise<{ success: true; slug: string } | { success: false; error: unknown }> {
  const user = await getPlatformUser();
  if (!user) return { success: false, error: "Not authenticated" };

  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { success: false, error: parsed.error.flatten() };

  const { name, slug, preset } = parsed.data;

  if (RESERVED.has(slug)) return { success: false, error: { slug: "This slug is reserved" } };

  // Check slug availability
  const existing = await dbAdmin.query.organizations.findFirst({
    where: eq(organizations.slug, slug),
    columns: { id: true },
  });
  if (existing) return { success: false, error: { slug: "This slug is already taken" } };

  // Check if user has reached org creation limit (new orgs always start on free plan)
  const [orgCountRow] = await dbAdmin
    .select({ count: count() })
    .from(organizations)
    .where(eq(organizations.ownerSupabaseUserId, user.id));
  const existingOrgCount = orgCountRow?.count ?? 0;
  const freePlan = PLANS.free;
  if (existingOrgCount >= freePlan.maxCamps) {
    return {
      success: false,
      error: `Your account can create up to ${freePlan.maxCamps} organization${freePlan.maxCamps === 1 ? "" : "s"} on the Free plan. Upgrade an existing organization to create more.`,
    };
  }

  try {
    // Build features JSONB from preset
    const featureAbility = buildPresetFeatures(preset as OrgPreset);
    const features = featureAbility.rules.reduce(
      (acc, rule) => {
        acc[rule.subject as string] = !rule.inverted;
        return acc;
      },
      {} as Record<string, boolean>,
    );

    // One atomic write block: org insert + abilities seed + owner profile.
    // If any of the three throws, postgres rolls back the entire txn — we
    // never have to write a manual compensation path that deletes the org
    // row after a partial-success state. (That manual path would fail at
    // the DB level anyway: the profiles_org_id_organizations_id_fk in
    // packages/db/src/schema/schema.ts has no on-delete action while
    // profiles.org_id is `notNull()`, so deleting an org with an existing
    // profile row is blocked by the FK constraint.)
    await dbAdmin.transaction(async (tx) => {
      const [org] = await tx
        .insert(organizations)
        .values({
          name,
          slug,
          preset,
          features,
          plan: "free",
          ownerSupabaseUserId: user.id,
        })
        .returning();

      // Keep writes sequential inside the transaction. They share the same
      // transaction connection, so Promise.all provides no useful parallelism
      // and can depend on driver-specific statement pipelining behavior.
      await seedOrgAbilities(org.id, tx);
      // Provision the default checklist so every org starts with a full
      // template it can customize. Seeded in the same atomic block. The
      // packing list needs no seeding — new orgs compose against the live
      // packing template instead of copying it.
      await seedDefaultChecklist(org.id, tx);
      // PLA-393: auto-provision a default camp key on org creation.
      await tx.insert(campKeys).values({
        orgId: org.id,
        key: `pk_live_${randomBytes(16).toString("hex")}`,
        name: "Default",
      });
      await tx
        .insert(profiles)
        .values({
          id: crypto.randomUUID(),
          supabaseUserId: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          referralCode: crypto.randomUUID().slice(0, 8),
          orgId: org.id,
          role: "super_admin",
          status: "active",
        })
        .onConflictDoNothing();
    });
  } catch (err) {
    // Surface the original failure to ops before attempting compensation —
    // a generic user-facing message would otherwise hide the root cause.
    // biome-ignore lint/suspicious/noConsole: server-side ops signal (Sentry picks this up)
    console.error("[createOrg]", "provisioning failed", err);

    return {
      success: false,
      error: "Failed to provision organization. Please try again — if the problem persists, contact support.",
    };
  }

  return { success: true, slug };
}
