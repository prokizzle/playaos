# Integrations Abstraction Design

**Goal:** Abstract all hardcoded third-party integrations into a configurable registry. Org owners manage their own provider credentials in the platform console. PlayaOS operators configure system-wide defaults and premium feature gates.

**Architecture:** Extend the `orgIntegrations` table to serve as a universal integration registry. Layer a notification channel system on top so camps toggle which delivery channels fire for each automation event. Auto-provision Documenso teams on org creation.

---

## Integration Registry

Every third-party service connection lives in `orgIntegrations` with encrypted credentials and an active toggle.

| Integration | Scope | Gating | Provisioning |
|------------|-------|--------|-------------|
| Brevo | Per-org (bring your own key) | Paid plans | Manual setup |
| Segment | Per-org or platform fallback | Enable/disable per org | Manual setup |
| Documenso | Per-org (auto-provisioned) | All paid plans | Auto-create team on org creation |
| OneSignal | Platform-level (single app) | Premium feature gate | Stays platform-wide |
| SMS/WhatsApp | Per-org | Premium | Future — same pattern as Brevo |

**Stays hardcoded (platform infrastructure):**
- Sentry — error tracking, no per-org value
- Firebase — feature flags, platform control
- Clerk — auth, architectural constraint
- SheetDB — legacy, deprecate when ready

---

## Notification Channel System

PlayaOS defines automation triggers. Camps configure which channels deliver them.

### Events

System events that can trigger notifications:
- `member_approved`, `member_invited`, `application_received`
- `payment_received`, `payment_failed`
- `shift_reminder`, `document_ready`
- `broadcast` (manual admin send)

### Channels

Each channel maps to an integration provider:
- `email` — Resend/SMTP (already built)
- `email_automation` — Brevo (drip sequences, contact sync)
- `push` — OneSignal (premium)
- `sms` — Future: Twilio or similar (premium)
- `whatsapp` — Future (premium)

### Per-Org Channel Config

New table `org_notification_channels`:

```sql
CREATE TABLE org_notification_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT false,
  events TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(org_id, channel)
);
```

### Plan Gating by Channel

| Channel | Free | Camp | Network |
|---------|------|------|---------|
| `email` | No | Yes | Yes |
| `email_automation` | No | Yes | Yes |
| `push` | No | No | Yes |
| `sms` | No | No | Yes |
| `whatsapp` | No | No | Yes |

### Dispatch Flow

1. Event fires (e.g. `member_approved` for org X)
2. Query `org_notification_channels` for org X
3. For each enabled channel that includes this event:
   - Check plan gating
   - Resolve provider via `getIntegrationProvider(orgId, providerName)`
   - Dispatch message

---

## Documenso Auto-Provisioning

On org creation (`createOrg()` in `src/app/(platform)/orgs/new/actions.ts`):

1. Call self-hosted Documenso API: `POST /api/v1/teams` with org name
2. Store returned team ID and API token in `orgIntegrations`:
   ```
   { orgId, scope: "org", provider: "documenso",
     credentials: encrypt({ teamId, apiToken }),
     isActive: true }
   ```
3. All Documenso calls use `getDocumensoClient(orgId)` to resolve team-scoped credentials

`DOCUMENSO_HOST` stays as an env var — same self-hosted URL for all orgs. Only the team credentials vary.

---

## Generalized Provider Resolution

One resolver per integration type. Each follows the same pattern but maintains its own credential schema and type safety.

```ts
// Shared helper — eliminates duplicated DB query logic
async function resolveIntegration(
  orgId: string | null,
  provider: string
): Promise<OrgIntegration | null>
  // 1. Query for org row (if orgId provided)
  // 2. Fall back to platform row (orgId = null)
  // 3. Return null if neither exists

// Typed resolvers — one per integration
getEmailProvider(orgId)    // exists
getBrevoProvider(orgId)    // new
getSegmentProvider(orgId)  // new
getDocumensoClient(orgId)  // refactored
```

Each resolver:
1. Calls `resolveIntegration(orgId, providerName)`
2. Decrypts credentials into typed schema
3. Instantiates the provider client
4. Falls back to env var if no DB row exists
5. Throws `PlanLimitError` if org's plan disallows the integration

---

## Platform Console UI

### Org-Level (`/orgs/[orgId]/integrations`)

Expand existing page with new provider cards:

- **Brevo** — API key input, contact segment config
- **Segment** — write key input, enable/disable toggle
- **Documenso** — auto-provisioned status (read-only), team ID display

Below providers, a **Notification Channels** section:
- Grid of events (rows) vs channels (columns) with checkboxes
- Disabled channels show lock icon with plan upgrade prompt

### Operator-Level (`/settings/integrations`)

Expand existing page with:

- **OneSignal** — app ID + REST API key (platform-wide)
- **Documenso** — host URL, master API key for team provisioning
- **Brevo** — platform fallback key
- **Segment** — platform fallback write key

**Premium Features** section showing which plan tiers unlock which channels.

### Access Control

Route-based separation (already in place):
- `/settings/...` — operator-only, `requirePlatformAdmin()` check
- `/orgs/[orgId]/...` — org owner, `requireOrgOwner()` check

---

## Migration Phases

Each phase ships independently.

### Phase 1: Foundation

- Extract `resolveIntegration()` shared helper from `getEmailProvider()`
- Add plan limit nouns: `push_notifications`, `email_automation`, `sms`
- Update `PLANS` config with channel gating per tier
- Create `org_notification_channels` migration (011)

### Phase 2: Provider Abstractions

- Brevo: extract from `src/lib/analytics/destinations/brevo.ts` into `BrevoProvider`
- Segment: extract from `src/lib/analytics/destinations/segment.ts` into `SegmentProvider`
- Documenso: refactor `src/lib/documenso/client.ts` to accept registry credentials

### Phase 3: Documenso Auto-Provisioning

- Add team creation to `createOrg()` flow
- Store provisioned credentials in `orgIntegrations`
- Update all Documenso call sites to use `getDocumensoClient(orgId)`

### Phase 4: Notification Channels

- Build channel dispatch engine (event → enabled channels → provider)
- Refactor `sendBrevoEvent()` call sites to use channel system
- OneSignal premium gating

### Phase 5: Platform Console UI

- Expand org integrations page: Brevo, Segment, Documenso cards
- Expand operator settings: OneSignal, Documenso host, fallback keys
- Channel toggle panel (events x channels checkbox grid)
