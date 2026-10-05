/** Shared setup instructions for the public developer prompt and the org console. */
export const DEVELOPER_SETUP_INSTRUCTIONS = `Build a custom camp portal using PlayaOS for the API, database, and authentication.
Read https://docs.playaos.app/external-camps/quickstart and https://docs.playaos.app/authentication before coding.
Use @playaos/api-client in server code for authenticated REST calls at https://api.playaos.app/api/v1.
Pass the origin (https://api.playaos.app, without /api/v1) as createClient's baseUrl, and the camp portal origin as embedBaseUrl.
For member-scoped reads and admin writes, derive a per-request client with withMember(the signed-in member's Supabase session JWT).
Keep PLAYAOS_API_KEY and PLAYAOS_CLIENT_SECRET in server-only environment variables. Never pass an org key to a browser Provider.
For a public application form, use @playaos/react's PlayaOSProvider with a createClient configured with the browser-safe camp key from the Embed origins section, then render ApplicationForm. The @playaos/sdk Provider is a separate widget API, not the React hooks Provider.
The SDK exchange idToken is for legacy embed auth, not a Supabase session JWT; never send it as X-PlayaOS-Member-Token.
For OAuth session persistence, use the confidential client ID together with its matching secret in server-side exchange/refresh routes; keep refresh tokens in HttpOnly cookies. The Camp portal public client ID is for browser PKCE without a secret.
Use @playaos/ui-kit only if its design fits. Verify a public application submission, a signed-in member read, and that neither server secret appears in browser bundles.`;

export interface DeveloperSetupConfig {
  orgId: string;
  orgSlug: string;
  clientId: string | null;
  confidentialClientId: string | null;
  apiBaseUrl: string;
  embedBaseUrl: string;
  authBaseUrl: string;
  skillUrl: string;
}

export function buildDeveloperEnv(config: DeveloperSetupConfig, apiKey?: string, clientSecret?: string): string {
  return [
    `PLAYAOS_API_KEY=${apiKey || "<create a key on the Developer page>"}`,
    `PLAYAOS_API_BASE_URL=${config.apiBaseUrl}`,
    `PLAYAOS_EMBED_BASE_URL=${config.embedBaseUrl}`,
    `PLAYAOS_CLIENT_SECRET=${clientSecret || "<your saved SDK client secret>"}`,
    `PLAYAOS_ORG_ID=${config.orgId}`,
    `NEXT_PUBLIC_PLAYAOS_CLIENT_ID=${config.clientId ?? "<provision the Camp portal OAuth client first>"}`,
    `NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID=${config.confidentialClientId ?? "<generate the SDK client secret first>"}`,
    `NEXT_PUBLIC_PLAYAOS_ORG_SLUG=${config.orgSlug}`,
    `NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL=${config.authBaseUrl}`,
  ].join("\n");
}

export function buildDeveloperPrompt(config: DeveloperSetupConfig, apiKey?: string, clientSecret?: string): string {
  return `${DEVELOPER_SETUP_INSTRUCTIONS}\n\nFull setup guide: ${config.skillUrl}\n\nEnvironment variables:\n${buildDeveloperEnv(config, apiKey, clientSecret)}`;
}

export const HOSTED_MCP_URL = "https://api.playaos.app/mcp";

export function buildAgentPrompt(harness: string, personalKey?: string): string {
  return `Connect this ${harness} agent to PlayaOS over Streamable HTTP at ${HOSTED_MCP_URL}.
Read https://docs.playaos.app/sdks/mcp for setup instructions.
Use OAuth when the client supports it: discover the authorization server and sign in to PlayaOS.
For clients that cannot use OAuth, send Authorization: Bearer ${personalKey || "<personal pk_user_* key from https://playaos.app/dashboard/developer>"}.
An org pk_live_* key is for camp integrations, not personal access. Keep personal keys out of source control and logs.
List the available tools and confirm access with a read of my packing list before making changes.
You can search events and art, manage my packing list, and use the marketplace. Camp access follows my membership and role; connecting never grants additional permissions.`;
}
