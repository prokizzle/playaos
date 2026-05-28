import "server-only";

import { db, organizations } from "@playa-os/db";
import {
  type AuthSignInSettings,
  getAuthSignInSettings,
  setAuthSignInSettings,
} from "@playa-os/portal-data/settings/auth-sign-in";
import { eq } from "drizzle-orm";

export interface OrgSettings {
  name: string;
  slug: string;
  description: string | null;
  tagline: string | null;
  logoUrl: string | null;
  heroUrl: string | null;
  plan: string | null;
  planExpiresAt: string | null;
  customDomain: string | null;
  authCustomDomain: string | null;
  authLogoUrl: string | null;
  authPrimaryColor: string | null;
  authLegalCopy: string | null;
  authShowPoweredBy: boolean;
}

export interface UpdateOrgSettingsFields {
  name: string;
  description?: string | null;
  tagline?: string | null;
  logoUrl?: string | null;
  heroUrl?: string | null;
  authLogoUrl?: string | null;
  authPrimaryColor?: string | null;
  authLegalCopy?: string | null;
  authShowPoweredBy?: boolean;
}

/** Read identity/branding/plan/domain fields for an org. Authz is enforced by the caller. */
export async function getOrgSettings(orgId: string): Promise<OrgSettings | null> {
  const [org] = await db
    .select({
      name: organizations.name,
      slug: organizations.slug,
      description: organizations.description,
      tagline: organizations.tagline,
      logoUrl: organizations.logoUrl,
      heroUrl: organizations.heroUrl,
      plan: organizations.plan,
      planExpiresAt: organizations.planExpiresAt,
      customDomain: organizations.customDomain,
      authCustomDomain: organizations.authCustomDomain,
      authLogoUrl: organizations.authLogoUrl,
      authPrimaryColor: organizations.authPrimaryColor,
      authLegalCopy: organizations.authLegalCopy,
      authShowPoweredBy: organizations.authShowPoweredBy,
    })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);
  return org ?? null;
}

/** Persist identity + branding fields. Hex/url validation lives in the action layer (Zod). */
export async function updateOrgSettings(orgId: string, fields: UpdateOrgSettingsFields): Promise<void> {
  await db
    .update(organizations)
    .set({
      name: fields.name,
      description: fields.description ?? null,
      tagline: fields.tagline ?? null,
      logoUrl: fields.logoUrl ?? null,
      heroUrl: fields.heroUrl ?? null,
      authLogoUrl: fields.authLogoUrl ?? null,
      authPrimaryColor: fields.authPrimaryColor ?? null,
      authLegalCopy: fields.authLegalCopy ?? null,
      ...(fields.authShowPoweredBy === undefined ? {} : { authShowPoweredBy: fields.authShowPoweredBy }),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(organizations.id, orgId));
}

export async function saveCustomDomain(
  orgId: string,
  customDomain: string | null,
  authCustomDomain: string | null,
): Promise<void> {
  await db
    .update(organizations)
    .set({ customDomain, authCustomDomain, updatedAt: new Date().toISOString() })
    .where(eq(organizations.id, orgId));
}

/** Sign-in provider toggles — reuse the portal-data helpers (composite-PK aware). */
export async function getSignInOptions(orgId: string): Promise<AuthSignInSettings> {
  return getAuthSignInSettings(orgId);
}

export async function saveSignInOptions(orgId: string, settings: AuthSignInSettings): Promise<void> {
  const result = await setAuthSignInSettings(orgId, settings);
  if (result.error) throw new Error(result.error);
}
