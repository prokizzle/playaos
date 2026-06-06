# Givebutter API Surface Analysis

**Date:** 2026-06-06
**Source:** `docs.givebutter.com/openapi.json` (scraped via Firecrawl)
**Existing:** ADR-026 (`givebutter_integrations` table, per-org API key + webhook secret, Slices 1-3 defined but not implemented)

## API surface summary

Base: `https://api.givebutter.com/v1/`. Auth: `Authorization: Bearer <api_key>` (per-org from `givebutter_integrations.api_key`).

| Surface | Methods | Coverage |
|---|---|---|
| **Campaigns** | GET/POST/GET:1/PUT/DELETE | Full CRUD |
| **Campaign Tickets** | GET/POST/GET:1 | Create + Read (no update/delete) |
| **Campaign Discount Codes** | GET/POST/GET:1/PUT/DELETE | Full CRUD |
| **Transactions** | GET/POST/GET:1/PUT | Create + Read + Update |
| **Tickets** | GET/GET:1 | Read-only |
| **Webhooks** | GET/POST/GET:1/PUT/DELETE | Full CRUD |
| **Contacts** | GET/POST/GET:1/PUT/DELETE/restore | Full CRUD + restore |
| **Funds** | GET/POST/GET:1/PUT/DELETE | Full CRUD |
| **Pledges** | GET/GET:1 | Read-only |
| **Recurring Plans** | GET/GET:1 | Read-only |
| **Payouts** | GET/GET:1 | Read-only |
| **Messages** | GET/GET:1 | Read-only |
| **Campaign Members** | GET/GET:1/DELETE | Read + Remove |
| **Campaign Teams** | GET/GET:1/DELETE | Read + Remove |
| **Contact Activities** | GET/POST/GET:1/PUT/DELETE | Full CRUD |
| **Contact Tags** | POST(sync/add/remove) | Sync/add/remove |
| **Households** | GET/POST/GET:1/PUT/DELETE | Full CRUD |
| **Webhook Activities** | GET/GET:1 | Read-only |

## Top-tier surfaces for deep Givebutter integration

### 1. Campaigns + Tickets + Discount Codes (Tier 1 — highest value)

**Campaigns** CRUD gives us full lifecycle management of fundraising campaigns from PlayaOS:
- Create a campaign when a camp creates their dues/donation page
- Update campaign details (title, goal, end date) from PlayaOS admin
- Delete/archive campaigns

**Campaign Tickets** (Create + Read) enables programmatic ticket-type management:
- Create ticket tiers directly from PlayaOS (name, price, quantity)
- Map Givebutter ticket types to camp fee tiers or event types
- Read ticket inventory for dashboards

**Campaign Discount Codes** CRUD is the key unlock for camp-specific promotions:
- Generate discount codes for early-bird pricing, volunteer discounts, referral codes
- Set amount (fixed) or percentage discounts per code
- Limit uses per code
- Apply codes to specific ticket items
- Active/inactive toggle from PlayaOS admin

**Integration model:** Each camp's PlayaOS dues/fees are synced into a Givebutter campaign. Tickets = fee tiers. Discount codes = camp promotions. Webhooks notify PlayaOS when purchases happen.

### 2. Transactions (Tier 1 — event-driven)

Create transactions for offline/manual payments synced back to Givebutter. Read transactions for reconciliation dashboards. The existing webhook receiver (`processGivebutterPayment`) already handles inbound transaction events — this adds the outbound surface.

### 3. Webhooks (Tier 1 — critical for full loop)

Programmatic webhook registration via the API (not manual in the Givebutter dashboard):
- Create webhook subscriptions per-camp automatically when they connect Givebutter
- Update webhook URLs if the camp's PlayaOS URL changes
- Delete webhooks on disconnect
- Webhook activity feed for debugging

### 4. Contacts (Tier 2 — CRM sync)

Map Givebutter contacts to PlayaOS profiles/contacts:
- Create a Givebutter contact when a new member signs up
- Tag contacts (member/volunteer/alumni) for segmentation
- Sync contact activities (donation history) back to PlayaOS member profiles

### 5. Funds (Tier 2 — accounting)

Read/manage Givebutter funds (designated accounts) for camp financial tracking.

## What PlayaOS can cover today vs what needs new work

**Already in place:**
- `givebutter_integrations` table (per-org API key) — ADR-026 Slice 1 (migration authored, not applied)
- Inbound webhook receiver (`processGivebutterPayment`, `processGivebutterTicket`) — single-org
- Givebutter widget embed (SDK component for donation buttons on external sites)

**Needed for Tier 1 (Campaigns + Tickets + Discounts):**
1. **Apply Slice 1 migration** — `givebutter_integrations` table to live DB
2. **Outbound API client** — a `givebutter-client.ts` in `portal-data` or `portal-infra`, using `api_key` from the DB row, with methods: `listCampaigns`, `createCampaign`, `getDiscoutCodes`, `createDiscountCode`, etc.
3. **Per-org webhook routing** (Slice 2) — the webhook receiver resolves org from the `signature` header by trial-verifying against active `webhook_secret` rows (or a URL slug)
4. **Admin UI** (Slice 3) — connect Givebutter, generate webhook secret, manage campaigns/tickets/discounts from the PlayaOS admin dashboard
5. **PlayaOS-side controllers** that orchestrate: "create fee tiers as Givebutter tickets, create discount codes for volunteer pricing, listen for webhook events to mark dues as paid"

## Recommendation

**Phase 1 (unblock current integration):** Apply migration, build the outbound API client with Campaign + Discount Code + Transaction methods, and implement Slice 2 webhook routing. This unblocks the existing webhook processing for multi-tenant and gives camps the outbound surface.

**Phase 2 (campaign management surface):** Build PlayaOS admin UI and controllers that orchestrate Givebutter campaigns/tickets/discounts from the PlayaOS dashboard. This is the "deep integration" layer.

**Phase 3 (CRM + analytics):** Contacts sync, funds management, transaction reconciliation dashboards.

Priority surfaces from the API perspective: **Campaign Discount Codes** (CRUD) and **Campaign Tickets** (Create) are the highest-value, lowest-effort additions — they map directly to camp business functions (fee tiers, promo codes) and Givebutter provides full CRUD for both.
