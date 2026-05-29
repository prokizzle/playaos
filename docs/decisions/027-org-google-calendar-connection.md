# ADR-027: Org-level Google camp-calendar connection

**Status**: Accepted
**Date**: 2026-05-28
**Context**: Historically there was one Google connection per admin — `admin_google_tokens` (keyed by `user_id`, with `org_id`) — and the shared camp calendar reused *some* admin's tokens plus `app_config.camp_google_calendar_id` / `camp_google_calendar_name`. The interview-scheduling feature also uses per-admin `admin_google_tokens` (each interviewer's calendar drives availability + interview events). This conflates an **org-wide** resource (the camp calendar, which must outlive any one admin) with a **personal** resource (an interviewer's own calendar): if the admin whose tokens back the camp calendar disconnects or leaves, the camp calendar breaks. Design doc: `docs/superpowers/specs/2026-05-28-google-calendar-dual-auth-design.md`.

## Decision

Introduce a new table `public.org_google_connections` (one row per org) to store the org-level camp-calendar Google connection independently of any admin. `admin_google_tokens` is left unchanged and continues to back the interviewer connection.

**Table** (`public.org_google_connections`): `id`, `org_id` (FK → `organizations`, **unique**, `on delete cascade`), `access_token`, `refresh_token`, `token_expires_at`, `granted_scopes text[]`, `connected_by_user_id` (audit — who connected; nullable, no FK so an admin departing doesn't orphan the connection), `calendar_id`, `calendar_name`, `created_at`, `updated_at` (moddatetime trigger). The connection owns its `calendar_id`; `app_config.camp_google_calendar_id` / `_name` are deprecated (kept until cutover, removed in a follow-up).

**RLS** — `admin`/`super_admin` only, for **both reads and writes** (single `for all` policy with the role check in `using` + `with check`). There is deliberately **no** broad org-member `select`: the row holds plaintext OAuth tokens and Postgres RLS is row-level (no column masking), so exposing a row would leak the tokens. This mirrors the `outbound_webhook_endpoints` precedent (ADR-025). Platform writes (OAuth callback, pick-calendar, disconnect) go through `db` / `dbAdmin`, which bypasses RLS; the policy is the defense-in-depth boundary for any future `dbRls` reader. Policies scope on `org_id = public.current_org_id()` and membership via `profiles.supabase_user_id = public.current_supabase_user_id()`, matching ADR-013 / ADR-024.

**Authz (app layer)** — the org connection is gated to **owner OR super_admin of the org** at the platform via `requirePlatformUser()` + the shared `requireOrgAccess(orgId, user.id)` helper (defined in the org-admins plan). The interviewer connection remains gated to the admin themselves at the portal.

**Back-compat** — no token auto-migration. Re-connect at the platform is required. Until an org connection exists, camp-calendar features fall back to the existing `app_config` + admin-token path; once the org connection exists, it takes precedence.

**Plaintext storage** — tokens are stored plaintext, consistent with `admin_google_tokens` and `outbound_webhook_endpoints.secret`; admin-only RLS + `dbAdmin`-only writes are the protection. Encryption-at-rest is a future cross-cutting concern, out of scope here.

The migration is **authored but not yet applied** in this change (`supabase db push` is run by the maintainer after review), matching the ADR-025 Slice-1 convention — so the Drizzle schema describes a table that does not yet exist in the DB until push, after which `pnpm db:pull` + the standard post-pull fixes run.

## Rationale

- **Org-vs-personal separation.** A dedicated table (not a `connection_type` flag on `admin_google_tokens`, not a service account) keeps the org connection independent of any admin's lifecycle, which is the whole point.
- **RLS shape mirrors the rest of the app.** Reusing `current_org_id()` / `current_supabase_user_id()` and the admin-only / no-member-select pattern keeps the tenant + secret boundary identical to `outbound_webhook_endpoints` and the ~80 other RLS-protected tables.
- **Re-connect over copy.** Copying an admin's tokens into the org row is fragile (scopes, refresh-token semantics, audit). A clean re-connect is simpler and correct.

## Consequences

### Good
- The camp calendar survives any admin disconnecting or leaving.
- Interviewer flow is untouched — minimal blast radius.
- Tenant isolation + secret protection enforced by RLS consistent with the existing model.

### Bad / costs
- One more credential table to operate; plaintext tokens must be treated as sensitive (never logged), readable only by admins (RLS) and the service role.
- Two camp-calendar code paths exist during the back-compat window (org connection preferred, `app_config` fallback) until the post-cutover cleanup removes `app_config.camp_google_calendar_id` / `_name`.
- Authored-but-not-applied migration means the Drizzle table precedes the DB table until `supabase db push`.

## Related / prerequisite
- Mirrors the plaintext-credential + admin-only-RLS pattern of [ADR-025](./025-outbound-webhook-architecture.md).
- Builds on [ADR-013](./013-drizzle-rls-enforcement.md) and [ADR-024](./024-portal-session-org-resolution-by-host.md) for the `current_org_id()` / `current_supabase_user_id()` RLS shape.
- Design: `docs/superpowers/specs/2026-05-28-google-calendar-dual-auth-design.md`.
