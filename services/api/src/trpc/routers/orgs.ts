import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { organizations, orgIntegrations, profiles } from "../../../../../packages/db/src/schema/schema.js";
import { ConflictError } from "../../lib/errors.js";
import { protectedProcedure, router } from "../trpc.js";

/**
 * Orgs router — organization creation, settings, and integrations.
 *
 * Sources:
 *   - src/app/(app)/(platform)/orgs/new/actions.ts
 *   - src/app/(app)/(platform)/orgs/[orgId]/settings/actions.ts
 *   - src/app/(app)/(platform)/orgs/[orgId]/integrations/actions.ts
 */

const RESERVED_SLUGS = new Set(["app", "www", "api", "studio", "status", "docs", "help", "admin"]);

export const orgsRouter = router({
  // ── Org creation (src/app/(app)/(platform)/orgs/new/actions.ts) ──

  /** Port from orgs/new/actions.ts — createOrg */
  create: protectedProcedure
    .input(
      z.object({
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
        invites: z
          .array(
            z.object({
              email: z.string().email(),
              role: z.enum(["admin", "super_admin"]),
            }),
          )
          .optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const { name, slug, preset } = input;

      // Check reserved slugs
      if (RESERVED_SLUGS.has(slug)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "This slug is reserved",
        });
      }

      // Check slug availability
      const [existing] = await ctx.db
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.slug, slug))
        .limit(1);

      if (existing) {
        throw new ConflictError("This slug is already taken");
      }

      // TODO: Create Cognito user group for this org

      // Insert org row
      const [org] = await ctx.db
        .insert(organizations)
        .values({
          clerkOrgId: "", // Will be replaced by Cognito group ID
          name,
          slug,
          preset,
          features: {},
          plan: "free",
          ownerSupabaseUserId: ctx.user.sub,
        })
        .returning();

      // TODO: Seed default CASL role abilities (seedOrgAbilities) — needs migration of CASL layer

      // Create owner's super_admin profile in the new org
      const profileId = crypto.randomUUID();
      await ctx.db
        .insert(profiles)
        .values({
          id: profileId,
          supabaseUserId: ctx.user.sub,
          email: ctx.user.email,
          firstName: "",
          lastName: "",
          referralCode: crypto.randomUUID().slice(0, 8),
          orgId: org.id,
          role: "super_admin",
          status: "active",
        })
        .onConflictDoNothing();

      // TODO: Send org invitations via SES/workers service (best-effort)
      // input.invites would be iterated and invitation emails sent

      return { success: true, slug, orgId: org.id };
    }),

  // ── Org settings (src/app/(app)/(platform)/orgs/[orgId]/settings/actions.ts) ──

  /** Port from orgs/[orgId]/settings/actions.ts — saveCustomDomain */
  saveCustomDomain: protectedProcedure
    .input(
      z.object({
        customDomain: z.string().min(4).max(253),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // TODO: Check plan limit for custom domain feature

      // Save to DB
      await ctx.db
        .update(organizations)
        .set({ customDomain: input.customDomain })
        .where(eq(organizations.id, ctx.orgId));

      // TODO: Register domain with Route53/CloudFront (replaces Vercel addVercelDomain)

      return {
        success: true,
        instructions: {
          cname: { type: "CNAME", name: "@", value: "cname.vercel-dns.com" },
        },
      };
    }),

  // ── Integrations (src/app/(app)/(platform)/orgs/[orgId]/integrations/actions.ts) ──

  /** Port from orgs/[orgId]/integrations/actions.ts — saveResendIntegration */
  saveResendIntegration: protectedProcedure
    .input(
      z.object({
        apiKey: z.string().min(1).startsWith("re_"),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // TODO: Encrypt credentials via KMS (replaces encryptCredentials)
      // For now, store as plaintext JSON — MUST be replaced before production
      const credentials = { apiKey: input.apiKey };

      // Upsert: the unique index uses COALESCE so onConflictDoUpdate won't work directly
      const [existing] = await ctx.db
        .select({ id: orgIntegrations.id })
        .from(orgIntegrations)
        .where(and(eq(orgIntegrations.orgId, ctx.orgId), eq(orgIntegrations.provider, "resend")))
        .limit(1);

      if (existing) {
        await ctx.db
          .update(orgIntegrations)
          .set({
            credentials,
            isActive: true,
            verifiedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })
          .where(eq(orgIntegrations.id, existing.id));
      } else {
        await ctx.db.insert(orgIntegrations).values({
          orgId: ctx.orgId,
          scope: "org",
          provider: "resend",
          credentials,
          isActive: true,
          verifiedAt: new Date().toISOString(),
        });
      }

      return { success: true };
    }),

  /** Port from orgs/[orgId]/integrations/actions.ts — saveSmtpIntegration */
  saveSmtpIntegration: protectedProcedure
    .input(
      z.object({
        host: z.string().min(1),
        port: z.number().int().positive(),
        secure: z.boolean().default(false),
        user: z.string().min(1),
        pass: z.string().min(1),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // TODO: Encrypt credentials via KMS (replaces encryptCredentials)
      // For now, store as plaintext JSON — MUST be replaced before production
      const credentials = {
        host: input.host,
        port: input.port,
        secure: input.secure,
        user: input.user,
        pass: input.pass,
      };

      // Upsert: the unique index uses COALESCE so onConflictDoUpdate won't work directly
      const [existing] = await ctx.db
        .select({ id: orgIntegrations.id })
        .from(orgIntegrations)
        .where(and(eq(orgIntegrations.orgId, ctx.orgId), eq(orgIntegrations.provider, "smtp")))
        .limit(1);

      if (existing) {
        await ctx.db
          .update(orgIntegrations)
          .set({
            credentials,
            isActive: true,
            verifiedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })
          .where(eq(orgIntegrations.id, existing.id));
      } else {
        await ctx.db.insert(orgIntegrations).values({
          orgId: ctx.orgId,
          scope: "org",
          provider: "smtp",
          credentials,
          isActive: true,
          verifiedAt: new Date().toISOString(),
        });
      }

      return { success: true };
    }),

  /** Port from orgs/[orgId]/integrations/actions.ts — registerResendDomain */
  registerResendDomain: protectedProcedure
    .input(
      z.object({
        domain: z
          .string()
          .min(1)
          .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // TODO: Replace Resend domain creation with SES domain identity verification
      // The SES API call would be: ses.verifyDomainIdentity({ Domain: input.domain })
      // For now, create the integration record with pending status

      const metadata = {
        verificationStatus: "pending",
        dnsRecords: [],
        domainName: input.domain,
      };

      // Upsert: the unique index uses COALESCE so onConflictDoUpdate won't work directly
      const [existing] = await ctx.db
        .select({ id: orgIntegrations.id })
        .from(orgIntegrations)
        .where(and(eq(orgIntegrations.orgId, ctx.orgId), eq(orgIntegrations.provider, "resend")))
        .limit(1);

      if (existing) {
        await ctx.db
          .update(orgIntegrations)
          .set({
            metadata,
            isActive: false,
            updatedAt: new Date().toISOString(),
          })
          .where(eq(orgIntegrations.id, existing.id));
      } else {
        await ctx.db.insert(orgIntegrations).values({
          orgId: ctx.orgId,
          scope: "org",
          provider: "resend",
          credentials: {},
          metadata,
          isActive: false,
        });
      }

      // TODO: Return actual DNS records from SES domain verification response
      return { success: true, dnsRecords: [] };
    }),

  /** Port from orgs/[orgId]/integrations/actions.ts — verifyResendDomain */
  verifyResendDomain: protectedProcedure.mutation(async ({ ctx }) => {
    const [integration] = await ctx.db
      .select({
        id: orgIntegrations.id,
        metadata: orgIntegrations.metadata,
      })
      .from(orgIntegrations)
      .where(and(eq(orgIntegrations.orgId, ctx.orgId), eq(orgIntegrations.provider, "resend")))
      .limit(1);

    if (!integration) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "No Resend integration found",
      });
    }

    const metadata = integration.metadata as Record<string, unknown>;
    const domainName = metadata?.domainName as string;
    if (!domainName) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "No domain registered",
      });
    }

    // TODO: Replace with SES domain verification check
    // const ses = new SESClient({});
    // const identityResult = await ses.send(new GetIdentityVerificationAttributesCommand({
    //   Identities: [domainName],
    // }));
    // const verified = identityResult.VerificationAttributes?.[domainName]?.VerificationStatus === "Success";

    // For now, return pending — actual verification requires SES integration
    const verified = false;

    await ctx.db
      .update(orgIntegrations)
      .set({
        isActive: verified,
        verifiedAt: verified ? new Date().toISOString() : null,
        metadata: { ...metadata, verificationStatus: verified ? "verified" : "pending" },
        updatedAt: new Date().toISOString(),
      })
      .where(eq(orgIntegrations.id, integration.id));

    return { success: true, verified };
  }),

  /** Port from orgs/[orgId]/integrations/actions.ts — disconnectIntegration */
  disconnectIntegration: protectedProcedure
    .input(z.object({ provider: z.string() }))
    .mutation(async ({ input, ctx }) => {
      await ctx.db
        .delete(orgIntegrations)
        .where(and(eq(orgIntegrations.orgId, ctx.orgId), eq(orgIntegrations.provider, input.provider)));

      return { success: true };
    }),
});