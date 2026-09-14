import "server-only";

import { dbAdmin, organizations } from "@playa-os/db";
import {
  getOrgCustomDomainState,
  type OrgCustomDomainState,
  refreshOrgCustomDomainVerification,
  type SaveOrgCustomDomainResult,
  saveOrgCustomDomain,
} from "@playa-os/portal-data/org/custom-domain";
import {
  type AuthSignInSettings,
  getAuthSignInSettings,
  setAuthSignInSettings,
} from "@playa-os/portal-data/settings/auth-sign-in";
import { eq } from "drizzle-orm";

export type { OrgCustomDomainState, SaveOrgCustomDomainResult };

export interface OrgSettings {
  name: string;
  slug: string;
  description: string | null;
  tagline: string | null;
  contactEmail: string | null;
  logoUrl: string | null;
  heroUrl: string | null;
  plan: string | null;
  planExpiresAt: string | null;
  customDomain: string | null;
  authCustomDomain: string | null;
  customDomainVerifiedAt: string | null;
  authCustomDomainVerifiedAt: string | null;
  authLogoUrl: string | null;
  authPrimaryColor: string | null;
  authLegalCopy: string | null;
  authShowPoweredBy: boolean;
  emailFromName: string;
}

export interface UpdateOrgSettingsFields {
  name?: string;
  description?: string | null;
  tagline?: string | null;
  contactEmail?: string | null;
  logoUrl?: string | null;
  heroUrl?: string | null;
  authLogoUrl?: string | null;
  authPrimaryColor?: string | null;
  authLegalCopy?: string | null;
  authShowPoweredBy?: boolean;
  emailFromName?: string;
}

/** Read identity/branding/plan/domain fields for an org. Authz is enforced by the caller. */
export async function getOrgSettings(orgId: string): Promise<OrgSettings | null> {
  const [org] = await dbAdmin
    .select({
      name: organizations.name,
      slug: organizations.slug,
      description: organizations.description,
      tagline: organizations.tagline,
      contactEmail: organizations.contactEmail,
      logoUrl: organizations.logoUrl,
      heroUrl: organizations.heroUrl,
      plan: organizations.plan,
      planExpiresAt: organizations.planExpiresAt,
      customDomain: organizations.customDomain,
      authCustomDomain: organizations.authCustomDomain,
      customDomainVerifiedAt: organizations.customDomainVerifiedAt,
      authCustomDomainVerifiedAt: organizations.authCustomDomainVerifiedAt,
      authLogoUrl: organizations.authLogoUrl,
      authPrimaryColor: organizations.authPrimaryColor,
      authLegalCopy: organizations.authLegalCopy,
      authShowPoweredBy: organizations.authShowPoweredBy,
      settings: organizations.settings,
    })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);
  if (!org) return null;
  const { settings: rawSettings, ...orgData } = org;
  const settings: Record<string, unknown> =
    rawSettings && typeof rawSettings === "object" && !Array.isArray(rawSettings)
      ? (rawSettings as Record<string, unknown>)
      : {};
  const emailFromName = settings.emailFromName;
  return {
    ...orgData,
    emailFromName: typeof emailFromName === "string" && emailFromName.trim() ? emailFromName : "PlayaOS",
  };
}

/**
 * Persist identity + branding fields. Only keys present in `fields` are written
 * (`undefined` = leave unchanged; `null` = clear). This lets the image actions
 * update a single column without clobbering the others. Hex/url validation
 * lives in the action layer (Zod).
 */
export async function updateOrgSettings(orgId: string, fields: UpdateOrgSettingsFields): Promise<void> {
  const updates: Partial<typeof organizations.$inferInsert> = { updatedAt: new Date().toISOString() };
  if (fields.name !== undefined) updates.name = fields.name;
  if (fields.description !== undefined) updates.description = fields.description;
  if (fields.tagline !== undefined) updates.tagline = fields.tagline;
  if (fields.contactEmail !== undefined) updates.contactEmail = fields.contactEmail;
  if (fields.logoUrl !== undefined) updates.logoUrl = fields.logoUrl;
  if (fields.heroUrl !== undefined) updates.heroUrl = fields.heroUrl;
  if (fields.authLogoUrl !== undefined) updates.authLogoUrl = fields.authLogoUrl;
  if (fields.authPrimaryColor !== undefined) updates.authPrimaryColor = fields.authPrimaryColor;
  if (fields.authLegalCopy !== undefined) updates.authLegalCopy = fields.authLegalCopy;
  if (fields.authShowPoweredBy !== undefined) updates.authShowPoweredBy = fields.authShowPoweredBy;
  if (fields.emailFromName !== undefined) {
    const existing = await dbAdmin.query.organizations.findFirst({
      where: eq(organizations.id, orgId),
      columns: { settings: true },
    });
    const rawSettings = existing?.settings;
    const settings: Record<string, unknown> =
      rawSettings && typeof rawSettings === "object" && !Array.isArray(rawSettings)
        ? (rawSettings as Record<string, unknown>)
        : {};
    updates.settings = { ...settings, emailFromName: fields.emailFromName };
  }
  await dbAdmin.update(organizations).set(updates).where(eq(organizations.id, orgId));
}

export async function saveCustomDomain(
  orgId: string,
  customDomain: string | null,
  authCustomDomain: string | null,
): Promise<SaveOrgCustomDomainResult> {
  return saveOrgCustomDomain(orgId, { customDomain, authCustomDomain });
}

export async function getCustomDomainState(orgId: string): Promise<OrgCustomDomainState> {
  return getOrgCustomDomainState(orgId);
}

export async function refreshCustomDomainVerification(orgId: string): Promise<OrgCustomDomainState> {
  return refreshOrgCustomDomainVerification(orgId);
}

/** Sign-in provider toggles — reuse the portal-data helpers (composite-PK aware). */
export async function getSignInOptions(orgId: string): Promise<AuthSignInSettings> {
  return getAuthSignInSettings(orgId);
}

export async function saveSignInOptions(orgId: string, settings: AuthSignInSettings): Promise<void> {
  const result = await setAuthSignInSettings(orgId, settings);
  if (result.error) throw new Error(result.error);
}
