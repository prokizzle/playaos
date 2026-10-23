# Storyblok → Sanity CMS Migration

**Date:** 2026-03-05
**Status:** Approved

## Goal

Replace Storyblok with Sanity as the CMS, gaining Content Link support for the Vercel toolbar (click-to-edit overlays on deployed previews) and Portable Text for richer content modeling.

## Current State

The Storyblok integration spans 5 content domains with 11+ content types across ~15 stories:

| Domain | Stories | Files | Complexity |
|--------|---------|-------|-----------|
| Landing page | 1 | `landing.ts` | Low |
| Auth (login + verify) | 2 | `login.ts`, `verify.ts` | Low |
| Email templates | ~10+ | `email-content.ts` | Medium |
| Apply wizard | 8 | `apply-step0.ts` – `apply-step5.ts`, `apply-signup.ts`, `apply-status.ts` | High |
| Pay Dues | 3-4 | `pay-dues.ts` | High |

Supporting infrastructure:
- `src/lib/storyblok.ts` — API singleton
- `src/components/StoryblokProvider.tsx` — root provider
- `src/lib/supabase/middleware.ts` — preview token validation (SHA-1)
- `src/app/api/webhooks/storyblok/route.ts` — ISR webhook
- `src/lib/storyblok/richtext.ts` — richtext → HTML renderer
- `src/lib/email/render-cms-body.tsx` — HTML sanitizer + `{{var}}` interpolation
- `scripts/seed-email-stories.ts` — Management API seeder
- Per-page `StoryblokBridge` components for live reload

## Approach: Incremental Domain-by-Domain

Migrate one content domain at a time. Storyblok and Sanity coexist during the migration period. Each domain is a self-contained PR.

### Why Not Big Bang

The integration surface is too large for a single PR. Incremental migration reduces risk, keeps PRs reviewable, and lets us ship value sooner.

## Content Link + Vercel Toolbar

Sanity's Content Link replaces Storyblok's Visual Editor:

- `next-sanity` with `stega: { enabled: true }` in draft mode encodes edit paths into content
- `<VisualEditing />` component in layout activates overlays
- Vercel Toolbar auto-detects stega and shows edit buttons
- Draft mode toggled via `/api/draft` route
- Removes need for: StoryblokProvider, StoryblokBridge, middleware preview token validation, `_storyblok` query param flow

## Schema Strategy

- Flatten block-based structure where it adds no value (e.g., login page has one block type → top-level fields)
- Keep arrays of objects for genuinely repeated content (requirements, perks, tiers)
- Portable Text for page richtext; raw HTML string for email bodies (emails need HTML for React Email rendering)
- Deterministic document IDs for lookups (e.g., `emailTemplate-application-status`)

## Data Migration

Migration script (`scripts/migrate-storyblok-to-sanity.ts`):
1. Fetch all stories from Storyblok Management API
2. Transform content to Sanity document format
3. Convert richtext (Storyblok JSON → Portable Text) for page content
4. Upload assets (images) to Sanity CDN
5. Create documents via `createOrReplace()` (idempotent)
6. Support `--dry-run` mode

## Phases

### Phase 0 — Foundation
1. Set up Sanity project, `next-sanity` client, VisualEditing, draft mode, Content Link
2. Set up Sanity webhook for ISR revalidation
3. Build migration script framework

### Phase 1-5 — Content Domains (ordered by complexity)
4. Landing page (proof of concept)
5. Auth pages (login + verify)
6. Email templates (preserve `{{var}}` interpolation)
7. Apply wizard (8 content types, many nested objects)
8. Pay Dues page (nested tiers, items, steps)

### Phase 6 — Cleanup
9. Remove Storyblok SDK, provider, middleware, env vars, `src/lib/storyblok/`
10. Update CLAUDE.md, `.env.example`, documentation

### Dependencies
- Issue 1 blocks all others
- Issues 2 + 3 block issues 4-8
- Issues 4-8 block issue 9
- Issue 9 blocks issue 10

## Environment Variables

**New (Sanity):**
```
NEXT_PUBLIC_SANITY_PROJECT_ID
NEXT_PUBLIC_SANITY_DATASET=production
SANITY_API_READ_TOKEN
SANITY_API_WRITE_TOKEN          # migration script only
SANITY_STUDIO_URL
SANITY_REVALIDATION_SECRET
```

**Removed (Storyblok) — after cleanup:**
```
NEXT_PUBLIC_STORYBLOK_CONTENT_API_ACCESS_TOKEN
STORYBLOK_PREVIEW_TOKEN
STORYBLOK_WEBHOOK_SECRET
NEXT_PUBLIC_STORYBLOK_SPACE_ID
NEXT_PUBLIC_STORYBLOK_REGION
STORYBLOK_MANAGEMENT_TOKEN
```
