# 040 — Embed dues widget wraps Givebutter (not Stripe Elements)

- **Status:** Accepted
- **Date:** 2026-06-19
- **Linear:** PLA-803 (epic PLA-391)

## Context

Epic PLA-391 (PlayaOS Embed SDK) specifies that the embeddable `<playaos-dues>`
widget should mount **Stripe Elements inside shadow DOM** for PCI SAQ-A, and
explicitly rejected iframes ("Stripe cannot be embedded" was cited against the
iframe approach).

But production dues collection does **not** use Stripe. The portal collects dues
entirely through **Givebutter hosted widgets** (`apps/portal/src/app/member/pay-dues`
+ `givebutter-widget.tsx`, tier→widget mapping in
`packages/portal-data/src/contracts/givebutter-widget-keys.ts`, payments recorded
via the Givebutter webhook → `dues_payments`). Stripe has **zero** production
wiring: `src/lib/stripe.ts`'s `getStripe()` is never called, and the embed config
endpoint hardcoded `stripe.publishableKey: null`.

PLA-395 was marked Done but shipped a React `DuesPaymentWidget` (Stripe Elements)
to `packages/sdk` — not the `<playaos-dues>` web component — and its Stripe embed
endpoints were later deleted from `main` (PLA-590). The web component remained a
placeholder.

## Decision

The embed `<playaos-dues>` widget **wraps the existing Givebutter hosted widget**,
matching how PlayaOS actually collects dues — rather than building Stripe Elements.

- The public embed config endpoint (`services/api/.../embed/config.ts`) now returns
  the org's active Givebutter dues widgets per tier (`dues.widgets: [{tierKey, widgetId, label}]`),
  resolved for the active camp year. Widget ids are already public (rendered
  client-side in the portal), so camp-key auth suffices.
- `<playaos-dues>` renders tier selection (when multiple tiers) and injects
  `<givebutter-widget id>` into its shadow DOM, loading the Givebutter UMD script
  once, with a content-blocker-aware fallback message (mirrors the portal).
- Both Givebutter (hosted iframe) and Stripe Elements are PCI SAQ-A, so PCI does
  not force Stripe.

This **diverges from PLA-391's Stripe-native vision**. The divergence is
deliberate: Givebutter is the only payment rail actually reconciled today, and a
Stripe-native embed would require a whole second rail (per-org Stripe onboarding,
PaymentIntent creation, a Stripe→`dues_payments` webhook + reconciliation parity)
— a large, multi-slice effort, not a web-component build.

## Consequences

- External camps can embed working dues collection on any CMS now, with parity to
  the portal's Givebutter flow.
- The Givebutter widget is iframe-based — this reintroduces the iframe model
  PLA-391 cited against (auto-resize/scroll quirks the portal already documents on
  third-party pages). Accepted for parity-soon over native-card-form-later.
- A future Stripe-native embed (the epic's original vision, e.g. to migrate dues
  off Givebutter platform-wide) remains possible but is out of scope here and
  should be its own epic/slices.
- Slice 1 ships config + the widget render. **Deferred to a follow-up:**
  member popup-auth gating + paid-status display (the base supports popup OAuth via
  `auth.ts`; the status endpoint is not yet rebuilt in `services/api`).
- PLA-395's "Done" status is misleading (wrong artifact + deleted endpoints) — it
  should be reconciled during grooming.
