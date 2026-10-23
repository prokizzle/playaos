import { ApiClientError, createClient } from "@playaos/api-client";

import { buildSessionDomain, type CurrentMember } from "./domains/session";
import { getPlayaosApiKey, getPlayaosApiUrl } from "./env";

/**
 * The acting member for the request proxy under `PLAYAOS_BACKEND=playaos`:
 * `GET /members/me`, bound to the access token the proxy already holds.
 *
 * `getCurrentMember()` can't serve the proxy — it reads the token through
 * `cookies()` and memoizes with React `cache`, neither of which exists there.
 * Returns null for a rejected token, like the session domain does.
 */
export function getProxyMember(accessToken: string): Promise<CurrentMember | null> {
  return buildSessionDomain(() => memberClient(accessToken), "playaos").getCurrentMember();
}

function memberClient(accessToken: string) {
  return createClient({ baseUrl: getPlayaosApiUrl(), apiKey: getPlayaosApiKey() }).withMember(accessToken);
}

/** Role and status of the signed-in member, as the post-sign-in redirect needs them. */
export interface ProxyMemberProfile {
  role: string | null;
  status: string | null;
}

/**
 * `GET /members/me` for the auth callback under `PLAYAOS_BACKEND=playaos`.
 * Returns role and status (which `CurrentMember` does not carry), or null for a
 * rejected token. Other failures propagate.
 */
export async function getProxyMemberProfile(accessToken: string): Promise<ProxyMemberProfile | null> {
  try {
    const member = await memberClient(accessToken).members.get("me");
    return { role: member.role, status: member.status };
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 401) return null;
    throw error;
  }
}
