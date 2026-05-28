# Org Integrations migration to platform — design

**Date:** 2026-05-28
**Status:** Approved (brainstorming)
**Scope:** Slice 3 of the org-settings migration. Relocates the **org-credential integration admin UIs** from the camp portal to the platform console (`/orgs/[orgId]/integrations`). Covers outbound **webhooks**, **Crowded** (banking), **Givebutter**, and an **OAuth-clients dedupe**. Google Calendar is handled by its own spec (dual-auth, schema change). Resend/Google services stay in the portal for now (camp-coupled email broadcasts).

## Background

Portal integration admin UIs live in `apps/portal/src/app/admin/settings/integrations/` and talk to `dbAdmin` **directly via portal server actions** (`givebutter-actions.ts` [shipped in #519], `crowded-actions.ts`, `webhooks/webhooks-actions.ts`, `oauth-clients-actions.ts`). The platform console at `/orgs/[orgId]/integrations` already owns **OAuth clients** (provisioning + table). Platform mutates through the API (tRPC/api-client), so it cannot call portal server actions — relocating an integration means moving its mutation logic into an API procedure.

## Decisions (from brainstorming)

1. **Migrate:** outbound webhooks, Crowded, Givebutter (admin UIs) + remove the duplicate portal OAuth-clients surface.
2. **Backend home:** the **existing `integrations` tRPC router** (`services/api/src/trpc/routers/integrations.ts`, currently Google/Documenso) — add the org-integration CRUD procedures there (do not create a second router).
3. **Authz:** super_admin of the **target org** (route `orgId`), self-service; PlayaOS-staff cross-org deferred — consistent with Slices 1/2.
4. **Stays in portal:** Resend contact-sync + Google services (camp-coupled). **Google Calendar** is re-architected in its own spec (org camp-calendar → platform; interviewer → portal).

## Approach

**Extend the existing `integrations` tRPC router** (`services/api/src/trpc/routers/integrations.ts` — currently holds Google + Documenso procedures) with the per-integration procedures (porting the portal `dbAdmin`-direct action logic), add panels to the platform integrations page, and remove the portal admin UIs + actions. Sliced per integration (C1 Givebutter → C2 Webhooks → C3 Crowded → C4 OAuth dedupe).

## Components

### API — extend the existing `integrations` tRPC router
(Note: `services/api/src/trpc/routers/integrations.ts` already exists for Google/Documenso — add to it, don't create a second router.) Each procedure takes the target `orgId` and verifies the caller is a **super_admin of that org** (`ForbiddenError` otherwise).
- **givebutter:** `get` (masked — never returns raw apiKey/webhookSecret), `save` (upsert; rejects empty), `setActive`, `disconnect`. Port from portal `givebutter-actions.ts`.
- **crowded:** `connectExisting`, `submitBankingApplication`, `getStatus`. Port from `crowded-actions.ts`.
- **webhooks:** `list`, `create`, `update`, `rotateSecret`, `delete`, `listDeliveries`. Port from `webhooks/webhooks-actions.ts`. Preserve the secret-shown-once + https-only behavior.

### Platform UI — `/orgs/[orgId]/integrations`
- Add **Givebutter**, **Crowded**, **Webhooks** panels alongside the existing OAuth section. Component-action prop pattern. Preserve Givebutter secret masking + webhook secret-shown-once. Show the per-org webhook URL (`{slug}.playaos.app/api/webhooks/givebutter`).

### Removals (portal)
- `givebutter-actions.ts` / `givebutter-panel.tsx` + the page wiring (#519), `crowded-actions.ts` + UI, the `webhooks/` subtree, `oauth-clients-actions.ts` + `oauth-clients-table.tsx` (platform owns OAuth). Update the portal integrations `page.tsx` + nav links.

## Unchanged (server-side, not moved)
`/api/webhooks/givebutter` receiver + `processGivebutter*`, outbound-webhook delivery (Edge Function + pgmq), HMAC signing, and the Slice-1/2 `givebutter_integrations` + `outbound_webhook_*` schema. Only admin management UIs move.

## Data model

No schema change — `givebutter_integrations`, `outbound_webhook_endpoints`/`_deliveries`, the `organizations` crowded* columns, and `oauth_clients` already exist.

## Error handling

Preserve each integration's existing checks (member/admin caps, https-only webhook URL, Givebutter empty-secret guard, duplicate conflicts). `ForbiddenError` when the caller is not a super_admin of the target org.

## Testing

- **API:** `integrations` router per-integration CRUD + super_admin-of-target-org authz; port the removed portal action tests.
- **Platform UI:** each panel via actions-as-props; Givebutter masking; webhook secret-shown-once.

## Slicing (per-integration PRs)

- **C1 Givebutter** (freshest — relocates #519): add integrations.givebutter procedures + platform panel → remove portal givebutter surfaces.
- **C2 Webhooks** → **C3 Crowded** → **C4 OAuth dedupe** (remove portal OAuth surface; platform already owns it).

## Out of scope (separate specs)

- Google Calendar dual-auth (own spec).
- Resend / Google services (camp-coupled, stay in portal for now).
- Receiver/delivery internals; Slices B (developer keys), D (security/audit).

## Constraints respected

- The single-org→multi-org authz generalization (target `orgId` + super_admin check) is applied consistently with Slices 1/2.
- Webhook receiver URL still resolves per-org via host (`{slug}.playaos.app`).
- Platform mutates via the API layer, not direct db writes.
