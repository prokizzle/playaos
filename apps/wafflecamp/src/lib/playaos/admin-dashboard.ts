import { createClient } from "@playaos/api-client";
import { formatInTimeZone } from "date-fns-tz";

import { profileHasAdminPortalAccess } from "@/lib/auth/admin-portal-access";
import { AuthError, ForbiddenError } from "@/lib/errors/errors";
import { CAMP_TIME_ZONE } from "@/lib/meeting-time";

import { getCurrentMember } from "./current-member";
import { getPlayaosApiKey, getPlayaosApiUrl } from "./env";
import { getMemberToken } from "./token";

export async function getPlayaosAdminDashboard() {
  const member = await getCurrentMember();
  if (!member) throw new AuthError();
  if (
    !profileHasAdminPortalAccess({
      role: member.role,
      admin_roles: member.adminRoles,
      is_developer: member.isDeveloper,
    })
  )
    throw new ForbiddenError("Admin access required");
  const token = await getMemberToken();
  if (!token) throw new AuthError();
  const client = createClient({ baseUrl: getPlayaosApiUrl(), apiKey: getPlayaosApiKey() }).withMember(token);
  const org = await client.org.get();
  const metrics = await client.reports.dashboard({
    year: org.activeCampYear,
    asOf: formatInTimeZone(new Date(), CAMP_TIME_ZONE, "yyyy-MM-dd"),
  });
  return { metrics, campName: org.name };
}
