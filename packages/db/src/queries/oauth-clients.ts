import { and, eq, isNull, or } from "drizzle-orm";

import { dbAdmin } from "../client";
import { oauthClients } from "../schema/oauth-security";

/**
 * Whether an OAuth `client_id` claim names a live client bound to `orgId`
 * (PLA-1381 / ADR-102 change 3). Matches either the local `client_id` or the
 * Supabase OAuth Server's `supabase_client_id`, ignoring revoked rows.
 *
 * This is a direct lookup rather than a read of the hook-injected `org_id`
 * claim, so it holds even when `custom_access_token_hook` is not enabled.
 */
export async function isOAuthClientBoundToOrg(clientId: string, orgId: string): Promise<boolean> {
  const row = await dbAdmin.query.oauthClients.findFirst({
    columns: { id: true },
    where: and(
      or(eq(oauthClients.clientId, clientId), eq(oauthClients.supabaseClientId, clientId)),
      eq(oauthClients.orgId, orgId),
      isNull(oauthClients.revokedAt),
    ),
  });
  return row !== undefined;
}
