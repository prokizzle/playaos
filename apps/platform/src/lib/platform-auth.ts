import { notFound, redirect } from "next/navigation";

import {
  dbAdmin,
  getGlobalAccountById,
  isAccountDeletionPending,
  isPlatformStaff,
  organizations,
  profiles,
} from "@playa-os/db";
import type { User } from "@supabase/supabase-js";
import { and, eq } from "drizzle-orm";

import { createServerSupabaseClient } from "./supabase-server";

export interface PlatformUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
}

export async function getPlatformUser(): Promise<PlatformUser | null> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error) {
    if (isMissingSessionError(error)) return null;
    // biome-ignore lint/suspicious/noConsole: platform auth helper does not have a shared logger yet.
    console.error("[platform][auth]", error);
    throw error;
  }
  if (!user || (await isAccountDeletionPending(user.id))) return null;

  // Apple account-delete / consent-revoked marks global_accounts inactive.
  const account = await getGlobalAccountById(user.id);
  if (account?.status !== "active") return null;

  return toPlatformUser(user);
}

export async function requirePlatformUser(): Promise<PlatformUser> {
  const user = await getPlatformUser();
  if (!user) redirect("/login");
  return user;
}

/**
 * Gate a route to PlayaOS platform staff (the cross-camp marketplace-moderation surface, PLA-869).
 * Requires a platform session, then membership in `platform_staff`. A non-staff (but authenticated)
 * user gets a 404 — the route's existence isn't revealed.
 */
export async function requirePlatformStaff(): Promise<PlatformUser> {
  const user = await requirePlatformUser();
  if (!(await isPlatformStaff(user.id))) notFound();
  return user;
}

function toPlatformUser(user: User): PlatformUser {
  const metadata = user.user_metadata;
  return {
    id: user.id,
    email: user.email ?? "",
    firstName: typeof metadata.first_name === "string" ? metadata.first_name : "",
    lastName: typeof metadata.last_name === "string" ? metadata.last_name : "",
  };
}

function isMissingSessionError(error: Error): boolean {
  return error.name === "AuthSessionMissingError" || error.message.toLowerCase().includes("auth session missing");
}

export interface OrgAccess {
  id: string;
  name: string;
  slug: string;
}

export async function requireOrgAccess(orgId: string, userId: string): Promise<OrgAccess | null> {
  if (await isAccountDeletionPending(userId)) return null;
  const org = await dbAdmin.query.organizations.findFirst({
    columns: { id: true, name: true, slug: true, ownerSupabaseUserId: true },
    where: eq(organizations.id, orgId),
  });
  if (!org) return null;
  const orgAccess: OrgAccess = { id: org.id, name: org.name, slug: org.slug };
  if (org.ownerSupabaseUserId === userId) {
    // Apple account-delete / consent-revoked marks global_accounts inactive; do not
    // keep granting platform org access from a still-valid session cookie alone.
    const account = await getGlobalAccountById(userId);
    return account?.status === "active" ? orgAccess : null;
  }
  const profile = await dbAdmin.query.profiles.findFirst({
    columns: { role: true, status: true },
    where: and(eq(profiles.orgId, orgId), eq(profiles.supabaseUserId, userId)),
  });
  // Require an ACTIVE/approved super_admin: a pending (invite_sent), rejected, or
  // deactivated profile must not grant org access just because the role column says so.
  const isActiveSuperAdmin =
    profile?.role === "super_admin" && (profile.status === "active" || profile.status === "approved");
  return isActiveSuperAdmin ? orgAccess : null;
}
