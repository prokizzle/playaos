# Public Gift Layer + Marketplace Consolidation — Design

**Date:** 2026-06-25
**Status:** Design — brainstormed, ready for Linear project breakdown
**Linear:** [Public Gift Layer & Marketplace Consolidation](https://linear.app/feelingmindful/project/public-gift-layer-and-marketplace-consolidation-59e9825c031e) — PLA-841..PLA-877, 6 milestones (a project, not an epic — projects replace epics)
**Repos in scope:** `playa-os` (primary), `playa-os-ai-toolkit` (sibling), `camp-list` (to decommission)

---

## Goal

Open a set of PlayaOS / camp-list features to the **general public** (non-camp-members) for **free**, across three channels — **web UI, an MCP server, and AI-platform skills (ChatGPT app, OpenClaw, Hermes, Claude)** — as a *gifting / decommodification* play that raises brand awareness and feeds a **soft** acquisition funnel into the paid camp portal.

Not an aggressive funnel. No dark patterns. The gift is genuine; the funnel is "camp admins discover the platform by using the free tools, then upgrade for private/camp-scoped features."

### Success signals (in priority order)

1. **Reach / gift:** anonymous usage across web + MCP + AI platforms (MAU, MCP/skill installs, tool calls).
2. **Brand:** PlayaOS as the canonical Burning Man data source in the AI commons.
3. **Funnel (soft):** public accounts created → camps claimed/created → paid upgrades.

---

## Settled decisions (from brainstorm)

| # | Decision | Resolution |
|---|----------|-----------|
| 1 | Objective | All three (reach, brand, funnel); **gifting-first**, soft funnel |
| 2 | Camp-list | **Consolidate** into platform (code port — camp-list has **no users**) |
| 3 | Funnel hinge | Pull private/camp-scoped spaces out of camp-list → make them a **paid PlayaOS portal feature** |
| 4 | Free/paid line | **Privacy is the only paywall** — browse + post public listings free; every camp gets a free public directory page; paid unlock = private members-only camp-scoped marketplace + the rest of the portal |
| 5 | Identity | **Progressive: anonymous → public account → camp admin** |
| 6 | Surface | Public app lives at the **root app (`playaos.app`)**; feature logic extracted into **packages** (mirrors `apps/portal` + `packages/portal-*`) |
| 7 | AI platforms | **REST-API-first**, with MCP + the SKILL.md toolkit as two thin fan-out layers; each platform is a thin connector |

---

## Architecture

One backend, two fan-out layers, three identity tiers.

```
                         ┌──────────────────────────────────────────────┐
                         │  PUBLIC DATA / SERVICES LAYER  (packages/*)    │
                         │  events · art · packing · camp directory ·     │
                         │  public marketplace listings · moderation      │
                         └───────────────┬──────────────────────────────┘
                                         │ (anonymous reads + account writes)
        ┌────────────────────────────────┼────────────────────────────────┐
        │                                 │                                 │
  ┌─────▼──────┐                  ┌───────▼────────┐                ┌───────▼─────────┐
  │ Public web │                  │ Public REST    │                │ (same REST)     │
  │ playaos.app│                  │ /api/public/*  │                │                 │
  │ (root app) │                  │ + /api/mcp     │                │                 │
  └────────────┘                  └───────┬────────┘                └───────┬─────────┘
                                          │                                 │
                                   ┌──────▼───────┐                 ┌───────▼────────────┐
                                   │ Public MCP   │                 │ playaos-ai-toolkit │
                                   │ (anon, SSE/  │                 │ CLI + public       │
                                   │  HTTP)       │                 │ SKILL.md           │
                                   └──────┬───────┘                 └───────┬────────────┘
                                          │                                 │
                                 ChatGPT app · Claude              OpenClaw · Hermes · Claude Code
                                 (MCP-native clients)              (SKILL.md agent harnesses)
```

### Identity tiers

- **Anonymous (gift):** browse everything; consumed by web, MCP, and AI platforms. No credentials — anonymity *is* the gift to the AI commons.
- **Public account:** a Supabase Auth user with **no org** — a new concept (`global_accounts`). Posts listings, saves packing progress, favorites camps. **This is the captured lead.**
- **Camp admin:** a public account that creates/claims an org → existing org-creation flow + Free/Camp/Network tiers. **This is the conversion.**

### Two fan-out layers (both already exist, both currently private-only)

1. **MCP** — `packages/mcp` (hosted via `services/api`). For MCP-native clients: **ChatGPT Apps SDK, Claude connectors**, any MCP client.
2. **SKILL.md toolkit** — `playa-os-ai-toolkit` (`playaos` CLI + canonical `SKILL.md`, with `export-openclaw.ts` / `export-hermes.ts` + `install/*.sh`). For SKILL.md agent harnesses: **OpenClaw** (ClawHub), **Hermes** (Nous Research), Claude Code.

Both wrap the **same REST API** (`api.playaos.app/api/v1`, soon `/api/public/*`). Per-platform marginal cost is tiny — packaging, not new backend.

---

## Component-by-component (grounded)

### 1. Public web app — `playaos.app` (root `src/`)

- Root app already serves public marketing routes (`src/app/(marketing)/*`) + `(public)` group; it's the brand surface with the block-canvas. Evolve it from brochure → public product.
- New public route group + feature packages: `packages/public-marketplace`, `packages/public-directory`, `packages/public-playa` (events/art), `packages/public-packing`, `packages/public-account` (or fold account into `portal-auth`). Root app stays a thin host.
- `apps/platform` stays the admin console (`app.playaos.app`); `apps/portal` stays the camp portal (`{slug}.playaos.app`). Clean auth separation — the public app never mixes with the all-auth console.

### 2. Public REST API — `services/api`

- Borrow the **route-mounting mechanics** of `/api/embed/v1/*` (plain Hono routes mounted after global middleware, outside `withApiKey()`) — but **not** its auth posture. The embed surface isn't truly zero-auth: several routes still gate on `camp_key` (query), `X-Camp-Key` (header), or Bearer tokens (admin routes). The public gift surface is **genuinely anonymous** (no API key, no camp key), so it must lean on **IP-based rate limiting** + strict scoping to **non-sensitive public data only** — never reuse embed's camp-key trust model here.
- New `/api/public/*`: `playa/events`, `playa/art`, `packing-list`, `directory`, `marketplace/listings` (+ search), `marketplace/listings` POST (account-gated).
- **Add IP-based rate limiting** for the public surface — `withApiKey()`'s `rateLimitByPlan()` only covers `/api/v1`.
- `bodyLimit` is global 256KB; fine for reads, fine for listing posts (images go to Storage via presigned URLs).

### 3. Public MCP — `packages/mcp` + `/api/mcp`

- Today: **STDIO-only, single-tenant** (one org per `PLAYAOS_API_KEY`), private tools only.
- Add a **separate public server/mode** (no API key) — do **not** mix anonymous tools into the per-org private server (isolation). New `auth-public.ts` (`withPublicScope`), `tools/public.ts`: `playaos_list_events`, `playaos_list_art`, `playaos_get_packing_template`, `playaos_list_camp_directory`, `playaos_search_listings`.
- Hosting: add `createHttpHandler()` to `packages/mcp`; mount public `/api/mcp` in `services/api` (Streamable-HTTP transport; verify SDK transport supports streaming).
- ChatGPT app = an Apps-SDK manifest over this MCP. Claude connector = ~free.

### 4. AI toolkit — `playa-os-ai-toolkit` (sibling repo)

- Today: `playaos` CLI wraps the **private** REST API (Bearer `pk_live_*`); read commands members/dues/applications/shifts/org; exports one `SKILL.md` to OpenClaw + Hermes.
- Add **public commands** (events, art, packing, directory, marketplace search) that hit `/api/public/*` with **no API key**, and a **public `SKILL.md` variant** (`requires_env: []`). The existing `export-openclaw.ts` / `export-hermes.ts` + `install/*.sh` ship them to OpenClaw + Hermes automatically.

### 5. Identity — `global_accounts`

- New `public.global_accounts` (1:1 `auth.users`, **no org_id**): `supabase_user_id` (unique, FK→auth.users, onDelete cascade), `email` (citext), name fields, status, timestamps.
- Provision on sign-up / first sign-in in `apps/auth` (no Supabase Auth webhook exists today → app-layer upsert).
- Org creation: ensure `global_accounts` exists → insert per-org `profiles` row for the same `supabaseUserId` (existing flow). Profiles unchanged.
- Gotchas: `profiles.org_id` is `notNull` + no-cascade FK; profiles unique index is conditional on `supabase_user_id IS NOT NULL`; email must be synced from `auth.users`.

### 6. Marketplace data model (port from camp-list)

- New Drizzle tables (Supabase): `listings`, `listing_images`, `listing_flags` (moderation), `listing_replies`, `communities` (directory browse axis above orgs).
- **Scope column** on listings: `public` (orgId null / scope='public') vs `camp` (orgId set, scope='camp', members-only). Same table, RLS-separated.
- 11 categories + subcategories (port `lib/categories`). Price in **cents**. Images → **Supabase Storage** (`storage_path`, not Vercel Blob public URLs).
- Search: **pgroonga** (available on the Supabase project, not yet enabled) for full-text + **pg_trgm** (already installed) for fuzzy/typo-tolerant name match. **No tsvector** (the custom column type broke Drizzle in migration 012) and **no Algolia** (cost-conscious, gifting). `unaccent`/`fuzzystrmatch` for normalization. Query via Drizzle raw `sql` operators. ADR-worthy.
- Strip Clerk; use Supabase JWT claims + `global_accounts`.
- Note: a playa-os migration may already pre-create some marketplace schema — reconcile before adding.

### 7. Camps & directory

- Camp-list `camps` → platform `organizations`. A camp-list-only camp → **unclaimed / Free** org; **claiming** = funnel step.
- Public camp directory = orgs that opted into a public profile (new `publicProfileEnabled` + public fields on `organizations`), browsable by `community`.
- Distinct from the existing member "directory" (private dues-gated roster) — that stays portal-only.

### 8. Funnel + billing

- **Camp-scoped marketplace** = the relocated "private camp space," living at the camp's existing portal subdomain `{slug}.playaos.app`, members-only.
- Gate it via a **PLAN boolean** in `packages/db/src/plans.ts` (e.g. `campScopedMarketplace`: false/ true/ true for free/camp/network), enforced through `checkPlanLimit` like `customDomain`/`memberPortal`. (Not the OrgFeature JSONB — that's default-allow, wrong for a paid gate.)
- **⚠️ Stripe checkout is 0% wired** (client instantiated, never called; schema + FDW exist). The funnel's *paid* step requires building: checkout-session endpoint, Stripe webhook (`checkout.session.completed`, `customer.subscription.*`), billing UI. Ties to the existing "Tier eligibility + add-ons + commitments engine" Linear project — decide whether checkout is in-scope here or consumed from there.

---

## Phasing → Linear milestones

Sequenced by complexity/time-to-value (no migration risk — camp-list is unused).

- **M0 — Foundations:** `global_accounts` + anonymous public access plumbing in `services/api` (zero-auth route group, IP rate limit), public-app shell + first feature package scaffold.
- **M1 — Gift utilities (web):** public events/art (platform-global BM key + consolidated cache), canonical public packing list (static seed), public camp directory (org public profiles + claim flow + communities). All platform-only, zero camp-list dependency.
- **M2 — MCP + ChatGPT:** public MCP server/mode + `/api/mcp` host; public tools for M1 data; ChatGPT Apps manifest; Claude connector (free).
- **M3 — Toolkit (OpenClaw / Hermes):** public commands + public `SKILL.md` in `playa-os-ai-toolkit`; ship via existing exporters/installers.
- **M4 — Public marketplace:** port listings/communities/flags/replies to Supabase + Drizzle + Supabase Auth + Supabase Storage; Postgres FTS; public browse/post UI; moderation; add `search_listings`/`create_listing` to public MCP + toolkit; decommission `camp-list`, redirect `camp-list.example.com` → playaos.
- **M5 — Camp-scoped marketplace + paid funnel:** camp-scoped (members-only) marketplace as a portal feature behind the PLAN gate; **Stripe checkout (in scope)** — checkout-session endpoint + webhook + billing UI — to convert claims → paid.

---

## Resolved scope decisions

1. **Stripe checkout** — ✅ **in scope** (M5). The project delivers paid conversion end-to-end, not just lead capture. Shares wiring intent with the "Tier eligibility + add-ons" project — coordinate, don't duplicate.
2. **Search** — ✅ **pgroonga + pg_trgm** (see component 6). No tsvector, no Algolia.
3. **Public MCP isolation** — ✅ separate public server/mode (no API key), not mixed into the per-org private server.
4. **`communities`** — ✅ keep as a directory browse axis above orgs.

## Risks / notes

- Public marketplace introduces a **moderation** operating burden (spam/abuse) — `listing_flags` + a basic admin queue; flag silent-truncation in moderation thresholds.
- Three redundant BM-API caches today — consolidate to one shared module to avoid cross-instance staleness.
- Adjacent products in the BM space (`burnedin` — "LinkedIn for burners") — out of scope, noted for overlap.
- ADR candidates: `global_accounts` identity model; public/anonymous MCP transport + auth posture; marketplace schema (jsonb/array/scope column + RLS); **enabling pgroonga + the search-extension choice**.
