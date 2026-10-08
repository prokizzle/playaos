# Decision: waffles-admin signs in through PlayaOS OAuth (D8)

## Context

[Decision 037](037-waffles-playaos-facade.md) binds every PlayaOS call from waffles-admin to the
signed-in member's token. Under `PLAYAOS_BACKEND=playaos` that token must be one PlayaOS accepts.
waffles-admin runs on `wafflecamp.com`, so the `.playaos.app` session cookie set by
`auth.playaos.app` never reaches it. Cookie sharing is not an option.

## Decision

waffles-admin becomes a **confidential OAuth 2.1 client** of PlayaOS's existing Supabase OAuth
server and uses the authorization code flow with PKCE.

- Sign-in redirects to PlayaOS. The consent screen is on `auth.playaos.app`. The callback exchanges
  the code server-side.
- waffles-admin keeps the PlayaOS access and refresh tokens in its own httpOnly cookie and refreshes
  them. Under `playaos`, `getMemberToken()` returns the PlayaOS access token.
- The switch rides the same global flag as the rest of the cutover. The legacy Waffles login keeps
  working under `legacy`.
- Migrated members have no carried-over password. They sign in with an emailed code and approve
  access once.

Before the flip:
- the API must reject tokens issued to OAuth clients it does not expect;
- the waffles-admin client must be provisioned and the flow rehearsed;
- mobile and bearer-token routes must move to PlayaOS tokens;
- waffles-admin's own MCP server and OAuth consent page must be migrated or retired;
- members need notice of the new sign-in.

ADR-102 lists every prerequisite.

See [ADR-102](../../docs/decisions/102-waffles-playaos-oauth-sign-in.md).

**Amendment (2026-10-08):** OAuth endpoints are served from `auth.playaos.app/oauth/{authorize,token,logout}`, so waffles-admin needs only the auth origin (`NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL`) rather than a Supabase URL.

## Related

- [Authentication](../intent/feature-authentication.md)
- [Public API and embeds](../intent/feature-public-api-and-embeds.md)
- [Decision: waffles-admin's PlayaOS backend facade](037-waffles-playaos-facade.md)
- [Decision: Member token alongside org key](028-api-member-token-alongside-org-key.md)
- [Decision: Preserve workflows across the Waffles cutover](042-waffles-cutover-compatibility.md)
