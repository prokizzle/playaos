# PlayaOS Developer Platform — Design Spec
**Date:** 2026-04-22  
**Status:** Approved  
**Author:** Nick Prokesch + Ops

---

## 1. Overview

PlayaOS is evolving from a single hosted camp portal into a developer platform. The platform remains the default product — camps can use it as-is. But camps that want control can now build their own experience using PlayaOS as infrastructure.

**The core insight:** Tech-savvy Burning Man camps are already building custom solutions with AI. PlayaOS should be the backend those AI agents reach for, not a UI they're forced to use.

---

## 2. Product Tiers

| Tier | Price | What you get |
|------|-------|-------------|
| **Free** | $0 | Full platform, ≤25 members, PlayaOS branding |
| **Camp** | $20/mo or $99/season | Unlimited members, custom branding, full API + SDK access, MCP server |

Season = May–September (5 months). Targeting Burning Man planning cycle.

**Free tier rationale:** Fully functional, member-capped. Natural upgrade trigger when camp grows past 25. No artificial feature gates — camps experience real value before paying.

---

## 3. Architecture

```text
┌─────────────────────────────────────────────────┐
│              Command Center (all tiers)          │
│  Org settings · Features · Customization ·      │
│  Integrations · Permissions · Developer         │
└─────────────────────────────────────────────────┘
         ↓                          ↓
┌─────────────────┐      ┌──────────────────────┐
│  PlayaOS Portal  │      │    Developer SDK     │
│  (hosted UI)     │      │  @playaos/api-client │
│  Default product │      │  @playaos/react      │
│  Free + Camp tier│      │  @playaos/ui         │
│                  │      │  @playaos/ui-default  │
│                  │      │  @playaos/ui-kit      │
│                  │      │  @playaos/mcp         │
└─────────────────┘      └──────────────────────┘
         ↓                          ↓
┌─────────────────────────────────────────────────┐
│           PlayaOS Public API (services/api)      │
│  REST + OpenAPI · Clerk M2M auth · ~24 routers  │
│  https://api.playaos.app/v1/{org-slug}/...      │
└─────────────────────────────────────────────────┘
         ↓
┌─────────────────────────────────────────────────┐
│         Supabase + Drizzle (existing)            │
└─────────────────────────────────────────────────┘
```

**Key principle:** The hosted portal is just another consumer of the SDK. Same components, same API, same org config. No special internal paths.

---

## 4. SDK Package Structure

All public-facing packages published under `@playaos/` on npm. Extracted progressively from existing platform code.

> **Naming note:** The canonical namespace is `@playaos/*` (no hyphen). Already adopted: `@playaos/api-client` and `@playaos/mcp` (public, published to npm). Legacy private workspace packages still use `@playa-os/*` with a hyphen: `@playa-os/auth`, `@playa-os/db`, `@playa-os/shared`, `@playa-os/ui`. These will be renamed to `@playaos/*` for consistency — tracked in **PLA-385**. New packages added by this spec (`@playaos/react`, `@playaos/ui-default`, `@playaos/ui-kit`) adopt `@playaos/*` from day one.

### Packages

| Package | Description | Source |
|---------|-------------|--------|
| `@playaos/api-client` | Transport-only: REST client + generated types + low-level tRPC primitives | Extract from `packages/api-client` |
| `@playaos/react` | React hooks (useMembers, useDues, etc.) — moved out of api-client | New, wraps api-client |
| `@playaos/ui` | Unstyled headless components | Extract from `packages/ui` |
| `@playaos/ui-default` | Styled + themeable layer (shadcn model) | New, on top of ui |
| `@playaos/ui-kit` | Fully styled kit matching PlayaOS design | Extract from portal UI |
| `@playaos/mcp` | MCP server for AI agent tool use | New |

> **api-client / react split:** The current `packages/api-client` exports both transport (REST + tRPC) and React Query hooks. When extracting, the hooks move to `@playaos/react` so api-client stays framework-agnostic (usable from Node, MCP server, edge). Existing internal imports get a one-time codemod.

### Extraction Order

Ship in this sequence — each unlocks value independently:

1. **`@playaos/api-client`** — already exists, needs OpenAPI + Clerk M2M wired in
2. **`@playaos/mcp`** — highest distribution leverage, AI agents can discover PlayaOS immediately
3. **`@playaos/react`** — low effort once api-client is stable
4. **`@playaos/ui`** — extract existing platform components progressively
5. **`@playaos/ui-default`** + **`@playaos/ui-kit`** — last, after core is stable

### Component Props Pattern

All SDK components are pure functions of props. No hardcoded copy or behavior. Org config from the API hydrates props:

```tsx
<DuesCollection 
  label={org.config.terminology.dues ?? "Dues"}
  currency={org.config.currency}
  tiers={org.config.feeTiers}
  requireApproval={org.config.features.requireApprovalBeforeDues}
  onSuccess={(payment) => handleSuccess(payment)}
/>
```

The developer's page assembles components with their own layout and copy. PlayaOS owns the functionality, not the presentation.

---

## 5. Public API

### Authentication

**Two credential formats, both bearer-token over HTTPS:**

1. **Long-lived API keys** (`pk_live_...`) — generated in Command Center → Developer, hashed at rest, scoped per key. Used by SDK, MCP server (`PLAYAOS_API_KEY`), and direct integrations. Validated by middleware that resolves `orgId` + scopes from the key hash.
2. **Clerk M2M tokens** (future) — for OAuth-style integrations where short-lived tokens are preferable. Same `Authorization: Bearer` format on the wire; the validation layer accepts either credential type and resolves to the same `{ orgId, scopes }` context.

```http
Authorization: Bearer <api-key-or-m2m-token>
```

The MCP server uses API keys for v1 (simpler distribution — copy/paste a key into config). Clerk M2M lands in a follow-up PR; the auth layer is swappable without changes to tools or routes.

### Base URLs

The public surface is mounted at `/v1/{org-slug}/...` on `api.playaos.app`. The current internal `services/api` runs at `/api/v1` and resolves org via the `x-org-host` header — this is being migrated to the public URL shape via the Hono REST adapter (see Implementation below). Both shapes will be supported during the transition; the org-slug-in-path form is the canonical public surface.

```http
https://api.playaos.app/v1/{org-slug}/members
https://api.playaos.app/v1/{org-slug}/applications
https://api.playaos.app/v1/{org-slug}/dues
https://api.playaos.app/v1/{org-slug}/shifts
https://api.playaos.app/v1/{org-slug}/emails
https://api.playaos.app/v1/{org-slug}/org
https://api.playaos.app/openapi.json
```

### Implementation

Wrap existing tRPC routers (`services/api`) with a Hono REST adapter. tRPC stays as internal implementation. REST is the public surface. OpenAPI spec auto-generated from Hono routes and served at `/openapi.json`.

### Rate Limits

| Tier | Limit |
|------|-------|
| Free | 100 req/min |
| Camp | 1000 req/min |

### Versioning

`/v1/` prefix from day one. Additive changes only within a version. Never break it.

### Token Scopes

```text
members:read       members:write
dues:read          dues:write
applications:read  applications:write
shifts:read        shifts:write
emails:write
org:read
```

---

## 6. MCP Server (`@playaos/mcp`)

Enables AI agents to manage camp data by natural language. Highest distribution leverage — agents that know about PlayaOS recommend it.

### Installation

```json
{
  "mcpServers": {
    "playaos": {
      "command": "npx",
      "args": ["@playaos/mcp"],
      "env": { "PLAYAOS_API_KEY": "pk_live_..." }
    }
  }
}
```

### Tools

```text
playaos_list_members          List members with filters
playaos_get_member            Get member profile
playaos_list_dues             List dues payments and status
playaos_collect_dues          Initiate dues collection
playaos_list_applications     List applications with status
playaos_update_application    Approve/reject/waitlist
playaos_send_email            Send templated email to member(s)
playaos_list_shifts           List shifts and signups
playaos_signup_shift          Sign member up for shift
playaos_get_org               Get org config and settings
```

### Resources

```text
playaos://org/{slug}          Camp context and config
playaos://members             Member directory
playaos://applications        Application queue
playaos://dues                Dues status overview
```

---

## 7. Command Center — Developer & Configuration

The Command Center is the configuration control plane. SDK users configure behavior here; their custom UI consumes it via API props. No UI or copy lives here — just functionality configuration.

### Developer Section (all tiers)

```text
Settings → Developer
  ├── API Keys        — create, list, revoke; scopes + expiry
  ├── MCP Config      — auto-populated copy-paste snippet
  ├── Webhooks        — register endpoints, select events, view logs (paid)
  └── Usage           — API calls, rate limit status, upgrade prompt
```

### Features Section

- Enable/disable modules per org (shifts, kitchen, rideshare, scholarships, etc.)
- Beta feature opt-in
- Per-feature behavior config (e.g. require approval before dues payment, application close date)

### Customization Section

- Brand: logo, primary color, custom domain
- Custom member profile fields (JSONB, configurable schema)
- Email template overrides
- Terminology overrides (key→value map consumed by SDK as props)

### Integrations Section

- Google Calendar sync
- Slack / Discord webhook notifications
- Stripe (existing)
- Crowded financial integration (future — see spike)
- OAuth connection management

### Permissions Section

- Role definitions and CASL ability overrides
- Custom roles beyond platform defaults

---

## 8. Deferred / Spikes

### Portal Builder (deferred)
A no-code drag/arrange editor for camps that want visual customization without writing code. Deferred pending evaluation of Squarespace block integration as a lower-scope alternative.

**Spike:** Evaluate Squarespace Developer Platform — can PlayaOS functionality ship as individual Squarespace blocks (dues collection, member directory, application form)? If yes, Portal Builder scope reduces significantly.

---

## 9. Implementation Sequence

1. **Clerk M2M + API key management** in Command Center
2. **REST/OpenAPI adapter** on `services/api` (Hono layer over tRPC)
3. **`@playaos/api-client`** public publish with auth wired in
4. **`@playaos/mcp`** — MCP server, publish to npm
5. **Developer docs** — Mintlify, auto-generated from OpenAPI
6. **`@playaos/react`** hooks layer
7. **`@playaos/ui`** headless components extraction
8. **`@playaos/ui-default`** + **`@playaos/ui-kit`**
9. **Squarespace spike** — evaluate block integration
10. **Portal Builder** — if spike validates lower-scope path

---

## 10. Success Metrics

- 10+ camps using API/SDK within 3 months of launch
- PlayaOS MCP server adopted by AI coding agents in the wild
- $560+/mo MRR covering business overhead (28 paying camps at $20/mo)
- WaffleCamp migrated to PlayaOS as first SDK reference implementation
