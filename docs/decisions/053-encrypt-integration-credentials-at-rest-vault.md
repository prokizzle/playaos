# ADR-053: Encrypt integration credentials at rest with Supabase Vault

**Status**: Accepted
**Date**: 2026-07-18
**Supersedes**: the plaintext-at-rest secret decisions in ADR-025 (outbound webhook `secret`) and ADR-026 (Givebutter `api_key` / `webhook_secret`), which explicitly chose plaintext + RLS and said app-level encryption "would warrant its own ADR if pursued." This is that ADR.
**Context**: PLA-927 (CRITICAL). Reversible third-party credentials — OAuth tokens, API keys, SMTP passwords, webhook signing secrets — are stored plaintext in Postgres. RLS controls *who can query a row* but is row-level (not column-level) and is bypassed by service-role / `dbAdmin` paths and by anyone with a DB dump/backup/replica — so RLS is not encryption at rest. A companion finding: `org_integrations.credentials` is in a **split-brain** state — the portal writes it encrypted (env-key `encryptCredentials`) while the `services/api` tRPC routers write it plaintext, and the sole reader decrypts unconditionally, so credentials saved via the API path break email sending.

## Decision

Encrypt reversible integration credentials at rest using **Supabase Vault** (the Postgres-native managed-secret store), not app-level env-key crypto and not AWS KMS.

Vault stores secrets with authenticated encryption on disk under a **Supabase-managed root key that never lives in the database, a dump, or the app's environment**; secrets are written with `vault.create_secret()` / `vault.update_secret()` and read back through the privileged `vault.decrypted_secrets` view. Backups and replication streams preserve the ciphertext.

Why Vault over the two alternatives we considered:
- **vs env-key AES-256-GCM (`crypto/integration.ts`):** that module keeps raw 32-byte key material in every Vercel project's env (`INTEGRATION_ENCRYPTION_KEY`), has no rotation (rotating it invalidates all ciphertext), and requires the identical key in `playa-os-portal`/`-platform`/`-api` or encrypt-here/decrypt-there disagree. Vault removes all app-held key material and the cross-project key-sync problem.
- **vs AWS KMS:** KMS is Amazon's managed key service (key held in a hardware-backed store; app calls Encrypt/Decrypt with only a key reference; managed rotation). It's a good design, but it adds an AWS dependency, IAM, a new `@aws-sdk/client-kms`, and — critically — a KMS call can't run inside a Postgres/Deno SQL path. Vault gives the same "managed key outside the app" property **natively in the database we already run.**
- **Decryption works everywhere via SQL.** Because reads go through a Postgres view, the same decrypt path serves Node (`dbAdmin`), raw SQL, and — importantly — **Deno Edge Functions** (they already query Postgres over REST with the service key). This dissolves the Slice-2 blocker where the Givebutter webhook-replay Edge Function couldn't use a Node crypto module.

**Storage model** — store the credential *in* Vault and reference it from the domain row (do not keep the ciphertext in the business column):
- Add a `*_vault_id uuid` column (e.g. `org_integrations.credentials_vault_id`) holding the Vault secret UUID; stop writing the plaintext/blob business column.
- **Write:** `vault.create_secret(json_text, unique_name, description)` (or `vault.update_secret(id, …)` when the row already has one), run via `dbAdmin`; store the returned UUID.
- **Read:** `select decrypted_secret from vault.decrypted_secrets where id = <uuid>` via `dbAdmin` (the view is service-role only, which matches how these credentials are already read — all via `dbAdmin`, never `dbRls`). `JSON.parse` the result.
- **Rotation:** the Vault root key is Supabase-managed; no app-side key handling or key-versioned blob format is needed.

**Scope (incremental, mirroring PLA-927 slices):**
- **Slice 1 (PLA-927 core, this ticket):** `org_integrations.credentials`. Fixes the split-brain — every writer creates/updates a Vault secret; the reader resolves via `decrypted_secrets` with a transitional fallback (try Vault id → else legacy env-key decrypt → else raw plaintext) so old rows keep working during migration. + backfill.
- **Slice 2 (done):** `givebutter_integrations.api_key` / `webhook_secret` (dedicated table, not `org_integrations`, so it reuses the generic `upsertVaultSecret`/`getVaultSecret`/`deleteVaultSecret` primitives via a small `givebutter/credentials.ts` helper storing one `{apiKey, webhookSecret}` blob per row). Both secrets migrate. The Deno Edge Function replay consumer resolves the webhook secret through a locked-down `SECURITY DEFINER` RPC `public.get_givebutter_webhook_secret(uuid)` (granted to `service_role` only) rather than reading `vault.decrypted_secrets` directly — PostgREST does not expose the `vault` schema, and this keeps it unexposed. Transitional plaintext-column fallback + Node backfill (`scripts/backfill-givebutter-vault.ts`), same deploy order as Slice 1.
- **Slice 3 (done):** `admin_google_tokens` / `org_google_connections` OAuth tokens. Only the two secrets (`access_token`, `refresh_token`) move into a single Vault blob per row; `token_expires_at` + `granted_scopes` stay plaintext columns (not secrets — the cron expiry-window filter and scope reads use them directly). The atomic `COALESCE(NULLIF(EXCLUDED.refresh_token,''))` refresh-preserve becomes a **read-modify-write** in `packages/portal-data/src/google/credentials.ts` (`saveAdminGoogleTokens` / `saveOrgGoogleConnection`, run inside one `dbAdmin.transaction` with `SELECT … FOR UPDATE`), which carries the stored refresh token forward whenever the incoming one is empty — preventing silent refresh-token loss. The `cron-token-expiry` Deno Edge Function both reads and writes tokens, so it uses two `SECURITY DEFINER`, `service_role`-only RPCs: `get_admin_google_refresh_token(uuid)` (read) and `set_admin_google_tokens(uuid,text,text,timestamptz)` (read-modify-write in SQL, same preserve rule). Because `org_google_connections.org_id` is `ON DELETE CASCADE`, a `BEFORE DELETE` trigger (`purge_google_vault_secret`, on both tables) purges the Vault secret on any row delete — the only way to catch the cascade, and it also covers app-level disconnects + INVALID_GRANT cleanup. Transitional plaintext fallback + Node backfill (`scripts/backfill-google-vault.ts`).

**Out of scope (not credential encryption):** document/S3 storage (Supabase Storage encrypts objects at rest; the `documents.ts` routes are `NOT_IMPLEMENTED` stubs) and the `onboarding.ts` password gap (a missing Supabase Auth admin call; Supabase owns the password hash). Filed separately.
**Not touched (already correct):** `api_keys.key_hash`, `public_api_keys.key_hash`, `refresh_tokens.token_hash`, `oauth_clients.client_secret_hash` (one-way hashes) and `oauth_clients.client_secret_ref` (a secret-store reference).

**Migration** — one-shot, idempotent Node backfill (not SQL — it must read each row's current form): per row, resolve current credentials (already-Vault → skip; env-key blob → decrypt with the legacy module; raw plaintext object → use as-is), `vault.create_secret` them, set `credentials_vault_id`, and clear the old column. Deploy order: (1) ship writers→Vault + reader-with-fallback, (2) run backfill, (3) follow-up PR removes the fallback and drops the legacy column.

**Infrastructure prerequisite:** enable the Vault extension on the Supabase project (it ships with Supabase; enable via the dashboard / `create extension if not exists supabase_vault`). No cross-project key distribution, no AWS, no new env var.

## Rationale

- **Managed key, zero app key material.** The security goal of PLA-927 is "a DB/backup leak must not expose credentials." Vault's Supabase-managed root key achieves that without the app ever holding key material — strictly better than the env-key module for a CRITICAL finding, and without AWS's operational surface.
- **One decrypt path for every runtime.** SQL-view decryption is the same for Node, cron, and Deno Edge Functions — removing the Node-crypto-in-Deno problem that would otherwise block encrypting Givebutter's webhook secret.
- **Supersede, don't ignore, ADR-025/026.** Those ADRs deliberately chose plaintext and the code already diverged; recording the reversal prevents future work re-introducing plaintext on their authority.

## Consequences

- A Vault read (view query) is added to credential read paths; low-frequency (email send / webhook receipt), negligible at camp scale.
- Reads require `dbAdmin` (service role) — already true for every credential path; `dbRls` cannot read `decrypted_secrets` (acceptable, none of these reads use it).
- Schema gains a `*_vault_id` column per encrypted store; the legacy plaintext/blob column is dropped after backfill.
- Depends on the Supabase Vault extension being enabled; the env-key `crypto/integration.ts` module is retired once the backfill completes.
- ADR-025 and ADR-026 are marked Superseded-in-part by this ADR.

## Note (2026-10-07): `get_givebutter_api_key` for the discount-cleanup consumer

Migration `20261007130008_scholarship_discount_cleanup_queue.sql` adds `public.get_givebutter_api_key(p_org_id uuid)`. It follows the Slice 2 pattern of `get_givebutter_webhook_secret`:
- it is `LANGUAGE sql SECURITY DEFINER` with `SET search_path TO ''`;
- it reads `apiKey` from the row's Vault blob and falls back to the legacy plaintext `api_key` column, only for the org's active integration;
- `EXECUTE` is revoked from `public`, `anon` and `authenticated` and granted to `service_role` only.

The only caller is the Deno `process-queue` consumer `givebutter-discount-cleanup.ts`. It calls the function over PostgREST RPC with the service-role key, then deletes an orphaned Givebutter discount code. The consumer cannot import the Node Vault helpers, and the `vault` schema stays unexposed. The same migration creates the `playaos_givebutter_discount_cleanup_queue`/`_dlq` queues and a once-a-minute `process-givebutter_discount_cleanup` pg_cron job. Remove the plaintext fallback in this function along with the other fallbacks when the legacy column is dropped.
