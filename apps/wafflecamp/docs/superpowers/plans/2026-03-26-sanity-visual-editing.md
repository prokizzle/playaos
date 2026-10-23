# Sanity Visual Editing — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable click-to-edit overlays on marketing pages so admins can edit Sanity content directly from the live site.

**Architecture:** Create `defineLive` setup for draft-mode-aware fetching, add `<VisualEditing />` + `<SanityLive />` to marketing layout, replace draft mode route with `defineEnableDraftMode`, add Presentation Tool to Studio config, switch all marketing page fetches to live `sanityFetch`.

**Tech Stack:** next-sanity v12.1.0 (defineLive, VisualEditing, defineEnableDraftMode), Sanity Presentation Tool

---

### Task 1: Create `defineLive` setup

**Files:**
- Create: `src/lib/sanity/live.ts`

- [ ] **Step 1: Create the live module**

Create `src/lib/sanity/live.ts`:

```typescript
import { defineLive } from "next-sanity/live";

import { createClient } from "next-sanity";

import { sanityConfig } from "./env";

const client = createClient({
  projectId: sanityConfig.projectId,
  dataset: sanityConfig.dataset,
  apiVersion: sanityConfig.apiVersion,
  useCdn: false, // Live content must bypass CDN
  token: sanityConfig.token,
  stega: {
    studioUrl: sanityConfig.studioUrl,
  },
});

export const { sanityFetch, SanityLive } = defineLive({
  client,
  serverToken: process.env.SANITY_API_READ_TOKEN,
  browserToken: process.env.SANITY_API_READ_TOKEN,
});
```

Note: This creates a separate client from the one in `client.ts`. The live client has `useCdn: false` (required for draft content) and stega always enabled (defineLive controls when stega encoding actually activates based on draft mode).

- [ ] **Step 2: Verify it compiles**

Run: `npx biome check src/lib/sanity/live.ts && pnpm run build`
Expected: No errors. (SanityLive and sanityFetch may show as unused until consumers are added.)

- [ ] **Step 3: Commit**

```bash
git add src/lib/sanity/live.ts
git commit -m "feat: add defineLive setup for Sanity visual editing"
```

---

### Task 2: Update marketing layout with VisualEditing + SanityLive

**Files:**
- Modify: `src/app/(marketing)/layout.tsx`

- [ ] **Step 1: Update the marketing layout**

Replace the entire content of `src/app/(marketing)/layout.tsx`:

```tsx
import { draftMode } from "next/headers";
import { notFound } from "next/navigation";

import { VisualEditing } from "next-sanity/visual-editing";

import { isMarketingSiteEnabled } from "@/lib/sanity/feature-flag";
import { sanityFetch, SanityLive } from "@/lib/sanity/live";
import { SITE_SETTINGS_QUERY } from "@/lib/sanity/queries";
import type { SiteSettings } from "@/lib/sanity/types";

import { MarketingFooter } from "./components/marketing-footer";
import { MarketingNav } from "./components/marketing-nav";

export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  if (!isMarketingSiteEnabled()) {
    notFound();
  }

  const { data: settings } = await sanityFetch({ query: SITE_SETTINGS_QUERY });

  return (
    <div data-theme="waffles-marketing" className="flex min-h-screen flex-col bg-base-100 text-base-content">
      <MarketingNav settings={settings as SiteSettings | null} />
      <main className="flex-1">{children}</main>
      <MarketingFooter settings={settings as SiteSettings | null} />
      <SanityLive />
      {(await draftMode()).isEnabled && <VisualEditing />}
    </div>
  );
}
```

Key changes:
- Import `sanityFetch` and `SanityLive` from `@/lib/sanity/live` (not `client`)
- Import `draftMode` from `next/headers`
- Import `VisualEditing` from `next-sanity/visual-editing`
- Add `<SanityLive />` before closing div (always present, handles revalidation)
- Add `<VisualEditing />` conditionally when draft mode is enabled

- [ ] **Step 2: Verify build**

Run: `pnpm run build`
Expected: Build succeeds.

- [ ] **Step 3: Commit**

```bash
git add src/app/(marketing)/layout.tsx
git commit -m "feat: add VisualEditing and SanityLive to marketing layout"
```

---

### Task 3: Switch marketing pages to live sanityFetch

**Files:**
- Modify: `src/app/(marketing)/about/page.tsx`
- Modify: `src/app/(marketing)/join/page.tsx`
- Modify: `src/app/(marketing)/events/page.tsx`
- Modify: `src/app/(marketing)/gallery/page.tsx`
- Modify: `src/app/(marketing)/components/generate-page-metadata.ts`
- Modify: `src/app/(marketing)/components/sections/event-list.tsx`

- [ ] **Step 1: Update all import paths**

In each of these 6 files, change the import from:

```typescript
import { sanityFetch } from "@/lib/sanity/client";
```

to:

```typescript
import { sanityFetch } from "@/lib/sanity/live";
```

Files to update:
1. `src/app/(marketing)/about/page.tsx` — line 4
2. `src/app/(marketing)/join/page.tsx` — line 7
3. `src/app/(marketing)/events/page.tsx` — line 6
4. `src/app/(marketing)/gallery/page.tsx` — line 5
5. `src/app/(marketing)/components/generate-page-metadata.ts` — line 3
6. `src/app/(marketing)/components/sections/event-list.tsx` — line 6

The `sanityFetch` from `defineLive` has the same `{ query, params }` input and `{ data }` output signature, so no other changes are needed in these files.

- [ ] **Step 2: Verify build**

Run: `pnpm run build`
Expected: Build succeeds. All marketing pages compile with the new sanityFetch.

- [ ] **Step 3: Commit**

```bash
git add src/app/(marketing)/
git commit -m "feat: switch marketing pages to live sanityFetch for visual editing"
```

---

### Task 4: Update draft mode enable route

**Files:**
- Modify: `src/app/api/sanity/preview/route.ts`

- [ ] **Step 1: Replace the preview route with defineEnableDraftMode**

Replace the entire content of `src/app/api/sanity/preview/route.ts`:

```typescript
import { defineEnableDraftMode } from "next-sanity/draft-mode";

import { createClient } from "next-sanity";

import { sanityConfig } from "@/lib/sanity/env";

const client = createClient({
  projectId: sanityConfig.projectId,
  dataset: sanityConfig.dataset,
  apiVersion: sanityConfig.apiVersion,
  useCdn: false,
  token: process.env.SANITY_API_READ_TOKEN,
  stega: {
    studioUrl: sanityConfig.studioUrl,
  },
});

export const { GET } = defineEnableDraftMode({ client });
```

This replaces the manual secret check with Sanity's built-in Presentation Tool handshake. The `defineEnableDraftMode` function validates the request from the Presentation Tool, enables Next.js draft mode, and redirects to the requested page.

- [ ] **Step 2: Verify build**

Run: `pnpm run build`
Expected: Build succeeds.

- [ ] **Step 3: Commit**

```bash
git add src/app/api/sanity/preview/route.ts
git commit -m "feat: use defineEnableDraftMode for Sanity Presentation Tool handshake"
```

---

### Task 5: Add Presentation Tool to Studio config

**Files:**
- Modify: `src/sanity/sanity.config.ts`

- [ ] **Step 1: Add presentationTool plugin**

Replace the entire content of `src/sanity/sanity.config.ts`:

```typescript
import { visionTool } from "@sanity/vision";
import { defineConfig } from "sanity";
import { presentationTool } from "sanity/presentation";
import { structureTool } from "sanity/structure";

import { schemaTypes } from "./schemas";

const PREVIEW_URL = {
  origin: typeof window !== "undefined" ? window.location.origin : "http://localhost:3000",
  previewMode: {
    enable: "/api/sanity/preview",
  },
};

export default defineConfig({
  name: "wafflecamp",
  title: "WaffleCamp",
  projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID ?? "",
  dataset: process.env.NEXT_PUBLIC_SANITY_DATASET ?? "production",
  basePath: "/admin/studio",
  plugins: [
    structureTool({
      structure: (S) =>
        S.list()
          .title("Content")
          .items([
            // Singleton: Site Settings
            S.listItem()
              .title("Site Settings")
              .id("siteSettings")
              .child(S.document().schemaType("siteSettings").documentId("siteSettings")),
            S.divider(),
            // Marketing Pages
            S.documentTypeListItem("marketingPage").title("Pages"),
            S.documentTypeListItem("event").title("Events"),
            S.documentTypeListItem("galleryImage").title("Gallery"),
          ]),
    }),
    presentationTool({
      previewUrl: PREVIEW_URL,
    }),
    visionTool(),
  ],
  schema: {
    types: schemaTypes,
  },
});
```

Key changes:
- Import `presentationTool` from `sanity/presentation`
- Add `presentationTool` plugin with `previewUrl` config
- `origin` uses `window.location.origin` (Studio runs in the browser at the same domain as the app — `/admin/studio`)
- `previewMode.enable` points to the draft mode enable route

- [ ] **Step 2: Verify build**

Run: `pnpm run build`
Expected: Build succeeds.

- [ ] **Step 3: Commit**

```bash
git add src/sanity/sanity.config.ts
git commit -m "feat: add Presentation Tool to Sanity Studio config"
```

---

### Task 6: Final verification and PR

- [ ] **Step 1: Run lint**

Run: `npx biome check src/lib/sanity/live.ts src/app/(marketing)/ src/app/api/sanity/ src/sanity/`
Expected: No errors.

- [ ] **Step 2: Run build**

Run: `pnpm run build`
Expected: Build succeeds.

- [ ] **Step 3: Run tests**

Run: `pnpm test`
Expected: All tests pass.

- [ ] **Step 4: Push and create PR**

```bash
git push -u origin feat/sanity-visual-editing
gh pr create --title "feat: Sanity Visual Editing for marketing pages" --body "..."
```

PR body should reference:
- Spec: `docs/superpowers/specs/2026-03-26-sanity-visual-editing-design.md`
- Test plan:
  - Open Studio → Presentation view should appear
  - Presentation Tool loads the marketing site in an iframe with draft mode
  - Click on text content → overlay appears → clicking opens document in Studio
  - Edit a field in Studio → content updates live on the page
  - Publish changes → content revalidates on the published site
