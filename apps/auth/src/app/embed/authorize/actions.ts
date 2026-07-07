"use server";

import { dbAdmin } from "@playa-os/db/client";
import { campKeys, profiles } from "@playa-os/db/schema";
import { and, eq, isNull } from "drizzle-orm";

import { issuePlayaOSToken } from "@/lib/jwt";
import { getSupabaseUser } from "@/lib/supabase/server";

export interface AuthorizeResult {
  success: true;
  token: string;
  profileId: string;
}

export interface AuthorizeError {
  success: false;
  error: string;
}

/**
 * Issue a short-lived embed JWT for the authenticated user.
 *
 * Called after Supabase auth completes in the embed popup. Validates:
 * - camp_key is active (not revoked) and maps to a real org
 * - user has a Supabase session in the popup's cookie jar
 * - user has a profile in that org
 * Issues an ES256-signed embed JWT (15min TTL) for the SDK to use.
 */
export async function authorizeEmbed(campKey: string): Promise<AuthorizeResult | AuthorizeError> {
  if (!campKey?.startsWith("pk_live_")) {
    return { success: false, error: "Invalid camp_key" };
  }

  // Resolve camp key → org
  const keyRow = await dbAdmin.query.campKeys.findFirst({
    where: and(eq(campKeys.key, campKey), isNull(campKeys.revokedAt)),
    columns: { orgId: true },
  });
  if (!keyRow) {
    return { success: false, error: "Unknown or revoked camp key" };
  }

  // Get the authenticated Supabase user from the popup's cookies
  const supabaseUser = await getSupabaseUser();
  if (!supabaseUser) {
    return { success: false, error: "Not authenticated" };
  }

  // Find the user's profile in this org
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.supabaseUserId, supabaseUser.id), eq(profiles.orgId, keyRow.orgId)),
    columns: { id: true, role: true },
  });
  if (!profile) {
    return { success: false, error: "No profile found for this organization" };
  }

  // Issue a short-lived embed JWT (15 min)
  const token = await issuePlayaOSToken({
    profileId: profile.id,
    orgId: keyRow.orgId,
    role: profile.role as "applicant" | "member" | "admin" | "super_admin",
    ttlSeconds: 900, // 15 minutes
  });

  return { success: true, token, profileId: profile.id };
}
