# Storyblok Removal — Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove Storyblok dependency by baking published content into code defaults, then stripping the SDK/infrastructure.

**Architecture:** Three phases as separate PRs: (1) Bake Pay Dues customized content into code defaults, (2) Remove Storyblok fetch layer from all pages, (3) Remove Storyblok infrastructure. Each phase produces a working app.

**Tech Stack:** Next.js, React, Storyblok Content API (read-only, for audit)

**Reference:** `docs/plans/storyblok-vs-defaults-comparison.md` — full field-by-field comparison

---

## Context

The Storyblok content audit revealed:
- **8 pages** have empty Storyblok content (code defaults always used)
- **2 pages** have Storyblok content that exactly matches code defaults (redundant)
- **1 page** (Pay Dues) has ~20+ customized fields that differ from code defaults
- **1 field** (email base logo_image) adds a logo URL not in code defaults
- **1 field** (apply step 0 dues.body) has a terse placeholder overriding a better default

## Phase 1: Bake Pay Dues Content (PR 1)

The Pay Dues page is the only page with significant Storyblok customization. The admin has edited tier names, descriptions, section titles, item lists, and checkout help. These Storyblok values must be baked into code defaults before removing the fetch layer.

### Task 1: Extract Pay Dues Storyblok content as structured constants

**Files:**
- Read: `docs/plans/storyblok-content-dump.json` (source of truth for Storyblok content)
- Modify: `src/app/(portal)/member/pay-dues/blocks/pay-dues-hero.tsx`
- Modify: `src/app/(portal)/member/pay-dues/blocks/pay-dues-dues-cover.tsx`
- Modify: `src/app/(portal)/member/pay-dues/blocks/dues-cover-icons.tsx`
- Modify: `src/app/(portal)/member/pay-dues/blocks/pay-dues-choose-tier.tsx`
- Modify: `src/app/(portal)/member/pay-dues/blocks/pay-dues-financial-assistance.tsx`
- Modify: `src/app/(portal)/member/pay-dues/blocks/pay-dues-partner.tsx`
- Modify: `src/app/(portal)/member/pay-dues/blocks/pay-dues-checkout-help.tsx`

For each block component, find the hardcoded default and update it with the Storyblok published value from the content dump.

- [ ] **Step 1: Update pay-dues-hero defaults**

In `pay-dues-hero.tsx`, find the default title/subtitle and replace with Storyblok values:
- title: `"Pay Camp Dues"` → `"Pay Your Dues"`
- subtitle: `"Complete your payment to secure your spot at Waffles & House."` → `"Secure your spot in camp! Pay MEOW!"`

- [ ] **Step 2: Update pay-dues-dues-cover defaults**

In `pay-dues-dues-cover.tsx`, update:
- title: `"What Your Dues Cover"` → `"Why are our dues offered in tiers? What do they cover?"`
- intro: Update with Storyblok richtext content (convert to plain text for the default)
- items: Replace 10-item default list with 11-item Storyblok list including icons:
  1. Full Power Grid (battery_charging)
  2. Private Showers (shower_head)
  3. Private Porta Potties (wc)
  4. Camp Meals (restaurant)
  5. Sound System (speaker)
  6. W&H Swag (checkroom)
  7. Waffle Supplies (breakfast_dining)
  8. Shade Structures (holiday_village)
  9. Our Walk in Fridge (kitchen)
  10. Storage & Transport (local_shipping)
  11. Scholarship Fund (volunteer_activism)

- [ ] **Step 3: Update pay-dues-choose-tier defaults**

In `pay-dues-choose-tier.tsx`, update:
- choose_tier_title: `"Choose Your Tier"` → `"Step 1: What tier is right for you?"`
- choose_tier_intro: Update with Storyblok richtext content
- Tier overrides (title, subtitle, body) for base, standard, supporter, patron:
  - base: "The Classic Golden Waffle" / "(W&H's Base Dues)" / "When you travel, do you fly Coach?..."
  - standard: "The Whipped Cream Dream" / "(W&H's Base Dues + a sweet donation...)" / "Do you occasionally fly Premium Economy?..."
  - supporter: "The Smothered and Covered" / "(W&H Base Dues + a donation dripping in generosity...)" / "Do you fly Business Class?..."
  - patron: "The ALL- STAR Special" / "(W&H's Base Dues + an ALL-STAR sized donation...)" / "Do you fly First Class or Private?..."

- [ ] **Step 4: Update pay-dues-financial-assistance defaults**

- title: `"Need Financial Assistance?"` → `"Needing a Scholarship to Help Pay Your Dues?"`
- body: Update with Storyblok content mentioning treasurer@example.org

- [ ] **Step 5: Update pay-dues-partner defaults**

- title: `"Paying for Your Partner?"` → `"Paying dues for multiple people?"`
- body: Update with Storyblok content about increasing ticket count

- [ ] **Step 6: Update pay-dues-checkout-help defaults**

- title: `"Before You Pay: Understanding Your Checkout"` → `"READ BEFORE YOU PAY!!!! Read how to pay WITHOUT added fees!!"`
- steps: Update with Storyblok richtext content (ordered list with fee-avoidance instructions)
- scholarship_reminder: `"Don't forget to enter your promo code at checkout."` → `"Do you need a scholarship to help pay dues?"`

- [ ] **Step 7: Bake email base logo_image**

In `src/lib/storyblok/email-content.ts`, update `EMAIL_BASE_DEFAULTS`:
- logo_image: `""` → `"https://a.storyblok.com/f/290481813731719/1500x432/11b514a0af/wafflecamp-logo.png"`

- [ ] **Step 8: Run tests, lint, build**

Run: `pnpm test && npx biome check && pnpm run build`

- [ ] **Step 9: Commit**

```bash
git commit -m "feat: bake Storyblok Pay Dues content into code defaults"
```

---

## Phase 2: Remove Storyblok Fetch Layer (PR 2)

Replace all Storyblok fetch functions with direct default returns. Each `src/lib/storyblok/<domain>.ts` file's export function should return the defaults directly instead of fetching from Storyblok.

### Task 2: Simplify all Storyblok fetch modules to return defaults

**Files to modify** (each one: remove fetch logic, return defaults directly):
- `src/lib/storyblok/landing.ts`
- `src/lib/storyblok/login.ts`
- `src/lib/storyblok/verify.ts`
- `src/lib/storyblok/apply-signup.ts`
- `src/lib/storyblok/apply-status.ts`
- `src/lib/storyblok/apply-step0.ts` — also clear the `dues.body` override (use code default)
- `src/lib/storyblok/apply-step1.ts`
- `src/lib/storyblok/apply-step2.ts`
- `src/lib/storyblok/apply-step3.ts`
- `src/lib/storyblok/apply-step4.ts`
- `src/lib/storyblok/apply-step5.ts`
- `src/lib/storyblok/pay-dues.ts`
- `src/lib/storyblok/email-content.ts`

For each file:
1. Remove the Storyblok API fetch functions
2. Remove `unstable_cache` wrappers
3. Remove `import { getStoryblokApi }` and `import { logError }`
4. Keep the exported interfaces and default constants
5. Change the exported getter function to return defaults directly (sync, no async)
6. Update callers if function signatures change (async → sync)

- [ ] **Step 1: Convert each storyblok module** (per-file, smallest first)

For each module, the pattern is:
```typescript
// Before:
export async function getLoginContent() {
  const story = await getCachedLoginStory();
  return story ? transform(story) : LOGIN_DEFAULTS;
}

// After:
export function getLoginContent() {
  return LOGIN_DEFAULTS;
}
```

- [ ] **Step 2: Update all callers**

Search for all imports from `src/lib/storyblok/*` and update:
- Remove `await` from calls to getter functions that are now sync
- Remove draft/preview version parameters (no longer relevant)

- [ ] **Step 3: Remove StoryblokBridge from page components**

Files with StoryblokBridge:
- `src/app/(portal)/member/pay-dues/storyblok-bridge.tsx` — delete file
- `src/app/(portal)/member/pay-dues/pay-dues-client.tsx` — remove bridge import/usage
- Any other pages with bridge components

- [ ] **Step 4: Run tests, lint, build**
- [ ] **Step 5: Commit**

---

## Phase 3: Remove Storyblok Infrastructure (PR 3)

### Task 3: Strip Storyblok SDK and supporting code

**Files to delete:**
- `src/lib/storyblok.ts` — API singleton
- `src/components/StoryblokProvider.tsx` — root provider
- `src/components/storyblok-richtext.tsx` — richtext renderer
- `src/lib/storyblok/richtext.ts` — richtext utilities
- `src/app/api/webhooks/storyblok/route.ts` — ISR webhook
- `scripts/seed-email-stories.ts` — Management API seeder

**Files to modify:**
- `src/app/layout.tsx` — remove StoryblokProvider wrapper
- `src/lib/supabase/middleware.ts` — remove preview token validation
- `src/lib/cache/invalidate.ts` — remove storyblok revalidation paths
- `src/app/(portal)/admin/cms-accounts/page.tsx` — remove or repurpose
- `src/app/(portal)/admin/layout.tsx` — remove CMS nav link if applicable
- `package.json` — remove `@storyblok/react`, `storyblok-js-client`

**Env vars to remove:**
- `NEXT_PUBLIC_STORYBLOK_CONTENT_API_ACCESS_TOKEN`
- `STORYBLOK_PREVIEW_TOKEN`
- `STORYBLOK_WEBHOOK_SECRET`
- `NEXT_PUBLIC_STORYBLOK_SPACE_ID`
- `NEXT_PUBLIC_STORYBLOK_REGION`
- `STORYBLOK_MANAGEMENT_TOKEN`

- [ ] **Step 1: Remove StoryblokProvider from root layout**
- [ ] **Step 2: Remove middleware preview token logic**
- [ ] **Step 3: Delete Storyblok infrastructure files**
- [ ] **Step 4: Remove Storyblok npm packages**
- [ ] **Step 5: Clean up cache invalidation**
- [ ] **Step 6: Update CLAUDE.md** — remove Storyblok references from CMS section
- [ ] **Step 7: Run tests, lint, build**
- [ ] **Step 8: Commit**

---

## Linear Issues

- Cancel WAFW-87 through WAFW-95 (Storyblok Email CMS) — superseded
- Create new issues for each phase
- Update migration design doc (`docs/plans/2026-03-05-storyblok-to-sanity-migration-design.md`) status to reflect new approach

## Post-Removal: Sanity Planning (Future)

After Storyblok is fully removed, evaluate which content actually benefits from CMS editing:
- Email templates (admin wants to edit without deploys)
- Pay Dues tier descriptions (changes annually)
- Apply wizard intro text (seasonal updates)

Design Sanity schemas from scratch for just those domains — not a 1:1 migration.
