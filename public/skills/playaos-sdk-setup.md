# PlayaOS developer setup

The complete guide is https://docs.playaos.app/external-camps/quickstart.
Copy the resolved configuration from the platform console under Developer → API Keys or SDK setup. Newly generated API keys and OAuth client credentials are filled into the setup prompt on that page; save them before leaving. Previously generated secrets are not retrievable.

<!-- BEGIN GENERATED DEVELOPER_PROMPT -->
Build a custom camp portal using PlayaOS for the API, database, and authentication.
Read https://docs.playaos.app/external-camps/quickstart and https://docs.playaos.app/authentication before coding.
Use @playaos/api-client in server code for authenticated REST calls at https://api.playaos.app/api/v1.
Pass the origin (https://api.playaos.app, without /api/v1) as createClient's baseUrl, and the camp portal origin as embedBaseUrl.
For member-scoped reads and admin writes, derive a per-request client with withMember(the signed-in member's Supabase session JWT).
Keep PLAYAOS_API_KEY and PLAYAOS_CLIENT_SECRET in server-only environment variables. Never pass an org key to a browser Provider.
For a public application form, use @playaos/react's PlayaOSProvider with a createClient configured with the browser-safe camp key from the Embed origins section, then render ApplicationForm. The @playaos/sdk Provider is a separate widget API, not the React hooks Provider.
The SDK exchange idToken is for legacy embed auth, not a Supabase session JWT; never send it as X-PlayaOS-Member-Token.
For OAuth session persistence, use the confidential client ID together with its matching secret in server-side exchange/refresh routes; keep refresh tokens in HttpOnly cookies. The Camp portal public client ID is for browser PKCE without a secret.
Use @playaos/ui-kit only if its design fits. Verify a public application submission, a signed-in member read, and that neither server secret appears in browser bundles.
<!-- END GENERATED DEVELOPER_PROMPT -->

## Credentials and hosts

| Value | Use |
|---|---|
| `PLAYAOS_API_KEY` (`pk_live_*`) | Server-only org REST key. Scope-limited; never pass to a browser Provider. |
| `PLAYAOS_API_BASE_URL` | REST origin, `https://api.playaos.app`. `createClient` appends `/api/v1`. |
| `PLAYAOS_EMBED_BASE_URL` | Camp portal origin, `https://your-camp.playaos.app`, for embed routes. |
| `PLAYAOS_CLIENT_SECRET` | Server-only secret of the confidential SDK OAuth client. |
| `PLAYAOS_ORG_ID` | Camp UUID. |
| `NEXT_PUBLIC_PLAYAOS_CLIENT_ID` | Public Camp portal OAuth client ID for browser PKCE. |
| `NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID` | Confidential SDK client ID paired with `PLAYAOS_CLIENT_SECRET`. |
| `NEXT_PUBLIC_PLAYAOS_ORG_SLUG` | Camp slug. |
| `NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL` | `https://auth.playaos.app`. |
| `NEXT_PUBLIC_PLAYAOS_EMBED_KEY` (`camp embed key from the Embed origins section`) | Public camp embed key (`pk_live_*`, 32 hex characters) for allowed website origins; a separate key from the org REST key (`pk_live_*`, 48 hex characters). |

Install `@playaos/api-client` for server data. Install `@playaos/react` with `@tanstack/react-query` for React hooks and the public application form; its Provider accepts `client={createClient(...)}`. React integrations require React 19+. `@playaos/sdk` provides a separate optional widget Provider. These packages are published to npm.

Authenticated member reads and admin writes require both the org API key and the acting member's Supabase session JWT. Use `client.withMember(memberSessionJwt)` per request; an org key alone is not a member identity. See https://docs.playaos.app/authentication and the full generated API reference for current operations and permissions.

For AI access to your personal account, use OAuth or a personal `pk_user_*` key with the hosted MCP endpoint `https://api.playaos.app/mcp`. Do not use an org key there. See https://docs.playaos.app/sdks/mcp.
