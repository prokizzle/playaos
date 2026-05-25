"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { encryptCredentials } from "@playa-os/portal-infra/crypto/integration";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { getPlatformUser } from "@/lib/auth/platform";
import { db } from "@/lib/drizzle";
import { organizations, orgIntegrations } from "@/lib/drizzle/schema/schema";
import { getResend } from "@/lib/email/resend-client";

// --- Schemas ---

const resendSchema = z.object({
  provider: z.literal("resend"),
  apiKey: z.string().min(1, "API key is required").startsWith("re_", "Must be a valid Resend API key"),
});

const smtpSchema = z.object({
  provider: z.literal("smtp"),
  host: z.string().min(1, "Host is required"),
  port: z.coerce.number().int().positive(),
  secure: z.coerce.boolean().default(false),
  user: z.string().min(1, "Username is required"),
  pass: z.string().min(1, "Password is required"),
});

const resendDomainSchema = z.object({
  domain: z
    .string()
    .min(1, "Domain is required")
    .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, "Invalid domain"),
});

// --- Auth helper ---

async function requireOrgOwner(orgId: string) {
  const user = await getPlatformUser();
  if (!user) redirect("/login");

  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { ownerSupabaseUserId: true },
  });

  if (!org || org.ownerSupabaseUserId !== user.id) {
    throw new Error("Not authorized");
  }

  return { userId: user.id };
}

// --- Actions ---

export async function saveResendIntegration(orgId: string, formData: FormData) {
  await requireOrgOwner(orgId);

  const parsed = resendSchema.safeParse({
    provider: "resend",
    apiKey: formData.get("apiKey"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const encrypted = encryptCredentials({ apiKey: parsed.data.apiKey });

  // Upsert via select + insert/update — the unique index uses COALESCE so
  // onConflictDoUpdate won't work directly.
  const existing = await db.query.orgIntegrations.findFirst({
    where: and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.provider, "resend")),
  });

  if (existing) {
    await db
      .update(orgIntegrations)
      .set({
        credentials: encrypted,
        isActive: true,
        verifiedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(orgIntegrations.id, existing.id));
  } else {
    await db.insert(orgIntegrations).values({
      orgId,
      scope: "org",
      provider: "resend",
      credentials: encrypted,
      isActive: true,
      verifiedAt: new Date().toISOString(),
    });
  }

  revalidatePath(`/orgs/${orgId}/integrations`);
  return { success: true };
}

export async function saveSmtpIntegration(orgId: string, formData: FormData) {
  await requireOrgOwner(orgId);

  const parsed = smtpSchema.safeParse({
    provider: "smtp",
    host: formData.get("host"),
    port: formData.get("port"),
    secure: formData.get("secure"),
    user: formData.get("user"),
    pass: formData.get("pass"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { provider: _provider, ...creds } = parsed.data;
  const encrypted = encryptCredentials(creds);

  const existing = await db.query.orgIntegrations.findFirst({
    where: and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.provider, "smtp")),
  });

  if (existing) {
    await db
      .update(orgIntegrations)
      .set({
        credentials: encrypted,
        isActive: true,
        verifiedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(orgIntegrations.id, existing.id));
  } else {
    await db.insert(orgIntegrations).values({
      orgId,
      scope: "org",
      provider: "smtp",
      credentials: encrypted,
      isActive: true,
      verifiedAt: new Date().toISOString(),
    });
  }

  revalidatePath(`/orgs/${orgId}/integrations`);
  return { success: true };
}

export async function registerResendDomain(orgId: string, formData: FormData) {
  await requireOrgOwner(orgId);

  const parsed = resendDomainSchema.safeParse({ domain: formData.get("domain") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  try {
    const resend = getResend(); // PlayaOS master key
    const { data, error } = await resend.domains.create({ name: parsed.data.domain });

    if (error) return { error: error.message };

    const metadata = {
      resendDomainId: data?.id,
      verificationStatus: "pending",
      dnsRecords: data?.records ?? [],
      domainName: parsed.data.domain,
    };

    const existing = await db.query.orgIntegrations.findFirst({
      where: and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.provider, "resend")),
    });

    if (existing) {
      await db
        .update(orgIntegrations)
        .set({ metadata, isActive: false, updatedAt: new Date().toISOString() })
        .where(eq(orgIntegrations.id, existing.id));
    } else {
      await db.insert(orgIntegrations).values({
        orgId,
        scope: "org",
        provider: "resend",
        credentials: encryptCredentials({}),
        metadata,
        isActive: false,
      });
    }

    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true, dnsRecords: data?.records };
  } catch (err) {
    logError(err, { action: "registerResendDomain", extra: { orgId } });
    return { error: "Failed to register domain" };
  }
}

export async function verifyResendDomain(orgId: string) {
  await requireOrgOwner(orgId);

  const integration = await db.query.orgIntegrations.findFirst({
    where: and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.provider, "resend")),
  });

  if (!integration) return { error: "No Resend integration found" };

  const metadata = integration.metadata as Record<string, unknown>;
  const domainId = metadata?.resendDomainId as string;
  if (!domainId) return { error: "No domain registered" };

  try {
    const resend = getResend();
    const { error: verifyError } = await resend.domains.verify(domainId);

    if (verifyError) return { error: verifyError.message };

    // Verify triggers the check; fetch the domain to read current status
    const { data, error } = await resend.domains.get(domainId);

    if (error) return { error: error.message };

    const verified = data?.status === "verified";

    await db
      .update(orgIntegrations)
      .set({
        isActive: verified,
        verifiedAt: verified ? new Date().toISOString() : null,
        metadata: { ...metadata, verificationStatus: verified ? "verified" : "pending" },
        updatedAt: new Date().toISOString(),
      })
      .where(eq(orgIntegrations.id, integration.id));

    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true, verified };
  } catch (err) {
    logError(err, { action: "verifyResendDomain", extra: { orgId } });
    return { error: "Verification check failed" };
  }
}

export async function disconnectIntegration(orgId: string, provider: string) {
  await requireOrgOwner(orgId);

  await db.delete(orgIntegrations).where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.provider, provider)));

  revalidatePath(`/orgs/${orgId}/integrations`);
  return { success: true };
}
