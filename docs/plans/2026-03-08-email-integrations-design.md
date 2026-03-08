# Email Integrations Design

**Date:** 2026-03-08
**Status:** Validated

## Goal

Multi-tenant email infrastructure with a provider abstraction layer, per-org credentials, and a platform console integrations UI. Free orgs send no automated email. Paid orgs send via their own configured provider or fall back to PlayaOS's Resend account.

---

## Decisions

| Question | Decision |
|---|---|
| When is email provisioned? | Automatically on org creation (domain registered, no cost) |
| What emails route through org's provider? | All member-facing automated emails |
| Free tier email? | No automated email — integrations page shows upgrade CTA |
| DNS automation? | Manual copy-paste only (Resend returns records on domain create) |
| Providers at launch | Resend (org key) + SMTP |
| Framework | Provider abstraction makes adding SendGrid, Mailchimp, Brevo, etc. trivial |
| Future integrations | Segment (camp-level analytics), additional email providers |
| Platform scope | Platform console also has its own integrations for sending to super admins |

---

## Architecture

### Provider Abstraction (`src/lib/email/providers/`)

```ts
interface EmailProvider {
  sendEmail(params: SendEmailParams): Promise<SendEmailResult>;
  sendBulkEmails(params: SendBulkParams): Promise<SendBulkResult>;
}
```

Implementations:
- `ResendProvider` — uses org's Resend API key; falls back to PlayaOS master key + org's verified `resendDomainId`
- `SmtpProvider` — nodemailer, accepts host/port/user/pass

**`getEmailProvider(orgId: string | null): Promise<EmailProvider>`**

Resolution order:
1. `orgId === null` → load platform integration row → return platform provider
2. Check org plan → if free, throw `PlanLimitError("email")`
3. Load org's active row from `org_integrations`
4. If found → decrypt credentials → instantiate provider → return
5. If not found → `ResendProvider` with PlayaOS master key + org's verified `resendDomainId` (from `metadata`)
6. If no verified domain → send from `playaos.app` domain

### Existing Email API (`src/lib/email/client.ts`)

`sendEmail()` and `sendBulkEmails()` gain an optional `orgId?: string` param. Member-facing call sites pass their `orgId`. Platform emails omit it (defaults to `null` → platform provider).

---

## Database Schema

```sql
CREATE TABLE org_integrations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      UUID REFERENCES organizations(id) ON DELETE CASCADE, -- nullable for platform scope
  scope       TEXT NOT NULL DEFAULT 'org',  -- 'org' | 'platform'
  provider    TEXT NOT NULL,                -- 'resend' | 'smtp' | 'sendgrid' | ...
  credentials JSONB NOT NULL DEFAULT '{}', -- AES-256-GCM encrypted at rest
  metadata    JSONB NOT NULL DEFAULT '{}', -- non-secret state (dns records, domain_id, status)
  is_active   BOOLEAN NOT NULL DEFAULT false,
  verified_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, provider)
);
```

**`credentials` shapes:**
```ts
// resend
{ apiKey: "re_..." }

// smtp
{ host: "smtp.example.com", port: 587, secure: false, user: "...", pass: "..." }
```

**`metadata` shape (org using PlayaOS Resend):**
```ts
{
  resendDomainId: "4dd369bc-...",
  verificationStatus: "pending" | "verified" | "failed",
  dnsRecords: [
    { record: "DKIM", name: "abc._domainkey", type: "CNAME", value: "abc.dkim.amazonses.com.", ttl: "Auto", status: "not_started" },
    { record: "SPF",  name: "send",           type: "MX",    value: "feedback-smtp.us-east-1.amazonses.com", priority: 10, ttl: "Auto", status: "not_started" },
    { record: "SPF",  name: "send",           type: "TXT",   value: "v=spf1 include:amazonses.com ~all", ttl: "Auto", status: "not_started" }
  ]
}
```

Credentials encrypted with `INTEGRATION_ENCRYPTION_KEY` env var (AES-256-GCM) via a `src/lib/crypto/integration.ts` util.

---

## Resend Domain Lifecycle (Orgs Using PlayaOS Account)

1. Org enters their domain in the integrations UI
2. Server action calls `POST /domains` on PlayaOS master Resend key
3. Response includes all DNS records → stored in `org_integrations.metadata`
4. UI renders DNS records table with copy-per-record buttons
5. "Check verification" button → calls `POST /domains/{id}/verify` → updates `verified_at` and status
6. On verified: `is_active = true`, emails route through PlayaOS key scoped to this domain

---

## Platform Console UI

### Org Integrations
**Route:** `src/app/(platform)/orgs/[orgId]/integrations/page.tsx`
**Nav:** `Orgs > [Org Name] > Integrations`

- Free orgs: page visible, upgrade banner, cards grayed out
- Paid orgs: full access

**Provider card states:**
1. **Not configured** — "Connect" button opens form modal
2. **Configured / pending** — shows DNS records table (Resend) or test button (SMTP); "Check status" CTA
3. **Active** — verified badge, "Edit" + "Disconnect" actions

**Resend card flow:**
- Enter domain → server action → `POST /domains` → store metadata → show DNS records
- "Check verification" → verify endpoint → update status

**SMTP card flow:**
- Enter credentials → "Send test email" validates before saving
- On success → encrypt + save, `is_active = true`

**Extensibility:** Adding a new provider = add a card component + a provider implementation. No schema changes needed.

### Platform Integrations
**Route:** `src/app/(platform)/settings/integrations/page.tsx`
**Nav:** `Settings > Integrations`
**Access:** PlayaOS operators only (internal super admins)

Same card design. `scope = 'platform'`, `org_id = null`. Used for platform emails to org owners and super admins (billing notices, account events, etc.).

---

## Future Integrations (Same Framework)

| Provider | Category | Notes |
|---|---|---|
| SendGrid | Email | Add provider impl + card |
| Mailchimp | Email | Add provider impl + card |
| Brevo | Email | Already used for platform campaigns; org-level would be separate |
| Segment | Analytics | Camp connects own Segment workspace; `analytics.js` posts to it |

Segment integration would use the same `org_integrations` table with `provider = 'segment'` and `credentials = { writeKey: "..." }`.
