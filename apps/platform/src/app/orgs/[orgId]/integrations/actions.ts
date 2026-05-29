"use server";

import { revalidatePath } from "next/cache";

import { db, oauthClients } from "@playa-os/db";
import { and, desc, eq, isNull } from "drizzle-orm";

import { provisionOAuthClient } from "@/lib/auth-admin-client";
import { getPlatformUser, requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";
const PORTAL_CLIENT_NAME = "Camp portal";

type ProvisionPortalOAuthClientResult = { success: true; clientId: string } | { success: false; error: string };

export type ProvisionState = { ok: true } | { ok: false; error: string };

function portalCallbackUrl(slug: string): string {
  return `https://${slug}.${BASE_DOMAIN}/login/sso-callback`;
}

async function provisionPortalOAuthClientForUser(
  orgId: string,
  userId: string,
): Promise<ProvisionPortalOAuthClientResult> {
  // Owner OR active super_admin, matching the integrations page gate and the other actions.
  const org = await requireOrgAccess(orgId, userId);
  if (!org) return { success: false, error: "not_found" };

  const existing = await db.query.oauthClients.findFirst({
    where: and(
      eq(oauthClients.orgId, org.id),
      eq(oauthClients.name, PORTAL_CLIENT_NAME),
      isNull(oauthClients.revokedAt),
    ),
    orderBy: [desc(oauthClients.createdAt)],
    columns: { clientId: true },
  });
  if (existing) {
    return { success: true, clientId: existing.clientId };
  }

  try {
    const client = await provisionOAuthClient({
      orgId: org.id,
      label: PORTAL_CLIENT_NAME,
      clientType: "public",
      redirectUris: [portalCallbackUrl(org.slug)],
      requiresShortSession: false,
    });

    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true, clientId: client.clientId };
  } catch (err) {
    // Surface the real config/HTTP error to the super_admin — these messages
    // (e.g. "AUTH_ADMIN_API_TOKEN is required", upstream HTTP status) reveal
    // the misconfiguration without exposing any secret token VALUES.
    const error = err instanceof Error ? err.message : "Provisioning failed";
    // biome-ignore lint/suspicious/noConsole: tagged server-side ops observability (Vercel runtime logs).
    console.error("[platform][oauth-provision]", { orgId, userId, error });
    return { success: false, error };
  }
}

export async function provisionPortalOAuthClient(orgId: string): Promise<ProvisionPortalOAuthClientResult> {
  const user = await getPlatformUser();
  if (!user) return { success: false, error: "not_authenticated" };

  return provisionPortalOAuthClientForUser(orgId, user.id);
}

export async function provisionPortalOAuthClientFormAction(
  orgId: string,
  _prev: ProvisionState,
  _formData: FormData,
): Promise<ProvisionState> {
  // Keep requirePlatformUser() OUTSIDE any try/catch so its NEXT_REDIRECT propagates.
  const user = await requirePlatformUser();
  const result = await provisionPortalOAuthClientForUser(orgId, user.id);
  return result.success ? { ok: true } : { ok: false, error: result.error };
}
