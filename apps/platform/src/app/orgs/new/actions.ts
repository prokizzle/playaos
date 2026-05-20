"use server";

import { auth, clerkClient, currentUser } from "@clerk/nextjs/server";
import type { OrgPreset } from "@playa-os/casl";
import { buildPresetFeatures, seedOrgAbilities } from "@playa-os/casl";
import { db, insertOrgSchema, organizations, PLANS, profiles } from "@playa-os/db";
import { count, eq } from "drizzle-orm";
import { z } from "zod/v4";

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

  const clerk = await clerkClient();

  // Provisioning needs to be atomic: if any step after a side effect lands
  // (Clerk org create, DB org insert, abilities seed, profile insert) throws,
  // compensate everything that did land so we don't leave Clerk-DB orphans
  // or DB-only rows referencing an unreachable Clerk record. Compensation
  // is best-effort — its own failures are logged but never mask the original
  // provisioning error.
  let clerkOrgId: string | undefined;
  let orgId: string | undefined;
  try {
    const clerkOrg = await clerk.organizations.createOrganization({ name, createdBy: userId });
    clerkOrgId = clerkOrg.id;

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
    orgId = org.id;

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

    // Send org invitations (best-effort). Inside the outer try so clerkOrg.id
    // stays in scope, but each invite has its own try/catch — a failing invite
    // can't propagate and trigger the rollback.
    for (const invite of invites) {
      try {
        await clerk.organizations.createOrganizationInvitation({
          organizationId: clerkOrg.id,
          emailAddress: invite.email,
          // Both inviteSchema roles ("admin", "super_admin") are admin tiers
          // and need Clerk's "org:admin" role to manage members; mapping
          // "admin" to "org:member" silently demoted them.
          role: "org:admin",
        });
      } catch {
        // Non-fatal
      }
    }
  } catch (err) {
    // Surface the original failure to ops before attempting compensation —
    // a generic user-facing message would otherwise hide the root cause.
    // biome-ignore lint/suspicious/noConsole: server-side ops signal (Sentry picks this up)
    console.error("[createOrg]", "provisioning failed", err);

    // Compensate the DB row first. orgAbilities + profiles cascade on org
    // delete (FK ON DELETE CASCADE per packages/db/src/schema/schema.ts).
    if (orgId) {
      try {
        await db.delete(organizations).where(eq(organizations.id, orgId));
      } catch (deleteErr) {
        // biome-ignore lint/suspicious/noConsole: server-side ops signal
        console.error("[createOrg]", "DB rollback failed for org", orgId, deleteErr);
      }
    }
    // Compensate the Clerk org. Order doesn't matter for correctness; both
    // sides are independent records and the DB has FK self-cleanup.
    if (clerkOrgId) {
      try {
        await clerk.organizations.deleteOrganization(clerkOrgId);
      } catch (deleteErr) {
        // biome-ignore lint/suspicious/noConsole: server-side ops signal
        console.error("[createOrg]", "Clerk rollback failed for", clerkOrgId, deleteErr);
      }
    }
    return {
      success: false,
      error: "Failed to provision organization. Please try again — if the problem persists, contact support.",
    };
  }

  return { success: true, slug };
}
