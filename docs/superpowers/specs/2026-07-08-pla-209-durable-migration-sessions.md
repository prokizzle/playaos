# PLA-209: Durable Migration Sessions

**Date:** 2026-07-08
**Issue:** [PLA-209](https://linear.app/feelingmindful/issue/PLA-209)
**Status:** Approved

## Summary

Replace the stateless AES-256-GCM encrypted blob in `migration-session.ts` (PLA-204) with a durable DB-backed session. The service role key stays encrypted server-side; the client holds an opaque signed UUID handle.

## Motivation

The current session (`migration-session.ts`) encrypts the source project's service role key into an opaque token the client holds across migration wizard steps. Problems:

- **Fragile TTL:** 30-minute hard expiry; multi-step wizards routinely exceed this
- **No revocation:** Can't invalidate a session mid-wizard
- **Key transits client:** The encrypted blob contains the key; even though AES-256-GCM, it's better if the key never leaves the server at all

## Architecture

```
BEFORE (PLA-204)                    AFTER (PLA-209)

connect-action                      connect-action
  sealSession({orgId,url,key})        createSession({orgId,url,key})
  → AES-GCM blob (client holds)       → INSERT migration_sessions
                                      → signed handle (client holds)

execute route                       execute route
  openSession(blob)                   openSession(handle)
  → decrypt + validate TTL            → DB lookup + verify sig/TTL/revocation
  → {orgId, url, key}                 → decrypt → {orgId, url, key}
```

`MigrationSessionPayload` interface shape unchanged — `migration-execute.ts` needs zero changes beyond import path.

## Schema

```sql
CREATE TABLE migration_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  project_url text NOT NULL,
  encrypted_service_role_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '2 hours'),
  revoked_at timestamptz
);
```

## API

| Function | Old (sync) | New (async) |
|----------|-----------|-------------|
| Create | `sealMigrationSession(payload) → string` | `createMigrationSession(orgId, projectUrl, serviceRoleKey) → Promise<string>` |
| Open | `openMigrationSession(handle) → payload \| null` | `openMigrationSession(handle) → Promise<MigrationSessionPayload \| null>` |
| Revoke | — | `revokeMigrationSession(handle) → Promise<void>` |

### Handle format

`base64url(sessionId.hmac)` — HMAC-SHA256 signed with `MIGRATION_SESSION_SECRET`. Fast-path: verify signature without DB hit. On sig mismatch → `null`. On sig match → DB lookup for TTL + revocation check.

### Encryption

`encrypted_service_role_key` = AES-256-GCM, IV + ciphertext + auth tag, base64-encoded. Key derived from `MIGRATION_SESSION_SECRET` via `scryptSync` (same as current implementation). Encryption/decryption extracted into internal helpers reused by create + open.

### TTL

2 hours default. Configurable via `MIGRATION_SESSION_TTL_HOURS` env var (default `"2"`).

### `openMigrationSession` returns null for

- Invalid signature (tampered handle)
- Session not found in DB
- Session expired (`expires_at < now()`)
- Session revoked (`revoked_at IS NOT NULL`)

### `revokeMigrationSession`

Sets `revoked_at = now()`. Idempotent — no-op if already revoked. Still returns normally (doesn't throw).

## Call-site changes

| File | Change |
|------|--------|
| `apps/platform/src/lib/migration-session.ts` | Full rewrite: async DB-backed functions, HMAC signing, remove `node:crypto` session key derivation (keep for encryption) |
| `apps/platform/src/app/orgs/[orgId]/migration/connect-action.ts` | `sealMigrationSession(...)` → `await createMigrationSession(...)` |
| `apps/platform/src/app/api/orgs/[orgId]/migration/execute/route.ts` | `openMigrationSession(...)` → `await openMigrationSession(...)` |
| `apps/platform/src/lib/migration-execute.ts` | No changes needed (`MigrationSessionPayload` shape unchanged) |
| `apps/platform/src/lib/migration-session.test.ts` | Rewrite: async tests, DB mock, HMAC signing tests |
| `apps/platform/src/app/orgs/[orgId]/migration/connect-action.test.ts` | Update mocks: async `createMigrationSession` |
| `apps/platform/src/app/api/orgs/[orgId]/migration/execute/route.test.ts` | Update mocks: async `openMigrationSession` |

## Non-goals

- Session listing/management UI (future)
- Rate limiting on session creation (future)
- Session audit log (future)

## Verification

- `pnpm test` — all unit tests pass (async session functions, HMAC validation, TTL expiry, revocation)
- `pnpm --filter @playa-os/platform run build` — platform builds clean
- `npx biome check` — zero errors
- Manual: create session → open → revoke → open returns null
