# Migrating Givebutter from Zapier to the direct integration

This guide moves a camp from the **Zapier-mediated** Givebutter path to the **direct** per-org integration (PLA-487). The direct path removes the Zapier dependency: Givebutter posts payment webhooks straight to the camp's PlayaOS portal, verified with the camp's own webhook secret.

## Background

Two paths exist:

- **Zapier (legacy):** Givebutter → a per-camp Zapier zap → `POST /api/webhooks/zapier-payment` (shared `ZAPIER_WEBHOOK_SECRET` bearer). Each camp must own and maintain a zap.
- **Direct (current):** Givebutter → `POST https://{slug}.playaos.app/api/webhooks/givebutter`, verified against the camp's `givebutter_integrations.webhook_secret`. Org is resolved from the request host.

Both paths can run at the same time during the cutover, so migration is non-breaking.

## Prerequisites

- The `givebutter_integrations` table migration is applied (`supabase db push`).
- You are an **admin** or **super_admin** of the camp.
- You have access to the camp's **Givebutter dashboard** (to read the API key + webhook secret and to point a webhook at PlayaOS).

## Steps

1. **Connect Givebutter in PlayaOS.** Go to **Admin → Settings → Integrations → Givebutter**. Paste the camp's Givebutter **API key** and **webhook signing secret** (both from the Givebutter dashboard) and save. Copy the **webhook URL** shown on that panel.
2. **Add the webhook in Givebutter.** In the Givebutter dashboard, add a webhook pointing at the copied URL (`https://{slug}.playaos.app/api/webhooks/givebutter`) for transaction/ticket events.
3. **Verify with a test donation.** Make a small test donation (use the `GivebutterDonateButton` widget from `@playaos/react`, or the camp's Givebutter page). Confirm a `payments` row appears for the donor and that the webhook delivery succeeds in Givebutter's webhook logs.
4. **Attribute donors (optional).** If embedding the donate flow, pass the member's `profileId` to `GivebutterDonateButton` (or append `utm_source=playaos&playaos_member=<profileId>` to the donate URL) so payments are attributed to the right member automatically.
5. **Disable the Zapier zap.** Once the direct path is verified, turn off the camp's Givebutter → Zapier zap. The `zapier-payment` route stays available for any camp still on the legacy path.

## Rollback

Re-enable the Zapier zap and disable (or delete) the Givebutter connection in **Settings → Integrations** (the panel's *Disable* / *Disconnect* actions). The legacy path resumes immediately.

## Deprecation timeline

**TBD — to be coordinated.** The `zapier-payment` route and the global `GIVEBUTTER_WEBHOOK_SECRET` env fallback remain supported until every camp has migrated. A removal date will be set once all active camps are on the direct path; this doc will be updated with the cutoff.
