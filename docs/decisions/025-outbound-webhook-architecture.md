# ADR-025: Outbound webhook architecture

**Status**: Accepted
**Date**: 2026-05-27
**Context**: Camps integrating PlayaOS with external systems (their own CRMs, Zapier/Make scenarios, Slack/Discord bridges, custom dashboards) need to react to events that happen inside a camp's portal without polling. The first concrete driver is `application.status_changed` — when an admin approves/rejects/waitlists an applicant, integrators want a push notification. Rather than build a one-off "applicant approved" hook, we want a generic, multi-tenant outbound webhook subsystem that any future event can plug into. This must respect the repo's background-processing preference (Supabase Edge Functions + pgmq, not inline server actions or Vercel Functions) and the org-scoped RLS model (ADR-013, ADR-024). This ADR documents the whole feature design; it ships incrementally (see Slices below). PLA-484 / PLA-650.

## Decision

Introduce two org-scoped tables and a generic event model, with delivery handled out-of-band by a Supabase Edge Function consuming a pgmq queue.

**Tables** (`public.outbound_webhook_endpoints`, `public.outbound_webhook_deliveries`):

- `outbound_webhook_endpoints` — one row per configured destination. Columns: `id`, `org_id` (FK → `organizations`, `on delete cascade`), `url`, `secret` (per-endpoint HMAC signing key), `event_filters text[]` (which event types this endpoint wants; empty = all), `is_active`, `consecutive_failures` (circuit-breaker counter), `created_at`, `last_delivery_at`, `last_failure_at`.
- `outbound_webhook_deliveries` — one row per delivery attempt record (audit + retry state). Columns: `id`, `org_id` (FK → `organizations`, cascade), `endpoint_id` (FK → `outbound_webhook_endpoints`, cascade), `event_id`, `event_type`, `status` (`pending` | `delivered` | `failed` | `circuit_broken`, enforced by a check constraint), `attempts`, `last_error`, `payload_hash`, `created_at`, `delivered_at`.

**Event model** — events are identified by a dotted `event_type` string (first: `application.status_changed`). An endpoint subscribes via `event_filters`: an empty array means "all events", otherwise the emitter only enqueues deliveries for endpoints whose filter contains the event's type. New events plug in by emitting a new `event_type` — no schema change. Each delivery carries a stable `event_id` (idempotency key) and a `payload_hash` so receivers and the worker can dedupe retries.

**Signing** — each request is signed with HMAC-SHA256 over the raw JSON body using the endpoint's per-endpoint `secret`, sent as the `X-PlayaOS-Signature` header. Secrets are per-endpoint (not per-org) so one leaked secret is scoped to one destination, and support rotation: an admin generates a new `secret`; during a rotation window the emitter MAY sign with both old and new keys (comma-joined signatures in the header) so the receiver can cut over without dropped events.

**Delivery** — the emitter writes a `pending` delivery row and enqueues a job on a pgmq queue (per the repo's background-processing preference; NOT inline in the approve server action). A Supabase Edge Function consumes the queue, POSTs the signed payload to the endpoint `url`, and updates the delivery row (`status`, `attempts`, `last_error`, `delivered_at`) and the endpoint counters (`consecutive_failures`, `last_delivery_at`, `last_failure_at`).

**Retry + circuit break** — failed deliveries retry with exponential backoff `1s → 30s → 5m → 30m → 2h`, max 5 attempts; after the last attempt the delivery is marked `failed`. An endpoint that accumulates 50 consecutive failures (`consecutive_failures >= 50`) is circuit-broken: it is deactivated (`is_active = false`) and further deliveries for it are recorded as `circuit_broken` rather than attempted, until an admin re-enables it. A successful delivery resets `consecutive_failures` to 0.

**RLS** — `outbound_webhook_endpoints`: `admin`/`super_admin` only, for **both reads and writes** (a single `for all` policy with the admin role check in `using` + `with check`). There is deliberately **no** broad org-member `select`: the row holds the HMAC `secret`, and Postgres RLS is row-level (no column masking), so exposing a row would leak the signing key to non-admins. `outbound_webhook_deliveries`: admins may `select` for audit; there is **no write policy** — the delivery worker writes via the service role / `dbAdmin`, which bypasses RLS. All policies scope on `org_id = public.current_org_id()` and membership via `profiles.supabase_user_id = public.current_supabase_user_id()`, matching ADR-013 / ADR-024.

**Slices** — this is shipped incrementally:

- **Slice 1 (this PR — PLA-650):** schema + migration + RLS + this ADR. The migration is **authored but not yet applied** (`supabase db push` is run by the maintainer after review).
- **Slice 2:** the emitter (write `pending` row + enqueue on approve / status change), HMAC signing, and the Edge Function + pgmq delivery worker with retry/backoff and circuit breaking.
- **Slice 3:** the admin UI to create/edit/disable endpoints, rotate secrets, pick event filters, and view delivery history.

## Rationale

- **Generic over single-purpose.** Modeling `event_type` + `event_filters` as data (not as bespoke "applicant-approved" plumbing) means every future event — payment received, shift signup, document signed — reuses the same tables, emitter, signing, retry, and UI. The marginal cost of a new event is emitting one more `event_type`.
- **Out-of-band delivery.** HTTP calls to third-party endpoints are slow and unreliable; doing them inline in the approve server action would couple a member-facing action's latency (and failure) to a remote server we don't control. Enqueue-then-deliver via Edge Function + pgmq is the repo's established background-processing pattern and isolates that latency/failure.
- **Per-endpoint secrets + HMAC.** Signing lets receivers verify authenticity without a shared global secret; per-endpoint scoping limits blast radius and enables rotation without coordinating across destinations.
- **Circuit breaking.** A dead or misbehaving endpoint shouldn't generate unbounded retries forever. The `consecutive_failures` counter + 50-failure cutoff caps wasted work and surfaces the broken integration to the admin (the endpoint shows inactive), while a success resets the counter so transient outages self-heal.
- **RLS shape mirrors the rest of the app.** Reusing `current_org_id()` / `current_supabase_user_id()` keeps the tenant boundary identical to the ~80 other RLS-protected tables; deliveries being service-role-write-only matches the "system jobs use `dbAdmin`" rollout guidance in ADR-013.

## Consequences

### Good

- One subsystem serves all current and future outbound integrations; adding an event is trivial.
- Member-facing actions stay fast — the remote POST is decoupled behind a queue.
- Receivers get authenticated, idempotent, retried deliveries; rotation is supported without dropped events.
- Broken endpoints self-limit (circuit break) and are visible to admins.
- Tenant isolation and audit are enforced by RLS consistent with the existing model.

### Bad / costs

- New infrastructure surface: a pgmq queue and an Edge Function to operate and monitor (delivered in Slice 2), plus the alerting to notice circuit-broken endpoints.
- `secret` is stored in the `outbound_webhook_endpoints` row; it must be treated as sensitive (never logged, only surfaced once on creation/rotation in the UI). It is readable only by admins (via RLS) and the service role — there is intentionally no org-member read policy, precisely because RLS cannot mask the column.
- At-least-once delivery — retries mean receivers can see duplicates, so they must dedupe on `event_id`. We do not guarantee ordering across events.
- `event_filters` as an open-ended `text[]` has no DB-level enum of valid event types; a typo'd filter silently matches nothing. The emitter/UI own the known-event-type list.
- The migration is authored-but-not-applied in Slice 1, so the Drizzle schema describes tables that do not yet exist in the database until `supabase db push` runs.

## Related / prerequisite

- Builds on [ADR-013](./013-drizzle-rls-enforcement.md) (RLS enforcement via `dbRls`/`dbAdmin`) and [ADR-024](./024-portal-session-org-resolution-by-host.md) (the `current_org_id()` / `current_supabase_user_id()` RLS shape).
- Background processing follows the repo preference for Supabase Edge Functions + pgmq over inline server actions / Vercel Functions.
