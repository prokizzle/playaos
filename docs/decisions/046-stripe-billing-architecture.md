# 46. Stripe org-plan billing architecture

Date: 2026-07-01

## Status

Accepted

## Context

M5 introduces paid org plans (free → camp/network) via Stripe subscriptions. The
funnel spans two apps: **platform** (`app.playaos.app`) owns org management and
will host the checkout + billing UI, and **portal** (`{slug}.playaos.app`) is the
canonical home for inbound webhooks (the Givebutter webhook already lives there).

Both apps therefore need the same Stripe primitives: the SDK client and the
plan↔price mapping. Prior to this change a `getStripe()` helper existed only in
the orphaned root camp-admin app (`src/lib/stripe.ts`), imported nowhere, and the
`stripe` dependency was declared only in the root `package.json`.

The scaffolding for the rest of the flow already exists: `organizations` has
`stripe_customer_id` / `stripe_subscription_id` / `plan` / `plan_expires_at`
columns, `webhook_logs` accepts `provider = 'stripe'` with a `provider_event_id`
idempotency index, and `.env.example` documents `STRIPE_SECRET_KEY`,
`STRIPE_WEBHOOK_SECRET`, and `STRIPE_PRICE_<TIER>_<INTERVAL>`.

## Decision

- The shared Stripe billing lib lives in **`@playa-os/portal-infra/billing/`** —
  the only server package both platform and portal already depend on. It exposes
  `getStripe()` (`billing/stripe`) and the env-driven mapping `planToPriceId` /
  `priceIdToPlan` (`billing/plans`). The `stripe` dependency moves to
  `packages/portal-infra` and the dead root `src/lib/stripe.ts` is removed.
- **Price IDs are env-driven, not hard-coded.** `STRIPE_PRICE_<TIER>_<INTERVAL>`
  (e.g. `STRIPE_PRICE_CAMP_MONTHLY`) maps a `PaidPlanId` (`camp` | `network`) +
  interval to a Stripe price, so test/live modes use their own prices with no
  code change. `free` has no price (not purchasable).
- **Checkout lives in platform**, as `startCheckout` / `openBillingPortal`
  server actions beside the org billing UI (`/orgs/[orgId]/billing`).
- **The webhook lives in portal**, `app/api/webhooks/stripe/route.ts`, mirroring
  the Givebutter route: raw body → `stripe.webhooks.constructEvent` with the
  single global `STRIPE_WEBHOOK_SECRET` → narrow → dispatch, writing
  `plan` / `stripe_customer_id` / `stripe_subscription_id` back to
  `organizations` and logging to `webhook_logs` (provider `stripe`,
  `provider_event_id = event.id`) for idempotency.

## Consequences

- Adds `stripe` as a `portal-infra` dependency (bundled server-side in both apps).
- Plan changes flow one way: Stripe events → webhook → `organizations.plan`. The
  `checkPlanLimit` gate (incl. the new `campScopedMarketplace` flag) reads that
  column, so gating "just works" once the webhook updates it.
- The env-mapped price approach means a new tier/interval needs both a `plans.ts`
  entry (already exhaustiveness-checked) and a `STRIPE_PRICE_*` env var; a missing
  var makes checkout fail loudly rather than silently mis-price.
- Subsequent M5 slices build on this lib: webhook (PLA-875), checkout + billing UI
  (PLA-874/876), then the gated camp-scoped marketplace (PLA-873) and claim→upgrade
  funnel (PLA-854/877).

## Update 2026-12-25

Plan-limit enforcement (`checkPlanLimit`, `PlanLimitAlert`) was removed for the AGPL-3.0
open-source release, and the camp-scoped marketplace is now available to every camp. The
billing parts of this ADR are removed in a follow-up.

## Update 2026-12-25 (billing code removed)

The billing code this ADR describes is removed. Camps do not pay PlayaOS: it is open source
under AGPL-3.0 and self-hostable. Deleted: `@playa-os/portal-infra/billing/` (`getStripe`,
`planToPriceId`, `priceIdToPlan`), the portal `/api/webhooks/stripe` route, the platform
`/orgs/[orgId]/billing` checkout and portal page, the platform settings Plan card,
`getOrgIdByStripeCustomerId`, the `stripe` dependency, the `STRIPE_*` env vars and the marketing
`/pricing` page (now a permanent redirect to `/`). Camp-to-member payments (Givebutter, Crowded,
dues, refunds, discount codes, dues pricing windows) are unchanged and never used this code.

The `organizations.plan`, `plan_expires_at`, `stripe_customer_id`, `stripe_subscription_id` and
`last_stripe_event_at` columns and the `PLANS` catalog stay for now; no code reads or writes the
Stripe columns or `plan_expires_at`. A later migration drops them. Ops: disable the webhook
endpoint in the Stripe dashboard and remove `STRIPE_*` from the `playa-os-portal` and
`playa-os-platform` Vercel projects.
