# Crowded Financial Integration — Design Spec

**Date:** 2026-03-31
**Status:** Approved
**Scope:** Banking onboarding, dues collection, member sync, webhook handling, lite provider options

---

## Overview

Crowded is a financial management platform for non-profits. PlayaOS integrates with Crowded as a partner to give camps a real bank account and a fully integrated dues collection flow. Crowded becomes the financial system of record; PlayaOS owns member data and operations.

**Philosophy:** PlayaOS owns members and operations. Crowded owns money. Minimize data duplication; outsource financial complexity to Crowded.

**Revenue model:** Crowded charges PlayaOS a partner access fee (absorbed into PlayaOS pricing tiers). Crowded's 3% transaction fee is a pass-through cost. PlayaOS does not take an additional cut per transaction.

---

## Provider Tiers

| Tier | Provider | Features |
|---|---|---|
| Full-featured | Crowded | Banking, dues collection, refunds, accounting dashboard |
| Lite | Givebutter | Embedded widget, manual/Zapier payment sync |
| Lite | Zeffy | External payment link, Zapier payment sync |
| None | — | Manual payment recording only |

---

## Section 1: Entity Mapping & Data Model

### Hierarchy

```
PlayaOS Platform (= Crowded Partner)
└── Org (= Crowded Organization + Chapter)
    └── Profile/Member (= Crowded Contact)
        └── Dues Payment (= Crowded Intent)
```

Crowded's Organization and Chapter are created 1:1 with a PlayaOS org. A single chapter per org covers the primary use case; subaccounts can be used for departments or art projects in a future phase.

### Schema Additions

```sql
-- orgs table (existing, additions)
crowded_org_id        text          -- Crowded Organization ID
crowded_chapter_id    text          -- Crowded Chapter ID
financial_provider    text          -- 'crowded' | 'givebutter' | 'zeffy' | null
crowded_status        text          -- 'pending_application' | 'active' | 'rejected' | null

-- profiles table (existing, additions)
crowded_contact_id    text          -- Crowded Contact ID (null for non-Crowded orgs)
crowded_sync_pending  boolean       -- true if member approval sync to Crowded failed

-- dues_collections table (new)
-- One row per dues cycle per org (e.g., "2026 Camp Dues")
id                    uuid          PRIMARY KEY
org_id                uuid          NOT NULL  REFERENCES orgs(id)
title                 text          NOT NULL
camp_year             integer       NOT NULL
crowded_collection_id text          UNIQUE    -- null until created in Crowded
status                text          -- 'draft' | 'active' | 'closed'
created_at            timestamptz   DEFAULT now()

-- payments table (existing, additions)
crowded_intent_id     text          UNIQUE    -- Crowded Intent ID (indexed for webhook routing)
crowded_payment_id    text                    -- Crowded Payment ID (for refunds)
dues_collection_id    uuid          REFERENCES dues_collections(id)
```

### Source of Truth

| Data | Owned by |
|---|---|
| Member info, roles, shelter, application status | PlayaOS |
| Bank account details, balances, transaction history | Crowded |
| Payment status | Crowded (primary), PlayaOS (synced replica) |
| Discount codes, scholarships | PlayaOS |

---

## Section 2: Org Onboarding Wizard

### Wizard Flow

```
Step 1: Camp basics        — name, slug, type, camp year
Step 2: Banking setup?
    ├── "Set up new banking"          → continue to steps 3–5
    ├── "Connect existing account"    → enter org/chapter IDs → validate → done
    └── "Skip for now"                → financial_provider = null
Step 3: Legal entity       — org name, EIN, address (→ Crowded Organization)
Step 4: Primary officer    — name, DOB, address (→ Crowded Chapter + KYC)
Step 5: Bank application   — consent checkbox → submit → async review
Step 6: Done               — camp created, banking "pending review"
```

### API Calls

| Step | Crowded Call | PlayaOS Action |
|---|---|---|
| After step 3 | `POST /api/v1/organizations` | Save `crowded_org_id` |
| After step 4+5 | `POST /api/v1/chapters` | Save `crowded_chapter_id` |
| Step 5 submit | `POST /api/v1/chapters/:id/applications` | Set `crowded_status = 'pending_application'` |
| Connect existing | `GET /api/v1/organizations/:id` + `GET /api/v1/chapters/:id` | Validate access, save IDs |

### Connecting an Existing Crowded Account

When a camp connects an existing Crowded chapter, their Crowded account may already have contacts and/or collections that don't correspond to PlayaOS records. The connection flow handles this as follows:

- **Pre-existing contacts** — PlayaOS makes no attempt to import or reconcile them. Going forward, PlayaOS profiles are the source of truth and will create new contacts on approval sync. Pre-existing Crowded contacts are orphaned (not deleted — Crowded remains the accounting system).
- **Pre-existing collections** — PlayaOS does not import historical collections. New dues cycles created in PlayaOS will create new Crowded collections. Historical financial data remains visible in the Crowded dashboard only.
- **Implication:** Admins connecting an existing account should be warned that historical Crowded data is not visible in PlayaOS — only data created after the connection will sync.

### UX Notes

- Camp is fully usable in PlayaOS immediately after step 6 — banking is async review
- Admin panel shows "Banking setup in review" banner until `crowded_status = 'active'`
- PII collected for KYC (officer DOB, address) is passed to Crowded and not stored in PlayaOS
- If Crowded API fails mid-wizard, the org is created in PlayaOS and the Crowded setup is resumable from **Settings → Financial**

### Application Outcomes

| Crowded Event | PlayaOS Action |
|---|---|
| `application.approved` | `crowded_status = 'active'`, notify admin, unlock dues collection |
| `application.rejected` | `crowded_status = 'rejected'`, notify admin with reason, allow resubmission |

---

## Section 3: Member Sync

Member data flows one-directionally from PlayaOS to Crowded. Crowded contacts are always derived from PlayaOS profiles — never updated directly in Crowded.

### Sync Triggers

| PlayaOS Event | Crowded Action |
|---|---|
| Member approved (`status → approved`) | `POST /contacts` (bulk, up to 100) — save `crowded_contact_id` |
| Member profile updated (name/email/phone) | `PATCH /contacts/:id` |
| Member archived | `POST /contacts/:id/archive` |
| Dues collection created | Create intents for all approved members without `crowded_intent_id` |

### Required Contact Fields

Crowded requires: `firstName`, `lastName`, `mobile` (E.164), `email`, `dateOfBirth`.

PlayaOS collects all of these in the application form. Phone numbers are normalized to E.164 on sync.

**Prerequisite action:** Confirm whether `dateOfBirth` is already collected in the PlayaOS application form. If not, it must be added as a required field before member sync can work for Crowded orgs. This is a blocking dependency for implementation.

### Sync Resilience

- Members that fail to sync are flagged `crowded_sync_pending = true`
- Admin is notified; sync retried on next reconciliation run
- A member without a `crowded_contact_id` is excluded from dues collection until resolved
- Bulk approvals batch contact creation (Crowded supports 100 per request)
- Each sync call uses `profileId` as the idempotency key

---

## Section 4: Dues Collection Flow

### Collection Creation (Admin)

```
Admin creates "2026 Camp Dues" collection in PlayaOS
  → POST /collections { title: "2026 Camp Dues" }   (donation mode — no fixed amount)
  → Save crowded_collection_id
  → For each approved member with crowded_contact_id:
       Calculate requestedAmount:
         tier base price
         × active pricing window
         - scholarship amount
         - discount codes applied
       POST /collections/:id/intents { contactId, requestedAmount, successUrl, failureUrl }
       Save crowded_intent_id + payment_url on dues_payment record
```

**Donation mode** (no fixed `requestedAmount` at collection level) is used so each intent can carry the correct per-member amount based on tier, pricing window, scholarships, and discount codes. All discount/scholarship logic stays in PlayaOS; Crowded only sees the final net amount.

### Payment Flow (Member)

```
Member visits "Pay Dues" in PlayaOS
  → PlayaOS retrieves payment_url from dues_payments
  → Renders iframe at payment_url (or redirect if iframe blocked)
  → Member pays on Crowded-hosted page
  → Crowded webhook fires → payment_status updated to 'paid'
  → Member sees "Paid ✓" on next load
```

### Payment Status Lifecycle

| Crowded Webhook | PlayaOS Status |
|---|---|
| `payment.succeeded` | `paid` |
| `payment.failed` | `failed` |
| `refund.processed` | `refunded` |

**Note:** PlayaOS writes `payment_status = 'pending'` locally when the intent is created via the API call — not via a webhook. The `intent.created` webhook event is not used; PlayaOS owns the creation moment.

### Admin Operations

| Operation | Mechanism |
|---|---|
| View per-member payment status | Webhook-synced, no API polling |
| Trigger refund | `POST /payments/:id/refund` → status → `refunded` |
| Send payment reminder | Pull `payment_url` from DB, send via existing email system |
| Late joiner (member approved after collection) | Intent auto-created on approval sync |

---

## Section 5: Webhook Handling

### Endpoint

`POST /api/webhooks/crowded`

### Signature Verification

```
1. Read X-Crowded-Signature header
2. HMAC-SHA256(webhook_secret, raw request body)
3. Compare — reject 401 if mismatch
4. Return 200 immediately
5. Process event asynchronously
```

Webhook secret is stored as an environment variable, set once during partner setup.

### Handled Events

| Event | Action |
|---|---|
| `application.approved` | `crowded_status = 'active'`, notify admin |
| `application.rejected` | `crowded_status = 'rejected'`, notify admin with reason |
| `payment.succeeded` | `payment_status = 'paid'`, record `crowded_payment_id` |
| `payment.failed` | `payment_status = 'failed'`, optionally notify member |
| `refund.processed` | `payment_status = 'refunded'` |

**Idempotency:** Check if `crowded_payment_id` already exists before updating. Crowded delivers at-least-once — duplicate events must be no-ops.

**Multi-tenant routing:** The webhook payload includes `crowded_intent_id` (or `crowded_payment_id`). PlayaOS looks up the matching `dues_payments` row by `crowded_intent_id` to identify the org and member — no org context is needed in the URL. All subsequent DB operations include the resolved `orgId` to satisfy multi-tenant query requirements.

**Webhook registration** happens once during PlayaOS backend setup (partner-level, not per-org).

### Three-Layer Reliability

| Layer | Mechanism | Catches |
|---|---|---|
| Primary | Webhook → instant update | ~99% of events |
| Secondary | Hourly cron reconciliation | Missed/failed webhooks |
| Manual | Admin-triggered reconcile button | One-off investigations |

### Automatic Reconciliation (Cron)

```
# vercel.json
{ "path": "/api/cron/crowded-reconcile", "schedule": "0 * * * *" }
```

**Logic:**
```
For each org where financial_provider = 'crowded' AND crowded_status = 'active':
  For each active dues_collection with crowded_collection_id:
    GET /collections/:id/intents (paginated)
    For each intent where local status ≠ Crowded status:
      Patch local record to match Crowded
      Log correction
  For each org with crowded_status = 'pending_application':
    GET /chapters/:id/applications
    Update crowded_status if changed
```

More than 5 discrepancies in a single cron run triggers an admin alert.

---

## Section 6: Lite Options

Givebutter and Zeffy remain as legacy/lite options for camps that do not want full banking onboarding.

### Feature Comparison

| Feature | Crowded | Givebutter | Zeffy |
|---|---|---|---|
| Banking | ✅ | ❌ | ❌ |
| Automatic dues sync | ✅ webhook | Zapier bridge | Zapier bridge |
| Member payment status | ✅ automatic | ✅ manual or Zapier | ✅ manual or Zapier |
| Embedded payment UI | ✅ iframe | ✅ widget embed | ❌ external link |
| Refunds via PlayaOS | ✅ | ❌ | ❌ |
| Accounting dashboard | Crowded UI | Givebutter UI | Zeffy UI |

### Zapier Bridge

```
Givebutter/Zeffy payment event
  → Zapier webhook trigger
  → POST /api/webhooks/zapier-payment { provider, email, amount, status }
  → Match member by email
  → Update payment_status
```

Authentication: shared secret passed as `Authorization: Bearer <secret>` header (not in URL — URL secrets appear in logs and referrer headers).

Admins on lite providers can manually record payments (existing feature) or upgrade to Crowded from **Settings → Financial** at any time.

---

## Error Handling Summary

| Scenario | Handling |
|---|---|
| Crowded API down during wizard | Retry with backoff; org created in PlayaOS; Crowded setup resumable from Settings |
| Member sync fails on approval | Retry queued; member flagged `crowded_sync_pending`; admin notified |
| Intent creation fails | Hourly cron scans for approved members with `crowded_contact_id` but no `crowded_intent_id` on an active collection and retries; member shows "payment link pending" until resolved |
| Webhook signature invalid | Return 401, log, alert |
| Cron finds >5 discrepancies | Auto-patch + log + admin alert |
| Bank application rejected | Notify admin with reason; allow resubmission from Settings |

---

## Open Questions (confirm with Crowded)

1. **Existing account linking** — Can a camp's independent Crowded account be linked to a PlayaOS partner key, or does it require migration?
2. **Iframe support** — Does Crowded's hosted payment page allow iframe embedding, or is redirect the only option?
3. **White-label** — Is a white-labeled payment page available under the partner agreement?
4. **Donation mode per-intent amounts** — Does donation mode support a non-zero default `requestedAmount` per intent (not just open-ended)?
5. **Partner API key scope** — Does the PlayaOS partner key have read access to chapters created outside of PlayaOS (needed for "connect existing account" validation)?

---

## Out of Scope (this phase)

- Subaccounts for departments / art projects
- Admin per-diem and vendor wallets (separate feature, Crowded wallet/perdiem accounts)
- Fundraising campaigns (donation collections for community members)
- Zeffy setup UI (Zapier bridge is sufficient for now)
- Multi-year collection migration
