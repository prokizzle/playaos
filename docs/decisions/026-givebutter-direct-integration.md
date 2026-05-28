# ADR-026: Givebutter direct integration — per-org credentials

**Status**: Accepted
**Date**: 2026-05-28
**Context**: Givebutter is the camp donation/dues payment provider. Two integration paths exist today and both are effectively single-tenant:

1. A **Zapier-mediated** path (`src/app/api/webhooks/zapier-payment/route.ts`) authenticated by one shared `ZAPIER_WEBHOOK_SECRET` bearer token. Each camp must own and configure a Zapier zap — friction for external camps.
2. A **direct** webhook (`src/app/api/webhooks/givebutter/route.ts`) that verifies the `signature` header against a single global `GIVEBUTTER_WEBHOOK_SECRET` env var, then calls `processGivebutterPayment` / `processGivebutterTicket`, both of which resolve the org via `getDefaultOrgId()`.

Neither supports more than one camp's Givebutter account: there is one global secret and one default org. The external-camps program (BRC Pickleball Club is the first reference customer, PLA-485) needs each camp to connect its **own** Givebutter account — its own API key (outbound) and its own inbound webhook secret — with the webhook receiver resolving which org a delivery belongs to and verifying it against that org's secret. This ADR documents the direct, multi-tenant Givebutter design. It ships incrementally (see Slices). PLA-487.

## Decision

Introduce one org-scoped table, `public.givebutter_integrations`, holding the per-org Givebutter credentials, and move the webhook receiver + processors from the global env secret / default org to per-org resolution.

**Table** (`public.givebutter_integrations`) — one row per org that has connected Givebutter. Columns: `id`, `org_id` (FK → `organizations`, `on delete cascade`), `api_key` (Givebutter API key, used for outbound calls), `webhook_secret` (the secret Givebutter echoes verbatim in the inbound `signature` header), `is_active`, `created_at`, `updated_at`. A `unique (org_id)` constraint enforces one Givebutter connection per org; its btree index also serves `org_id` lookups, so no separate index is added.

**Secret storage** — `api_key` and `webhook_secret` are stored as plaintext `text` columns, protected by RLS, **not** application-level encryption. This deliberately mirrors ADR-025 (`outbound_webhook_endpoints.secret`): the repo has no encryption-at-rest / KMS helper today, and introducing one is a separate decision with its own key-management surface. The credentials are treated as sensitive — never logged, and the `webhook_secret` is surfaced only once on creation/rotation in the admin UI (Slice 3).

**RLS** — a single `for all` policy (`givebutter_integrations_write_admin`) restricts both reads and writes to `admin` / `super_admin` profiles in the row's org. There is deliberately **no** broad org-member `select`: the row holds the credentials, and Postgres RLS is row-level (no column masking), so exposing a row would leak the secrets to non-admins. The policy scopes on `org_id = public.current_org_id()` and membership via `profiles.supabase_user_id = public.current_supabase_user_id()`, matching ADR-013 / ADR-024 and the ~80 other RLS-protected tables. The webhook receiver and any system job read the row via the service role / `dbAdmin` (which bypasses RLS), since an inbound webhook has no user session.

**Signature verification** — Givebutter does **not** HMAC-sign the body; it sends the configured webhook secret **verbatim** in the `signature` header. The existing `verifyGivebutterSignature` helper (`src/lib/webhooks/verify-signature.ts`) does a constant-time equality check (`timingSafeEqual(header, secret)`) and ignores the payload. The only change for the direct path is that the secret to compare against comes from the org's `givebutter_integrations.webhook_secret` row instead of the global `GIVEBUTTER_WEBHOOK_SECRET` env var. (Contrast `verifyCrowdedSignature`, which is true HMAC-SHA256 over the raw body — Givebutter is not.)

**Org resolution (Slice 2)** — the receiver must determine which org an unauthenticated inbound webhook belongs to before it can pick the right secret. The exact mechanism (per-org webhook URL slug vs. a payload field vs. trial-verify against active secrets) is decided in Slice 2; during rollout the global `GIVEBUTTER_WEBHOOK_SECRET` + default org remain a fallback so the existing single camp keeps working.

**Slices** — shipped incrementally:

- **Slice 1 (this ADR — PLA-655):** the `givebutter_integrations` table + migration + RLS + Drizzle schema (with the RLS mirrored as `pgPolicy`) + this ADR. The migration is **authored but not yet applied** (`supabase db push` is run by the maintainer after review), so the Drizzle schema describes a table that does not yet exist in the database until then.
- **Slice 2 (PLA-656):** make the existing `/api/webhooks/givebutter` receiver per-org — resolve the org, load that org's row via `dbAdmin`, verify the `signature` header against its `webhook_secret`, and thread `orgId` into `processGivebutter*` (which currently hardcode `getDefaultOrgId()`). Keep the global-env fallback during rollout; the Zapier path stays functional.
- **Slice 3 (PLA-657):** admin UI under `admin/integrations/` to connect Givebutter (enter API key), generate/rotate the `webhook_secret` (surfaced once), enable/disable, and show the webhook URL to paste into Givebutter; plus the donation popup-widget component and a Zapier→direct migration-path doc.

## Rationale

- **Per-org credentials over a global secret.** A single global `GIVEBUTTER_WEBHOOK_SECRET` + default org cannot serve multiple camps: one camp's webhook would be verified with another's secret and attributed to the wrong org. A row per org is the minimum needed for true multi-tenancy and lets each camp rotate independently.
- **Plaintext + RLS, mirroring ADR-025.** Consistency with the just-shipped outbound-webhooks secret model keeps one mental model for "where sensitive integration secrets live and who can read them." App-level encryption would add a key-management surface (env key, rotation, decrypt-on-read everywhere) for marginal benefit while RLS already gates row access to admins and the service role — so it is explicitly out of scope here and would warrant its own ADR if pursued.
- **Admin-only, no member read.** Because RLS cannot mask columns, any member-readable policy would leak the credentials; restricting the whole row to admins is the only safe shape, identical to `outbound_webhook_endpoints`.
- **One connection per org.** `unique (org_id)` keeps the model simple — a camp connects exactly one Givebutter account — and avoids ambiguous secret selection at webhook time.

## Consequences

### Good

- External camps can each connect their own Givebutter account without a shared Zapier zap or a shared secret.
- The credential-storage and RLS shape is identical to ADR-025, so reviewers and future integrations have one pattern to reason about.
- Independent per-org secret rotation; a leaked secret is scoped to one camp.
- The existing single-camp env-secret path can keep working as a fallback during rollout (Slice 2), so this is non-breaking.

### Bad / costs

- `api_key` / `webhook_secret` are stored unencrypted in the row; they must be treated as sensitive (never logged; secret surfaced once on creation/rotation). They are readable only by admins (via RLS) and the service role — there is intentionally no org-member read policy, precisely because RLS cannot mask the column.
- The migration is authored-but-not-applied in Slice 1, so the Drizzle schema describes a table that does not exist in the database until `supabase db push` runs.
- Resolving the org for an unauthenticated inbound webhook is a non-trivial design point deferred to Slice 2; until it lands, the receiver stays on the global env secret + default org.

## Related / prerequisite

- Mirrors [ADR-025](./025-outbound-webhook-architecture.md) (per-row HMAC secret stored plaintext + admin-only RLS, no column masking).
- Builds on [ADR-013](./013-drizzle-rls-enforcement.md) (RLS enforcement via `dbRls` / `dbAdmin`) and [ADR-024](./024-portal-session-org-resolution-by-host.md) (the `current_org_id()` / `current_supabase_user_id()` RLS shape).
