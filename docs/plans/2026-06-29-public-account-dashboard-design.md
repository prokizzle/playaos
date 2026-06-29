# Public Account Dashboard — Design

**Date:** 2026-06-29
**Status:** Design — brainstormed + validated, ready for Linear breakdown
**Parent:** [Public Gift Layer & Marketplace Consolidation](https://linear.app/feelingmindful/project/public-gift-layer-and-marketplace-consolidation-59e9825c031e) — new milestone **M6**
**Builds on:** `docs/plans/2026-06-25-public-gift-layer-design.md` (M0 `global_accounts`, M1 packing endpoint, M4 marketplace — all shipped)

---

## Goal

A single, **post-agnostic logged-in destination** at **`playaos.app/dashboard`** — the canonical place every authenticated user lands after login, regardless of role. It ties the public gift-layer tools together (marketplace, packing, developer keys, account) and is the home a public (non-camp) account actually has — which today does not exist (public logins land on `/camps`, which renders a camp chooser with no camps to pick; camp admins land on the platform console).

It also fixes the **login-redirect bug**: after logging in from the marketing site you currently land on `app.playaos.app` (platform), a console most users can't use.

---

## Settled decisions (from brainstorm, 2026-06-29)

| # | Decision | Resolution |
|---|----------|-----------|
| 1 | Audience | **Universal home** — every login lands on `/dashboard`; role-aware extras (camps, platform), not role-gated |
| 2 | Camp data | **Not on the dashboard** — camp/admin data stays in `apps/portal` + `apps/platform`. Dashboard only **lists** the camps you belong to (open each portal in a new tab) + a **Create-a-camp** CTA → `app.playaos.app/orgs/new` (funnel step) |
| 3 | URL | **`/dashboard`** (decided via `/reasoning`: agnostic, conventional, no apex/`/`-home ambiguity, no `app.` subdomain confusion, no trademark like "Basecamp", no route collision) |
| 4 | Keys | **Personal token** (`pk_user_*`) — authenticates the public API + MCP **as the account** (create listing, save packing, vote, read "my" data). New per-account token auth layer |
| 5 | Packing model | **One personal item list**, status-as-view checklist; **containers** broader than bins (HDX totes, suitcases, boxes, bags — anything playa-bound); quantities; categorized via tags. Crowdsourced catalog with Product Hunt-style voting |

---

## Architecture

- **Surface:** a new authed route group on the root app for `dashboard/*` (group name finalized at implementation, consistent with the existing `src/app/(app)` / `src/app/(marketing)` convention — e.g. `(dashboard)`) — guarded by the shared `.playaos.app` Supabase session. Root app stays a thin host; feature logic lives in packages (`packages/public-account`, `packages/public-packing`), mirroring the `apps/portal` + `packages/portal-*` split per the gift-layer design.
- **Identity:** `global_accounts` (M0). New **`requirePublicAccount()`** (`packages/public-account`) resolves the row from the Supabase session — parallel to portal `requireOrgContext()`; never needs an org.
- **Auth routing:** today `resolveDirectLoginDestination` → platform / camp / `/camps`. New: **all neutral logins resolve to `playaos.app/dashboard`**. Requires `apps/auth` to support returning to the marketing **apex** (it currently only allows `app.{BASE_DOMAIN}` paths). Camp `/c/{slug}` exchange flow (members logging in at a camp subdomain) is unchanged.
- **RLS:** all personal tables scoped by `supabase_user_id` via `current_supabase_user_id()` (same pattern as the marketplace, keyed on the account, not an org).

### Personal API/MCP tokens (`pk_user_*`)

- New table `public_api_keys`: hashed token, `supabase_user_id`, label, scopes, last-used, revoked-at.
- New Bearer path in `services/api`: `Authorization: Bearer pk_user_*` → resolves the `global_account`, so public write endpoints + `/api/mcp` can act as the user. Distinct from org `pk_live_*` keys.
- Web dashboard writes use the Supabase session cookie; agents use `pk_user_*`. Both resolve to the same `global_account` (a listing posted via CLI shows in "My listings" on web).

---

## Dashboard information architecture

Authed shell at `/dashboard`; areas:

- **Home** — greeting; role-aware cards: **Your camps** (member profiles → open `{slug}.playaos.app` in a new tab), **Platform console** (admins → `app.playaos.app`), **Create a camp** (→ `app.playaos.app/orgs/new`). Snapshot: active listings count, packing progress %.
- **Marketplace** — My listings (owner-scoped over M4 data) + replies received; link into public `/marketplace`.
- **Packing** — crowdsourced catalog (vote) + personal packing / shopping checklist / container organizer.
- **Developer** — personal `pk_user_*` keys (create/revoke/copy) + MCP/CLI connection snippet (personal-scoped mirror of the org `developer/setup` page).
- **Account & settings** — name, email (from `auth.users`), notification prefs, theme/font, sign out, delete account.

---

## Packing data model

- **`packing_catalog_items`** (crowdsourced): `name`, `category`, `tags[]`, optional `description` + `default_qty`/`unit`, `vote_score` (denormalized). Submitting is account-gated; spam via `flags` (marketplace pattern).
- **`packing_catalog_votes`**: `(catalog_item_id, supabase_user_id)` unique, `value` ±1 (changeable, not stackable). Score = upvotes − downvotes; catalog sorts by score, filter by category/tag. Account required to vote.
- **`personal_items`** (RLS by user): `name` (+ optional `catalog_item_id` adopted from), `category`, `tags[]`, `qty`/`unit`, `status` (`need` | `have`), `container_id` (nullable FK), `notes`. Adopting a catalog item copies name/category/default-qty at `status='need'`.
- **`containers`** (RLS by user): `name`, `type` (`hdx_tote` | `suitcase` | `box` | `bag` | `other`), optional `size`, `notes`.

**Three views over one item list:** Packing (all, grouped by category) · Shopping (`status='need'`, checklist — checking flips `need → have`) · Organizer (group by `container_id`; assigning a have-item to a container = **"bringing"**; an unassigned bucket holds have-items not yet packed).

Lifecycle: catalog → adopt (`need`) → buy/check (`have`) → assign to container (bringing). Quantities throughout.

---

## Phasing → M6 slices (each its own PR)

1. **Dashboard shell + `requirePublicAccount()`** — `packages/public-account`, `/dashboard` route group, role-aware Home (camps list → new tab, Platform link for admins, Create-a-camp → platform).
2. **Auth routing → dashboard** — `apps/auth` neutral login resolves to `playaos.app/dashboard` (apex-return support); camp exchange unchanged. **Fixes the platform-redirect bug.**
3. **Account & settings** — name, email, notification prefs, theme/font, sign out, delete account.
4. **Marketplace area** — My listings (owner-scoped queries over M4 data) + replies received.
5. **Developer area** — `public_api_keys` + `pk_user_*` Bearer auth in `services/api` + keys UI + MCP/CLI snippet.
6. **Packing: catalog + voting** — `packing_catalog_items` + `packing_catalog_votes`; browse/vote UI; account-gated submit + flags.
7. **Packing: personal organizer** — `personal_items` + `containers`; packing / shopping-checklist / organizer views; adopt-from-catalog.
8. **Personal tools in MCP + toolkit** — wire `pk_user_*` into the public MCP + `playa-os-ai-toolkit` (create listing / save packing / vote as the user).

Slices 1–2 deliver the working home + fix the bug; 3–8 layer features. Each ships independently.

---

## Risks / ADR candidates

- **`pk_user_*` personal-token auth** — new auth posture (per-account Bearer for the public API + MCP). ADR-worthy.
- **Auth-app apex return** — `apps/auth` change to land on `playaos.app` (not just `app.`); touches the neutral redirect + loop-breaker. Verify no redirect loops.
- **Crowdsourced packing** — public-writable catalog → moderation burden (flags + a basic queue); guard vote/submit behind an account.
- **Universal-home routing** — changing `resolveDirectLoginDestination` affects every login; keep camp `/c/{slug}` exchange untouched and test platform/camp/public paths.
- New schema (catalog/votes/personal_items/containers/public_api_keys + RLS) — schema-shape ADR per project convention.
