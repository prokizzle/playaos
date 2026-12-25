# Custom Domain Registration & Connection

**Date:** 2026-03-06
**Status:** Draft

## Overview

Let camp organizers purchase or connect custom domains directly through Playa OS. Domains purchased through the platform are registered via the OpenSRS reseller API with automated DNS and SSL provisioning. Existing domains (Squarespace, GoDaddy, etc.) can be connected via a guided DNS setup for a one-time fee.

Revenue model: markup on registrations, renewals, and setup fees for connected domains.

## Revenue Summary

| Action | Your cost | Customer pays | Margin |
|--------|-----------|---------------|--------|
| `.com` registration | ~$9/yr | $18/yr | $9/yr recurring |
| `.org` registration | ~$10/yr | $19/yr | $9/yr recurring |
| `.camp` registration | ~$25/yr | $40/yr | $15/yr recurring |
| `.community` registration | ~$20/yr | $35/yr | $15/yr recurring |
| `.events` registration | ~$22/yr | $38/yr | $16/yr recurring |
| Connect existing domain | $0 | $10 one-time | $10 |

## Data Model

### New table: `org_domains`

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | PK |
| `orgId` | text | FK → organizations |
| `domain` | text | unique, e.g. `wafflecamp.com` |
| `tld` | text | `.com`, `.org`, `.camp`, etc. |
| `source` | enum | `purchased`, `squarespace_connect`, `connected` |
| `status` | enum | `dns_pending`, `active`, `expired`, `failed` |
| `opensrsOrderId` | text | nullable — only for purchased domains |
| `purchasedAt` | timestamp | |
| `expiresAt` | timestamp | nullable — only for purchased domains |
| `autoRenew` | boolean | default true |
| `wholesaleCostCents` | int | 0 for connected domains |
| `retailPriceCents` | int | setup fee for connected, annual price for purchased |
| `vercelDomainId` | text | from Vercel API response |
| `dnsVerified` | boolean | Vercel DNS check passed |
| `createdAt` | timestamp | |
| `updatedAt` | timestamp | |

The existing `organizations.customDomain` column is set to the active domain once `dnsVerified` flips to true. One active domain per org.

## User Flows

### Flow A: Purchase a Domain

**Where it appears:**
- During org creation (`/orgs/new`) — optional step after picking a slug, with "Skip" link
- In org settings (`/orgs/[orgId]/settings`) — "Custom Domain" section

**Steps:**

1. **Search** — User types a name (pre-filled with camp name). API checks availability across 5 curated TLDs via OpenSRS `lookupDomain`. If any are taken, a parallel request to Vercel AI Gateway generates alternative suggestions using the camp name as context. Alternatives are batch-checked against OpenSRS for availability.

2. **Select** — Results show exact matches first (available TLDs with pricing), then AI-suggested alternatives tagged "Suggested for you." Each row: domain name, availability badge, annual price, "Select" button.

3. **Pay** — Stripe Elements card input. Shows domain name, annual price, auto-renew disclosure. "Purchase domain" button.

4. **Provision** (server-side, sequential):
   - Charge Stripe at retail price
   - Register domain via OpenSRS (with CNAME → `cname.vercel-dns.com`)
   - Add domain to Vercel project via API (`POST /v10/projects/{id}/domains`)
   - Insert `org_domains` row with status `dns_pending`
   - Update `organizations.customDomain`

5. **Status** — UI shows "Setting up your domain..." and polls `GET /api/orgs/[orgId]/domain/status` every 5 seconds. Once Vercel confirms DNS + SSL, shows "Your domain is live!"

### Flow B: Connect via Squarespace

For camps with domains managed in Squarespace. Uses the Squarespace Connect API to update DNS programmatically — the customer never touches DNS settings.

**Steps:**

1. **Enter domain** — User types their existing domain name.

2. **Authenticate** — "Connect with Squarespace" button initiates Squarespace OAuth flow. User logs into their Squarespace account and grants domain management access.

3. **Confirm** — Show the domain and a confirmation: "We'll configure your domain to point to Playa OS. Your domain stays registered with Squarespace." Display the $10 setup fee.

4. **Pay** — Charge $10 setup fee via Stripe.

5. **Provision** (server-side, automated):
   - Squarespace Connect API: update DNS records (CNAME → `cname.vercel-dns.com`)
   - Add domain to Vercel project via API
   - Insert `org_domains` row (source: `squarespace_connect`)
   - Poll for DNS verification

6. **Status** — Same "Setting up your domain..." polling UI as Flow A. DNS changes via Squarespace Connect propagate quickly since it's a Tucows-managed domain.

No manual DNS configuration. No OpenSRS involvement. Domain stays registered at Squarespace — customer continues paying Squarespace for registration/renewals. Your cost: $0. Your revenue: $10.

### Flow C: Connect Manually (Other Registrars)

For domains registered outside Squarespace (GoDaddy, Namecheap, Cloudflare, etc.).

**Steps:**

1. **Enter domain** — User types their existing domain name.

2. **DNS instructions** — Registrar-agnostic steps:
   - "Log into your domain registrar"
   - "Go to DNS settings"
   - "Add a CNAME record: `@` → `cname.vercel-dns.com`"
   - "If your registrar doesn't support CNAME on root, add an A record: `@` → `76.76.21.21`"

3. **Verify** — User clicks "I've updated my DNS." System adds domain to Vercel, begins polling for verification.

4. **Pay** — Charge $10 setup fee via Stripe on successful DNS verification.

5. **Activate** — Insert `org_domains` row (source: `connected`, no `expiresAt`), set `organizations.customDomain`.

No OpenSRS involvement. Domain stays at the original registrar. Customer manages their own renewals there.

## Renewals (Purchased Domains Only)

OpenSRS auto-renews domains charged to the reseller account. Customer billing is handled by a daily cron job:

**`/api/cron/domain-renewals`:**
- Queries `org_domains` where `source = 'purchased'` and `expiresAt` is within 30 days
- **30 days before:** send renewal reminder email to org admin
- **7 days before:** charge stored Stripe payment method at retail price
- **On success:** update `expiresAt`, record wholesale/retail costs
- **On failure:** email admin, retry at 3 days and 1 day
- **If all retries fail:** disable `autoRenew`, send final warning

**On domain expiry:**
- Set status to `expired`
- Clear `organizations.customDomain`
- Camp falls back to `slug.playaos.com` automatically

## API Routes

| Route | Method | Purpose |
|-------|--------|---------|
| `/api/orgs/[orgId]/domain/search` | POST | Search availability + AI suggestions |
| `/api/orgs/[orgId]/domain/purchase` | POST | Stripe charge → OpenSRS register → Vercel add |
| `/api/orgs/[orgId]/domain/connect` | POST | Manual DNS: add to Vercel, poll, charge fee |
| `/api/orgs/[orgId]/domain/squarespace` | POST | OAuth callback: update DNS via Squarespace Connect, provision |
| `/api/auth/squarespace/callback` | GET | Squarespace OAuth callback handler |
| `/api/orgs/[orgId]/domain/status` | GET | Poll DNS verification + Vercel SSL status |
| `/api/orgs/[orgId]/domain` | GET | Current domain details |
| `/api/orgs/[orgId]/domain` | PATCH | Toggle auto-renew |
| `/api/cron/domain-renewals` | GET | Daily: renewal reminders + charges |

## UI Components

**`DomainSearchInput`** — Text input pre-filled with camp name. Submits to search API. Renders results grid: TLD rows with availability, price, and select button. AI suggestions section below.

**`DomainPurchaseCard`** — Selected domain confirmation. Stripe Elements card input. Purchase button with loading state. Transitions to status view on success.

**`DomainConnectCard`** — Two paths: "Connect with Squarespace" OAuth button, or "Other registrar" which shows manual DNS instructions. Both charge setup fee and poll for DNS verification.

**`DomainStatusCard`** — Renders based on status:
- `dns_pending`: progress indicator, polls every 5s
- `active`: green badge, domain link, renewal date, auto-renew toggle
- `expired`: warning badge, "Renew now" CTA
- `failed`: error state, retry button

All components receive actions as props per the component-action pattern.

## Pricing Configuration

Stored in `src/config/domains.ts`:

```ts
export const DOMAIN_PRICING = {
  tlds: [
    { tld: ".com",       wholesaleCents: 900,  retailCents: 1800 },
    { tld: ".org",       wholesaleCents: 1000, retailCents: 1900 },
    { tld: ".camp",      wholesaleCents: 2500, retailCents: 4000 },
    { tld: ".community", wholesaleCents: 2000, retailCents: 3500 },
    { tld: ".events",    wholesaleCents: 2200, retailCents: 3800 },
  ],
  connectFeeCents: 1000,
  aiSuggestionPrompt:
    "Suggest 6 alternative domain names for a Burning Man theme camp",
} as const;
```

## Environment Variables

| Variable | Purpose |
|----------|---------|
| `OPENSRS_API_KEY` | OpenSRS reseller API key |
| `OPENSRS_RESELLER_ID` | OpenSRS reseller account ID |
| `SQUARESPACE_CLIENT_ID` | Squarespace Connect OAuth app ID |
| `SQUARESPACE_CLIENT_SECRET` | Squarespace Connect OAuth secret |
| `VERCEL_API_TOKEN` | Persistent token for domain management |
| `STRIPE_SECRET_KEY` | Already exists (removed 2026-12-25 with platform billing) |

## Error Handling

**Purchase flow failures:**
- Stripe charge fails → show payment error, don't register domain
- OpenSRS registration fails after Stripe charge → refund Stripe, show error
- Vercel add fails after OpenSRS succeeds → domain is registered (you own it), status set to `failed`, retry button in UI

**Connect flow failures:**
- DNS not propagated → keep polling, show "Waiting for DNS..." (up to 48 hours)
- Vercel can't verify → show troubleshooting tips (wrong record type, TTL)

## Out of Scope (v1)

- Domain transfers (OpenSRS transfer-in from other registrars)
- Multiple domains per org
- Admin UI for adjusting pricing
- OpenSRS webhooks (cron handles renewals)
- Whois privacy toggle (enabled by default on registration)
- Subdomain management (e.g. `www.wafflecamp.com`)
