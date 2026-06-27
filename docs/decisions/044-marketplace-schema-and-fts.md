# 044. Marketplace schema + full-text search

**Status:** Accepted

**Date:** 2026-06-27

## Context

M4 of the public gift layer ports the camp-list classifieds marketplace into PlayaOS (Supabase + Drizzle + Supabase Auth + Supabase Storage). It needs four tables — `listings`, `listing_images`, `listing_flags` (moderation), `listing_replies` (contact events) — plus full-text search over listing title + body, anonymous public browse, and owner-scoped posting.

Two findings shaped the decision:

1. **Reconcile:** the marketplace tables appear in a stale drizzle baseline (`packages/db/src/schema/0000_*.sql`) but are **not** in the live Supabase database (verified: only `communities` exists) and not in `supabase/migrations/`. So they are built fresh, not reconciled. The baseline gives the intended column shapes (categories, flag reasons, image position 1–6).

2. **FTS in Drizzle:** a generated `tsvector` column was thought to be Drizzle-incompatible. parallel-cli research found Drizzle's official "Full-text search with Generated Columns" guide (2025-02-02) — it *is* supported via a `customType` + `.generatedAlwaysAs(sql\`…\`)` + a GIN index, queried with raw SQL `@@`.

## Decision

1. **Native Postgres `tsvector` generated column** for search, not `pg_trgm`. `listings.search_vector` is `GENERATED ALWAYS AS (setweight(to_tsvector('english', title),'A') || setweight(to_tsvector('english', body),'B')) STORED` with a GIN index. Drizzle models it via `tsvector` (`schema/tsvector.ts`, a `customType` mirroring `citext`) + `.generatedAlwaysAs()`. Queries use `websearch_to_tsquery` + `ts_rank`, contained in a query helper (next slice). Rationale: real FTS (stemming + relevance ranking + user-friendly query syntax) beats `pg_trgm` substring `ilike` for a marketplace search box, and it's the documented Drizzle pattern.

2. **Owner = `public.global_accounts`** (the gift-layer identity, 1:1 with `auth.users`). `listings.user_id`, `listing_flags.user_id`, `listing_replies.from_user_id` all FK → `global_accounts(id) ON DELETE CASCADE`. Since `global_accounts.id = auth.users.id = current_supabase_user_id()`, RLS predicates compare directly.

3. **RLS — privacy is the only paywall (gift layer):**
   - `listings`: **anyone** (anon + authenticated) reads `status = 'active'`; the owner inserts/updates/deletes their own rows (`user_id = current_supabase_user_id()`).
   - `listing_images`: publicly readable when the parent listing is active; the listing owner manages them.
   - `listing_flags`: a user files + reads their own flags; the moderation queue reads via the privileged RLS-bypassing client (ADR-013).
   - `listing_replies`: the sender reads their own; the listing owner reads replies to their listing.

4. **Build fresh** — new `supabase/migrations/*_marketplace_listings_schema.sql` + Drizzle defs in `schema.ts`; ignore the stale `0000` baseline.

## Consequences

- **+** Quality search (stemming, ranking) with zero extra extensions; `pgroonga` not needed.
- **+** Anonymous browse with no account; posting requires a signed-in global account — matches the gift-layer funnel.
- **−** `@@`/`ts_rank` queries are raw SQL (Drizzle has no typed FTS builder) — confined to one query helper.
- **−** Per-row RLS subqueries on `listing_images`/`listing_replies` (EXISTS against `listings`) add minor query cost; acceptable at marketplace scale.
- The stored generated `tsvector` adds a little write cost + storage per listing — negligible vs. search quality.
- Moderation (acting on flags) and the account-gated POST flow are later M4 slices; this slice is schema only.
