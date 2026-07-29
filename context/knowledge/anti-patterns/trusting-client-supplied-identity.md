# Anti-Pattern: Trusting Client-Supplied Identity

## Description

Taking `orgId`, a profile id, or a role from a form field, query parameter, or request header
instead of resolving it from the authenticated session.

## Why It Breaks

It is a direct privilege-escalation and cross-tenant path: anyone can change a hidden form field.

The subtle version is an *internally forwarded* header. Middleware forwards trusted values to
server components, and a code path that reads the forwarded value while skipping the check the
token path applies becomes a bypass. That was a real gap here (PLA-964): the forwarded-header
branch reached the org context without the confused-deputy guard the bearer-token branch used.

## Wrong

```ts
// identity from the form
const orgId = formData.get("org_id");

// forwarded header trusted without the same guard the token path applies
const supabaseUserId = headers().get("x-playaos-supabase-user-id");
return buildOrgContext(supabaseUserId, orgId);
```

## Right

```ts
// identity always from the session
const { orgId, profileId, role } = await requireOrgContext();

// every path that can carry a token applies the same guard
assertOAuthClientTokenScopedToOrg(clientId, claimedOrgId, orgId);
```

When you add a second way to establish identity, apply every check the first one applies. A guard
on one branch only is not a guard.

## Related

- [Pattern: Server Action Authorization](../patterns/server-action-authorization.md)
- [Decision: Authentication Provider](../../decisions/004-authentication.md)
- [Decision: MCP and Agent Access](../../decisions/011-mcp-agent-access.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
