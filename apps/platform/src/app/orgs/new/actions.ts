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

  // Provisioning is split into a Clerk-side write (createOrganization) and a
  // DB-side atomic write (org + abilities + profile in one transaction). If
  // anything after the Clerk org create throws, we compensate the Clerk org;
  // the DB transaction rolls itself back, so we never have a stranded org row.
  let clerkOrgId: string | undefined;
  try {
    // Start currentUser() in parallel with createOrganization, but await the
    // Clerk org create first — that way clerkOrgId is captured before any
    // later await can reject. If currentUser() rejects after createOrganization
    // succeeded, the catch still has clerkOrgId to compensate.
    const clerkUserPromise = currentUser();
    // Register a noop handler so a rejection between this line and the
    // await below doesn't surface as an unhandledRejection event if
    // createOrganization throws first. The original promise is still
    // awaited (and re-throws) on line below — Node only emits
    // unhandledRejection for promises that have NO handler attached.
    clerkUserPromise.catch(() => {
      // intentional noop — see comment above
    });
    const clerkOrg = await clerk.organizations.createOrganization({ name, createdBy: userId });
    clerkOrgId = clerkOrg.id;
    const clerkUser = await clerkUserPromise;

    // Build features JSONB from preset
    const featureAbility = buildPresetFeatures(preset as OrgPreset);
    const features = featureAbility.rules.reduce(
      (acc, rule) => {
        acc[rule.subject as string] = !rule.inverted;
        return acc;
      },
      {} as Record<string, boolean>,
    );

    const ownerEmail = clerkUser?.emailAddresses?.[0]?.emailAddress ?? "";

    // One atomic write block: org insert + abilities seed + owner profile.
    // If any of the three throws, postgres rolls back the entire txn — we
    // never have to write a manual compensation path that deletes the org
    // row after a partial-success state. (That manual path would fail at
    // the DB level anyway: the profiles_org_id_organizations_id_fk in
    // packages/db/src/schema/schema.ts has no on-delete action while
    // profiles.org_id is `notNull()`, so deleting an org with an existing
    // profile row is blocked by the FK constraint.)
    await db.transaction(async (tx) => {
      const [org] = await tx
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

      // Keep writes sequential inside the transaction. They share the same
      // transaction connection, so Promise.all provides no useful parallelism
      // and can depend on driver-specific statement pipelining behavior.
      await seedOrgAbilities(org.id, tx);
      await tx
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
    });

    // Send org invitations (best-effort, in parallel). allSettled keeps the
    // existing semantic that one failing invite doesn't abort the others —
    // and because allSettled never rejects, a per-invite failure can't
    // propagate to trigger rollback of an otherwise successful provisioning.
    const inviteResults = await Promise.allSettled(
      invites.map((invite) =>
        clerk.organizations.createOrganizationInvitation({
          organizationId: clerkOrg.id,
          emailAddress: invite.email,
          // Both inviteSchema roles ("admin", "super_admin") are admin tiers
          // and need Clerk's "org:admin" role to manage members; mapping
          // "admin" to "org:member" silently demoted them.
          role: "org:admin",
        }),
      ),
    );
    // Surface rejected invites to ops — allSettled swallows them otherwise,
    // and "I sent invites but one of them silently failed" is hard to debug
    // from a user report. Per-invite log line includes the email so support
    // can tell the owner which invite to retry; Sentry picks up the console
    // signal via the existing capture.
    const failedInvites = inviteResults
      .map((result, index) => ({ result, email: invites[index]?.email }))
      .filter(
        (entry): entry is { result: PromiseRejectedResult; email: string } =>
          entry.result.status === "rejected" && typeof entry.email === "string",
      );
    if (failedInvites.length > 0) {
      // biome-ignore lint/suspicious/noConsole: server-side ops signal (Sentry picks this up)
      console.error(
        "[createOrg]",
        `${failedInvites.length}/${invites.length} invite(s) failed for org ${clerkOrg.id}:`,
        failedInvites.map(({ email, result }) => ({ email, reason: result.reason })),
      );
    }
  } catch (err) {
    // Surface the original failure to ops before attempting compensation —
    // a generic user-facing message would otherwise hide the root cause.
    // biome-ignore lint/suspicious/noConsole: server-side ops signal (Sentry picks this up)
    console.error("[createOrg]", "provisioning failed", err);

    // Only the Clerk org needs explicit compensation — the DB transaction
    // rolls itself back on throw, so there's no half-written org row.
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
