# Per-Org Branding Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make camp landing pages org-scoped — each camp gets its own logo, hero image, tagline, and description instead of shared defaults.

**Architecture:** Add branding columns (`logo_url`, `hero_url`, `tagline`, `description`) to the `organizations` table. Extend `ResolvedOrg` to include them. Update `getLogoProps()` / `getHeroProps()` to accept an org and return org-specific assets with fallbacks to `DEFAULT_CAMP_ASSETS`. Wire the camp landing page and OG image to use org branding. Add an admin settings page for camp admins to upload logo/hero and edit tagline/description. No CMS — branding lives in the DB.

**Tech Stack:** Drizzle ORM, Neon Postgres, Next.js App Router, R2 storage (presigned uploads), Zod, Vitest

---

## Task 1: Database Migration — Add Branding Columns

**Files:**
- Create: `migrations/013-org-branding.sql`
- Modify: `src/lib/drizzle/schema/schema.ts:3087-3108` (after `pnpm db:pull`)

**Step 1: Write the migration SQL**

Create `migrations/013-org-branding.sql`:

```sql
ALTER TABLE organizations
  ADD COLUMN logo_url text,
  ADD COLUMN hero_url text,
  ADD COLUMN tagline text,
  ADD COLUMN description text;

COMMENT ON COLUMN organizations.logo_url IS 'R2 public URL for camp logo (overrides DEFAULT_CAMP_ASSETS.icon)';
COMMENT ON COLUMN organizations.hero_url IS 'R2 public URL for camp hero image (overrides DEFAULT_CAMP_ASSETS.campPhoto)';
COMMENT ON COLUMN organizations.tagline IS 'Short tagline shown on landing page (e.g. "A Burning Man Theme Camp")';
COMMENT ON COLUMN organizations.description IS 'Landing page description paragraph';
```

**Step 2: Apply migration**

Run against Neon using the MCP `run_sql` tool or `psql`. Then pull the updated schema:

```bash
pnpm db:pull
```

Apply standard post-pull fixes per CLAUDE.md (`.default(')` → `.default('')`, etc.).

**Step 3: Verify schema.ts has new columns**

After `db:pull`, confirm `src/lib/drizzle/schema/schema.ts` has `logoUrl`, `heroUrl`, `tagline`, `description` on the `organizations` table.

**Step 4: Commit**

```bash
git add migrations/013-org-branding.sql src/lib/drizzle/schema/schema.ts
git commit -m "feat: add branding columns to organizations table"
```

---

## Task 2: Extend `ResolvedOrg` and Org Queries

**Files:**
- Modify: `src/lib/org-context.ts:27-35` (ResolvedOrg type)
- Modify: `src/lib/org-context.ts:54-68` (query columns)
- Test: `src/lib/org-context.test.ts` (existing or create)

**Step 1: Write the failing test**

In `src/lib/org-context.test.ts`, add a test that asserts `resolveOrgFromHost` returns branding fields:

```typescript
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      organizations: {
        findFirst: vi.fn(),
      },
    },
  },
}));

import { db } from "@/lib/drizzle";
import { resolveOrgFromHost } from "./org-context";

describe("resolveOrgFromHost", () => {
  it("returns branding fields when present", async () => {
    vi.mocked(db.query.organizations.findFirst).mockResolvedValue({
      id: "org-1",
      slug: "demo",
      name: "Demo Camp",
      customDomain: null,
      features: {},
      preset: null,
      plan: "free",
      logoUrl: "https://cdn.example.com/logo.png",
      heroUrl: "https://cdn.example.com/hero.webp",
      tagline: "Best camp ever",
      description: "A great camp on the playa.",
    });

    const org = await resolveOrgFromHost("demo.playaos.app");
    expect(org).toMatchObject({
      logoUrl: "https://cdn.example.com/logo.png",
      heroUrl: "https://cdn.example.com/hero.webp",
      tagline: "Best camp ever",
      description: "A great camp on the playa.",
    });
  });

  it("returns null branding fields when not set", async () => {
    vi.mocked(db.query.organizations.findFirst).mockResolvedValue({
      id: "org-2",
      slug: "bare",
      name: "Bare Camp",
      customDomain: null,
      features: {},
      preset: null,
      plan: "free",
      logoUrl: null,
      heroUrl: null,
      tagline: null,
      description: null,
    });

    const org = await resolveOrgFromHost("bare.playaos.app");
    expect(org?.logoUrl).toBeNull();
    expect(org?.heroUrl).toBeNull();
  });
});
```

**Step 2: Run test to verify it fails**

```bash
pnpm test -- src/lib/org-context.test.ts
```

Expected: FAIL — `ResolvedOrg` doesn't have branding fields yet.

**Step 3: Update ResolvedOrg type and queries**

In `src/lib/org-context.ts`:

1. Add branding fields to `ResolvedOrg`:

```typescript
export type ResolvedOrg = {
  id: string;
  slug: string;
  name: string;
  customDomain: string | null;
  features: Record<string, unknown>;
  preset: string | null;
  plan: string;
  logoUrl: string | null;
  heroUrl: string | null;
  tagline: string | null;
  description: string | null;
};
```

2. Add the new columns to both `columns:` objects in the two `findFirst` calls:

```typescript
columns: {
  id: true, slug: true, name: true, customDomain: true,
  features: true, preset: true, plan: true,
  logoUrl: true, heroUrl: true, tagline: true, description: true,
},
```

3. Include the fields in the return object (they come straight from the row, nullable).

**Step 4: Run test to verify it passes**

```bash
pnpm test -- src/lib/org-context.test.ts
```

Expected: PASS

**Step 5: Commit**

```bash
git add src/lib/org-context.ts src/lib/org-context.test.ts
git commit -m "feat: extend ResolvedOrg with branding fields"
```

---

## Task 3: Update `getLogoProps` / `getHeroProps` to Accept Org Branding

**Files:**
- Modify: `src/lib/cms/site-settings.ts`
- Test: `src/lib/cms/site-settings.test.ts`

**Step 1: Write failing tests**

```typescript
import { describe, expect, it } from "vitest";
import { getHeroProps, getLogoProps } from "./site-settings";

describe("getLogoProps", () => {
  it("returns org logo when provided", () => {
    const result = getLogoProps({ logoUrl: "https://cdn.example.com/logo.png", name: "Demo" });
    expect(result.src).toBe("https://cdn.example.com/logo.png");
    expect(result.alt).toBe("Demo logo");
  });

  it("falls back to default when no org logo", () => {
    const result = getLogoProps({ logoUrl: null, name: "Demo" });
    expect(result.src).toBe("/logo-nav.png");
  });

  it("falls back to default when called with no args", () => {
    const result = getLogoProps();
    expect(result.src).toBe("/logo-nav.png");
  });
});

describe("getHeroProps", () => {
  it("returns org hero when provided", () => {
    const result = getHeroProps({ heroUrl: "https://cdn.example.com/hero.webp", name: "Demo" });
    expect(result.src).toBe("https://cdn.example.com/hero.webp");
    expect(result.alt).toBe("Demo hero");
  });

  it("falls back to default when no org hero", () => {
    const result = getHeroProps({ heroUrl: null, name: "Demo" });
    expect(result.src).toBe("/hero-playa.webp");
  });
});
```

**Step 2: Run test to verify it fails**

```bash
pnpm test -- src/lib/cms/site-settings.test.ts
```

Expected: FAIL — functions don't accept args yet.

**Step 3: Implement**

Rewrite `src/lib/cms/site-settings.ts`:

```typescript
import { DEFAULT_CAMP_ASSETS } from "@/config/camp";

export interface ImageProps {
  src: string;
  alt: string;
  blurDataURL?: string;
  width?: number;
  height?: number;
}

interface OrgBranding {
  logoUrl?: string | null;
  heroUrl?: string | null;
  name?: string;
}

export function getLogoProps(org?: OrgBranding): ImageProps {
  return {
    src: org?.logoUrl ?? DEFAULT_CAMP_ASSETS.icon,
    alt: org?.name ? `${org.name} logo` : "Logo",
  };
}

export function getHeroProps(org?: OrgBranding): ImageProps {
  return {
    src: org?.heroUrl ?? DEFAULT_CAMP_ASSETS.campPhoto,
    alt: org?.name ? `${org.name} hero` : "Hero",
  };
}
```

Note: Functions are no longer async — they don't fetch from a CMS. Update all callers to remove `await` (handled in Task 4).

**Step 4: Run test to verify it passes**

```bash
pnpm test -- src/lib/cms/site-settings.test.ts
```

Expected: PASS

**Step 5: Commit**

```bash
git add src/lib/cms/site-settings.ts src/lib/cms/site-settings.test.ts
git commit -m "feat: getLogoProps/getHeroProps accept org branding with fallbacks"
```

---

## Task 4: Wire Camp Landing Page to Use Org Branding

**Files:**
- Modify: `src/app/(app)/(external)/page.tsx`
- Modify: `src/app/(app)/(external)/opengraph-image.tsx`

**Step 1: Update the landing page**

In `src/app/(app)/(external)/page.tsx`, pass org branding to `getLogoProps` and `getHeroProps`:

```typescript
// Before (line ~77-82):
const [{ userId: clerkUserId }, landingStory, logo, hero] = await Promise.all([
  auth(),
  getLandingStory(version),
  getLogoProps(),
  getHeroProps(),
]);

// After:
const [{ userId: clerkUserId }, landingStory] = await Promise.all([
  auth(),
  getLandingStory(version),
]);
const logo = getLogoProps(org);
const hero = getHeroProps(org);
```

Also update the `LandingPageFallback` to use org-specific tagline/description:

In `getLandingDefaults()` call or inline, use `org.tagline` and `org.description` if available. The simplest approach: pass org to `LandingPageFallback` and override defaults:

```typescript
function LandingPageFallback({
  dashboardHref,
  heroSrc,
  heroAlt,
  org,
}: {
  dashboardHref: string | null;
  heroSrc: string;
  heroAlt: string;
  org: ResolvedOrg;
}) {
  const d = getLandingDefaults();

  return (
    <>
      <div className="text-center">
        <h1 className="mb-2 font-bold text-3xl">{org.name}</h1>
        <p className="text-base-content/80">{org.tagline ?? d.hero.subtitle}</p>
      </div>
      {/* ... hero image unchanged ... */}
      <div className="space-y-3 text-center">
        <p className="text-base-content/80 text-sm">{org.description ?? d.hero.description}</p>
        {/* perks only shown if no org description */}
        {!org.description && (
          <ul className="space-y-1 text-base-content/60 text-sm">
            {d.hero.perks.map((perk) => (
              <li key={perk}>{perk}</li>
            ))}
          </ul>
        )}
      </div>
      {/* CTA buttons unchanged */}
    </>
  );
}
```

Update the `<LandingPageFallback>` call to pass `org`.

**Step 2: Update the OG image**

In `src/app/(app)/(external)/opengraph-image.tsx`, the OG image already uses `org.name`. Add `org.tagline` as the subtitle fallback:

```typescript
const subtitle = org.tagline
  ?? org.customDomain
  ?? `${org.slug}.${BASE_DOMAIN}`;
```

**Step 3: Update callers of getLogoProps/getHeroProps elsewhere**

Search for all callers and update to pass org branding or no args (for non-org contexts):

```bash
grep -rn "getLogoProps\|getHeroProps" src/ --include="*.ts" --include="*.tsx"
```

For callers in portal layouts that have org context, pass the org. For public/platform callers, pass no args (uses defaults). Remove `await` from all calls since the functions are no longer async.

**Step 4: Verify build**

```bash
pnpm run build
```

Expected: Build succeeds with no type errors.

**Step 5: Commit**

```bash
git add src/app/(app)/(external)/page.tsx src/app/(app)/(external)/opengraph-image.tsx
# Add any other modified callers
git commit -m "feat: wire camp landing page and OG image to org branding"
```

---

## Task 5: Admin Branding Settings Page

**Files:**
- Create: `src/app/(app)/(portal)/admin/settings/branding/page.tsx`
- Create: `src/app/(app)/(portal)/admin/settings/branding/actions.ts`
- Create: `src/app/(app)/(portal)/admin/settings/branding/branding-form.tsx`
- Modify: `src/app/(app)/(portal)/admin/settings/page.tsx` (add link)

**Step 1: Create the server action**

`src/app/(app)/(portal)/admin/settings/branding/actions.ts`:

```typescript
"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/action-utils";

const updateBrandingSchema = z.object({
  logoUrl: z.string().url().nullable(),
  heroUrl: z.string().url().nullable(),
  tagline: z.string().max(120).nullable(),
  description: z.string().max(500).nullable(),
});

export const updateBranding = withErrorHandling(async (input: z.infer<typeof updateBrandingSchema>) => {
  const { orgId, role } = await requireOrgContext();
  if (role !== "admin" && role !== "super_admin") {
    throw new Error("Only admins can update branding");
  }

  const parsed = updateBrandingSchema.parse(input);

  await db
    .update(organizations)
    .set({
      logoUrl: parsed.logoUrl,
      heroUrl: parsed.heroUrl,
      tagline: parsed.tagline,
      description: parsed.description,
    })
    .where(eq(organizations.id, orgId));

  return { success: true };
});
```

**Step 2: Create the client form component**

`src/app/(app)/(portal)/admin/settings/branding/branding-form.tsx`:

A client component with:
- Image upload for logo (uses existing `POST /api/storage/upload-url` with bucket `"photos"`)
- Image upload for hero
- Text input for tagline (max 120 chars)
- Textarea for description (max 500 chars)
- Preview section showing how the landing page will look
- Save button that calls the server action

Use the component-action pattern: receive `actions` prop with `updateBranding`.

**Step 3: Create the page**

`src/app/(app)/(portal)/admin/settings/branding/page.tsx`:

```typescript
import { eq } from "drizzle-orm";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";

import { BrandingForm } from "./branding-form";
import { updateBranding } from "./actions";

export default async function BrandingSettingsPage() {
  const { orgId } = await requireOrgContext();
  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { logoUrl: true, heroUrl: true, tagline: true, description: true },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Camp Branding</h1>
        <p className="mt-2 text-base-content/60">Customize your camp's landing page appearance</p>
      </div>
      <BrandingForm
        initialValues={{
          logoUrl: org?.logoUrl ?? null,
          heroUrl: org?.heroUrl ?? null,
          tagline: org?.tagline ?? null,
          description: org?.description ?? null,
        }}
        actions={{ updateBranding }}
      />
    </div>
  );
}
```

**Step 4: Add link from admin settings hub**

In `src/app/(app)/(portal)/admin/settings/page.tsx`, add a "Branding" card in the Standard Settings grid:

```tsx
<Link href="/admin/settings/branding" className="rounded-md border p-3 text-sm hover:bg-base-200">
  Camp Branding
</Link>
```

**Step 5: Add route to public routes (if needed)**

The branding settings page is behind auth — no change to `proxy.ts` needed.

**Step 6: Commit**

```bash
git add src/app/(app)/(portal)/admin/settings/branding/ src/app/(app)/(portal)/admin/settings/page.tsx
git commit -m "feat: add admin branding settings page"
```

---

## Task 6: Tests and Verification

**Files:**
- Create/Modify: `src/app/(app)/(portal)/admin/settings/branding/actions.test.ts`
- Run: full test suite, lint, build

**Step 1: Write action tests**

Test `updateBranding` with mocked auth and DB:

```typescript
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/clerk", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "user-1",
    userId: "user-1",
    clerkUserId: "clerk-1",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "test@example.com",
  }),
}));

vi.mock("@/lib/drizzle", () => {
  const set = vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) });
  return {
    db: {
      update: vi.fn().mockReturnValue({ set }),
    },
  };
});

vi.mock("@/lib/drizzle/schema/schema", () => ({
  organizations: { id: "id" },
}));

import { updateBranding } from "./actions";

describe("updateBranding", () => {
  it("updates branding for admin", async () => {
    const result = await updateBranding({
      logoUrl: "https://cdn.example.com/logo.png",
      heroUrl: null,
      tagline: "Best camp",
      description: null,
    });
    expect(result).toMatchObject({ success: true });
  });
});
```

**Step 2: Run all tests**

```bash
pnpm test
```

**Step 3: Run lint and build**

```bash
npx biome check src/
pnpm run build
```

**Step 4: Final commit**

```bash
git add -A
git commit -m "test: add branding action tests"
```

---

## Task 7: PLA-74 — Optimize Marketing Hero Images

**Files:**
- Modify: `public/marketing/` images (convert to WebP, resize)
- Modify: `src/app/m/page.tsx` (update OG image reference if needed)

**Step 1: Identify oversized images**

```bash
find public/marketing -type f \( -name "*.png" -o -name "*.jpg" \) -exec du -h {} \;
```

Known issues:
- `hero-playaos.png` — 3.1 MB (should be WebP, ≤300KB)
- `dashboard-preview.png` — 1.5 MB
- `community-preview.png` — 1.0 MB

**Step 2: Convert and resize**

Use `cwebp` or `sharp` CLI to convert PNGs to WebP at reasonable dimensions:

```bash
# Install cwebp if not available
# Convert hero to WebP, max 1200px wide, quality 80
cwebp -q 80 -resize 1200 0 public/marketing/hero-playaos.png -o public/marketing/hero-playaos.webp
cwebp -q 80 -resize 1200 0 public/marketing/dashboard-preview.png -o public/marketing/dashboard-preview.webp
cwebp -q 80 -resize 1200 0 public/marketing/community-preview.png -o public/marketing/community-preview.webp
```

**Step 3: Update references**

Update any `<Image src="/marketing/hero-playaos.png">` to `.webp`. Check `src/app/m/` and `src/app/(app)/(external)/marketing-page.tsx`.

**Step 4: Remove old PNGs**

```bash
rm public/marketing/hero-playaos.png public/marketing/dashboard-preview.png public/marketing/community-preview.png
```

**Step 5: Verify build**

```bash
pnpm run build
```

**Step 6: Commit**

```bash
git add public/marketing/ src/app/m/ src/app/(app)/(external)/marketing-page.tsx
git commit -m "perf: convert marketing images to WebP, reduce from ~5.6MB to ~500KB"
```

---

## Summary

| Task | What | Risk |
|------|------|------|
| 1 | DB migration — 4 nullable text columns | Low — additive, no data loss |
| 2 | Extend `ResolvedOrg` type + queries | Low — backward compatible (all nullable) |
| 3 | `getLogoProps`/`getHeroProps` accept org | Medium — callers need updating |
| 4 | Wire landing page + OG image | Medium — visible change, needs testing |
| 5 | Admin branding settings page | Low — new page, no existing code affected |
| 6 | Tests + verification | Low |
| 7 | PLA-74 image optimization | Low — static assets only |
