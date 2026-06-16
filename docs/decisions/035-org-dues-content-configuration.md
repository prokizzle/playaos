# 035 — Per-org dues page content configuration

**Status:** Accepted
**Date:** 2026-06-16

## Context

The member "Pay Camp Dues" page hardcoded the original camp's perks ("What Your Dues Cover" — a fixed list of labels and icons including a waffle emoji, with meal/no-meal branching gated on an env feature flag) and derived its financial-assistance contact email from site-wide env (`CONTACT_EMAIL` / `BUDGET_EMAIL`). None of this can vary per org in a multi-tenant deployment: every camp on the platform would show BRC's perks and BRC's contact email.

## Decision

Two per-org content surfaces, stored differently because they are differently shaped:

1. **Perks list** — store the configurable "What Your Dues Cover" list in the existing `org_content` key/value table under key `dues_perks` (jsonb `valueRich` = `{label, icon}[]`, where `icon` is drawn from a curated closed Lucide set). Admin-edited in the portal; rendered on the pay-dues page. No new table.
2. **Financial-assistance email** — add a nullable `organizations.contact_email text` column for the per-org assistance email, edited in the Platform General settings and read by the portal pay-dues page. A real column (not `org_content`) because it is a structured per-org identity/contact field that belongs alongside the existing `organizations` branding columns (`logoUrl`, `heroUrl`, `tagline`, `description`).

## Consequences

- Per-org content with no redeploy.
- `org_content` finally has a consumer — it was previously unused plumbing.
- Perks read via `getOrgContent` is `unstable_cache`-wrapped (60s revalidate), so admin edits show after up to 60s. Acceptable for low-frequency settings content.
- The curated icon set is closed: statically imported (bundle-tree-shakeable) and validated by a Zod enum at save time.
- Env `CONTACT_EMAIL` / `BUDGET_EMAIL` no longer feed the pay-dues assistance blurb.
- The migration is additive and nullable (no backfill, no constraint); it auto-applies on merge.

## Alternatives Considered

### Alternative 1: Perks in `organizations.settings` jsonb or a dedicated `dues_perks` table
- **Why not:** `org_content` already exists for exactly this key/value, per-org, admin-editable content. A new column or table is redundant plumbing.

### Alternative 2: Contact email in `org_content` too
- **Why not:** It is a structured identity field, not freeform content — it belongs as a column with the other `organizations` branding columns, where it is queried alongside org identity on every page render.

### Alternative 3: Free-text emoji / icon field for perks
- **Why not:** A curated closed set keeps the icon bundle tree-shakeable and the validation closed (Zod enum), rather than shipping the entire Lucide set and accepting arbitrary input.
