# ADR-019: Supabase OAuth client provisioning

**Status**: Accepted
**Date**: 2026-05-24
**Context**: Phase 2 of the auth pivot needs per-org/per-integration OAuth clients issued by Supabase OAuth Server while preserving PlayaOS's local org mapping and short-session controls.

## Decision

Provision Supabase OAuth Server clients through a server-only auth-app route:

- `POST /api/admin/oauth/clients`
- protected by `Authorization: Bearer ${AUTH_ADMIN_API_TOKEN}`
- calls Supabase's OAuth Admin API with `SUPABASE_SECRET_KEY`
- persists the Supabase-issued `client_id` in both `oauth_clients.client_id` and `oauth_clients.supabase_client_id`

The local `oauth_clients` table keeps `org_id`, `redirect_uris`, `type`, `name`, `requires_short_session`, `revoked_at`, and usage timestamps. It adds:

- `supabase_client_id` — the Supabase-issued OAuth Server client ID,
- `client_secret_ref` — a reference to secret storage for confidential clients.

The raw confidential client secret must not be stored in `oauth_clients`. Legacy `client_secret_hash` remains during the transition for pre-Supabase clients. New Supabase confidential clients must use `client_secret_ref`.
The auth-app provisioning route returns Supabase's one-time `client_secret` to the trusted server caller so it can be written to the referenced secret store, but the secret is never persisted in Postgres.

## Rationale

Supabase owns OAuth client verification once OAuth Server is enabled, but PlayaOS still needs local metadata to map clients to orgs, drive branding, enforce redirect URI expectations, and decide whether the exchange should issue a short session.

Keeping `client_id` equal to the Supabase-issued ID lets existing exchange-code, refresh-token, and security-event foreign keys continue to work while the new `supabase_client_id` column documents the source of truth and gives us a migration path if the legacy local IDs need to be separated later.

The auth app is the right boundary for Supabase OAuth Admin calls because it already owns the auth surface and has the Supabase Auth configuration. Portal/platform callers should use the internal bearer-protected route rather than importing Supabase secrets.

## Consequences

### Good

- Supabase OAuth clients can be created programmatically without exposing the Supabase secret key to portal/platform bundles.
- Existing local OAuth token/exchange tables continue to reference `oauth_clients.client_id`.
- Confidential client support avoids storing raw secrets in Postgres.
- Failed local persistence triggers best-effort Supabase OAuth client cleanup to avoid live orphan clients.

### Bad

- `AUTH_ADMIN_API_TOKEN` becomes another shared deployment secret between internal services.
- Confidential client provisioning still needs a concrete secret-store implementation before production use.
- Until the Auth Hook PR lands, provisioned clients do not yet inject org/role claims into Supabase-issued JWTs.

## What we considered and rejected

- **Portal calls Supabase OAuth Admin directly** — rejected because it spreads Supabase secret-key ownership beyond the auth app.
- **Drop local `oauth_clients.client_id` immediately** — rejected because existing exchange/refresh/security-event tables already reference it.
- **Store returned client secrets directly in `oauth_clients`** — rejected because the table is metadata, not a secret store.
