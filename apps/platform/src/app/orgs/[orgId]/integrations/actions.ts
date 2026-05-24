"use server";

import { revalidatePath } from "next/cache";

import { db, oauthClients, organizations } from "@playa-os/db";
import { and, desc, eq, isNull } from "drizzle-orm";

import { provisionOAuthClient } from "@/lib/auth-admin-client";
import { getPlatformUser, requirePlatformUser } from "@/lib/platform-auth";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";
const PORTAL_CLIENT_NAME = "Camp portal";

type ProvisionPortalOAuthClientResult =
  | { success: true; clientId: string }
  | { success: false; error: "not_authenticated" | "not_found" | "provision_failed" };

function portalCallbackUrl(slug: string): string {
  return `https://${slug}.${BASE_DOMAIN}/login/sso-callback`;
}

async function getOwnedOrg(orgId: string, userId: string) {
  return db.query.organizations.findFirst({
    where: and(eq(organizations.id, orgId), eq(organizations.ownerSupabaseUserId, userId)),
    columns: { id: true, name: true, slug: true },
  });
}

async function provisionPortalOAuthClientForUser(
  orgId: string,
  userId: string,
): Promise<ProvisionPortalOAuthClientResult> {
  const org = await getOwnedOrg(orgId, userId);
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
    // biome-ignore lint/suspicious/noConsole: server-side provisioning signal for ops
    console.error("[platform][oauth-client-provisioning]", err);
    return { success: false, error: "provision_failed" };
  }
}

export async function provisionPortalOAuthClient(orgId: string): Promise<ProvisionPortalOAuthClientResult> {
  const user = await getPlatformUser();
  if (!user) return { success: false, error: "not_authenticated" };

  return provisionPortalOAuthClientForUser(orgId, user.id);
}

export async function provisionPortalOAuthClientFormAction(orgId: string, _formData: FormData): Promise<void> {
  const user = await requirePlatformUser();
  const result = await provisionPortalOAuthClientForUser(orgId, user.id);
  if (!result.success) {
    throw new Error(`OAuth client provisioning failed: ${result.error}`);
  }
}
