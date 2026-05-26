import {
  getRedirectPathForProfile,
  REDIRECT_PATH_ADMIN,
  REDIRECT_PATH_MEMBER_ACTIVE,
  REDIRECT_PATH_NO_PROFILE,
} from "@playa-os/portal-data/contracts/login-redirect";
import { and, eq, isNull } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import type { resolveOrgFromHost } from "@/lib/org-context";

import type { PlatformUser } from "./platform";

type RequestOrg = NonNullable<Awaited<ReturnType<typeof resolveOrgFromHost>>>;

function getRootAppAuthRedirect(profile: { role: string | null; status?: string | null }): string {
  const redirectPath = getRedirectPathForProfile(profile);
  if (redirectPath === REDIRECT_PATH_ADMIN || redirectPath === REDIRECT_PATH_MEMBER_ACTIVE) return "/dashboard";
  return redirectPath;
}

export async function getSignedInAuthRedirect(
  user: PlatformUser | null,
  org: RequestOrg | null,
): Promise<string | null> {
  if (!user) return null;
  if (!org) return "/orgs";

  const profile = await db.query.profiles.findFirst({
    columns: { role: true, status: true },
    where: and(eq(profiles.supabaseUserId, user.id), eq(profiles.orgId, org.id)),
  });
  const emailProfile =
    profile || !user.email
      ? null
      : await db.query.profiles.findFirst({
          columns: { role: true, status: true },
          where: and(eq(profiles.email, user.email), eq(profiles.orgId, org.id), isNull(profiles.supabaseUserId)),
        });

  const resolvedProfile = profile ?? emailProfile;
  return resolvedProfile ? getRootAppAuthRedirect(resolvedProfile) : REDIRECT_PATH_NO_PROFILE;
}
