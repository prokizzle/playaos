"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { encryptCredentials } from "@playa-os/portal-infra/crypto/integration";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { getPlatformUser } from "@/lib/auth/platform";
import { db } from "@/lib/drizzle";
import { orgIntegrations } from "@/lib/drizzle/schema/schema";

const resendSchema = z.object({
  apiKey: z.string().min(1, "API key is required").startsWith("re_", "Must be a valid Resend API key"),
});

const smtpSchema = z.object({
  host: z.string().min(1, "Host is required"),
  port: z.coerce.number().int().positive(),
  secure: z.coerce.boolean().default(false),
  user: z.string().min(1, "Username is required"),
  pass: z.string().min(1, "Password is required"),
});

async function requirePlatformAdmin() {
  const user = await getPlatformUser();
  if (!user) redirect("/login");
  // TODO: Check platform-level admin role when RBAC is added
  return { userId: user.id };
}

export async function savePlatformResend(formData: FormData) {
  await requirePlatformAdmin();

  const parsed = resendSchema.safeParse({ apiKey: formData.get("apiKey") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const encrypted = encryptCredentials({ apiKey: parsed.data.apiKey });

  const existing = await db.query.orgIntegrations.findFirst({
    where: and(isNull(orgIntegrations.orgId), eq(orgIntegrations.provider, "resend")),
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
      orgId: null,
      scope: "platform",
      provider: "resend",
      credentials: encrypted,
      isActive: true,
      verifiedAt: new Date().toISOString(),
    });
  }

  revalidatePath("/settings/integrations");
  return { success: true };
}

export async function savePlatformSmtp(formData: FormData) {
  await requirePlatformAdmin();

  const parsed = smtpSchema.safeParse({
    host: formData.get("host"),
    port: formData.get("port"),
    secure: formData.get("secure"),
    user: formData.get("user"),
    pass: formData.get("pass"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const encrypted = encryptCredentials(parsed.data);

  const existing = await db.query.orgIntegrations.findFirst({
    where: and(isNull(orgIntegrations.orgId), eq(orgIntegrations.provider, "smtp")),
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
      orgId: null,
      scope: "platform",
      provider: "smtp",
      credentials: encrypted,
      isActive: true,
      verifiedAt: new Date().toISOString(),
    });
  }

  revalidatePath("/settings/integrations");
  return { success: true };
}

export async function disconnectPlatformIntegration(provider: string) {
  await requirePlatformAdmin();

  await db.delete(orgIntegrations).where(and(isNull(orgIntegrations.orgId), eq(orgIntegrations.provider, provider)));

  revalidatePath("/settings/integrations");
  return { success: true };
}
