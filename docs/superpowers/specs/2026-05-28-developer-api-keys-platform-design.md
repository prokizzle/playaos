# Developer / API keys at the platform level — design

**Date:** 2026-05-28
**Status:** Approved (brainstorming)
**Scope:** Slice B of the org-settings migration. Move the scoped **API-key management** (MCP/REST keys) from the portal (`/admin/settings/developer`) to the platform console (`/orgs/[orgId]/developer`). Self-contained.

## Background

The portal `settings/developer/` (page + `api-keys-panel.tsx` + `actions.ts`) wraps the `@playa-os/db` helpers `createApiKey` / `listApiKeys` / `revokeApiKey` (+ `API_KEY_SCOPES`, `ApiKeyScope`) via `withErrorHandling` scoped to `ctx.orgId`. The `apiKeys` table stores a **hashed** key (`keyHash`) with scopes + `expiresAt`; the raw key is shown **once** at creation. There is no tRPC router for API keys yet. API keys are an org-level developer surface (cross-camp; AI agents + external integrations), so they belong at the platform level alongside OAuth clients.

## Decisions (from brainstorming)

1. **Move:** API-key list/create/revoke to platform.
2. **Backend home:** a small dedicated **`apiKeys` tRPC router** (keys are not an "integration", so not the Slice-3 `integrations` router).
3. **Platform placement:** a dedicated **`/orgs/[orgId]/developer`** page (developer surface; links to OAuth clients) rather than an integrations panel.
4. **Authz:** super_admin of the target org (self-service); PlayaOS-staff cross-org deferred — consistent with the other slices.

## Approach

Add an `apiKeys` tRPC router that reuses the existing db helpers, build the platform `/orgs/[orgId]/developer` page, and remove the portal developer settings. The api-key **verification** path (REST/MCP auth checking `keyHash`) is untouched — only management moves.

## Components

### API — new `apiKeys` tRPC router
- `list` — org's keys (label, scopes, expiry, created; never the raw key or hash).
- `create` — returns the **raw key once**; reuses `createApiKey`. Validates scopes against `API_KEY_SCOPES`.
- `revoke` — reuses `revokeApiKey`.
- Each takes the target `orgId` + verifies the caller is a **super_admin of that org** (`ForbiddenError` otherwise).

### Platform UI — `/orgs/[orgId]/developer`
- API-keys table (label, scopes, expiry, revoke) + create form (label + scope multiselect) + the raw key shown once on creation (copy-to-clipboard). Component-action prop pattern. Link to OAuth clients.

### Removals (portal)
- `settings/developer/` (actions.ts, api-keys-panel.tsx, page.tsx, actions.test.ts) + its nav/hub entry (the "Developer" card on the settings hub).

## Unchanged
- The api-key **verification** path (REST/MCP auth that hashes + checks `keyHash`).
- The `@playa-os/db` api-key helpers + `apiKeys` schema.

## Data model

No schema change — `apiKeys` exists; keys are hashed (raw shown once).

## Error handling

Preserve scope validation (1..N scopes), `expiresAt`, and raw-key-shown-once. `ForbiddenError` when the caller is not a super_admin of the target org.

## Testing

- **API:** `apiKeys` router create (raw key returned once) / list (no raw/hash leak) / revoke; super_admin-of-target-org authz. Port the portal `actions.test.ts` assertions.
- **Platform UI:** create form + table via actions-as-props; raw key shown once.

## Out of scope

- Changing key scopes/format or the verification path.
- OAuth clients (already at platform).
- Slice D (security/audit).

## Constraints respected

- Keys remain hashed at rest; raw key surfaced once (unchanged).
- super_admin-of-target-org authz consistent with the other migration slices.
- Platform mutates via the API layer, not direct db writes.
