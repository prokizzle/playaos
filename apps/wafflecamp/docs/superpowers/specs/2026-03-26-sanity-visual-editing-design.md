# Sanity Visual Editing for Marketing Pages

**Date:** 2026-03-26
**Status:** Approved
**Scope:** Marketing layout, Sanity client, draft mode routes, Studio config

## Problem

Admins cannot click on marketing page content to edit it in Sanity Studio. The app has stega configured on the Sanity client, but is missing the `<VisualEditing />` component that renders clickable edit overlays, the `defineLive` setup for draft-mode-aware content fetching, and the Presentation Tool in the Studio config.

## Solution

### 1. Create `defineLive` setup (`src/lib/sanity/live.ts`)

Use `defineLive()` from `next-sanity/live` to create:
- A draft-mode-aware `sanityFetch` that auto-enables stega encoding when draft mode is active
- A `SanityLive` component for live content revalidation when edits happen in Studio

```typescript
import { defineLive } from "next-sanity/live";
import { client } from "./client";

export const { sanityFetch, SanityLive } = defineLive({
  client: client.instance!.withConfig({ apiVersion: "2024-01-01" }),
  serverToken: process.env.SANITY_API_READ_TOKEN,
  browserToken: process.env.SANITY_API_READ_TOKEN,
});
```

The existing `sanityFetch` in `client.ts` stays for backward compatibility. Marketing pages switch to the live version.

### 2. Add `<VisualEditing />` and `<SanityLive />` to marketing layout

In `src/app/(marketing)/layout.tsx`:

```tsx
import { draftMode } from "next/headers";
import { VisualEditing } from "next-sanity/visual-editing";
import { SanityLive } from "@/lib/sanity/live";

// Inside the layout return:
<SanityLive />
{(await draftMode()).isEnabled && <VisualEditing />}
```

`<VisualEditing />` only renders when draft mode is active. It scans the DOM for stega-encoded strings and draws clickable overlays that link to the Studio.

`<SanityLive />` subscribes to content changes and auto-revalidates pages when a document is published in Studio.

### 3. Update draft mode enable route

Replace the manual secret check in `src/app/api/sanity/preview/route.ts` with `defineEnableDraftMode` from `next-sanity/draft-mode`. This handles the Sanity Presentation Tool handshake automatically:

```typescript
import { defineEnableDraftMode } from "next-sanity/draft-mode";
import { client } from "@/lib/sanity/client";

export const { GET } = defineEnableDraftMode({
  client: client.instance!.withConfig({
    token: process.env.SANITY_API_READ_TOKEN!,
  }),
});
```

The disable route (`src/app/api/sanity/disable-draft/route.ts`) stays as-is.

### 4. Add Presentation Tool to Studio config

In `src/sanity/sanity.config.ts`, add the `presentationTool` plugin:

```typescript
import { presentationTool } from "sanity/presentation";

plugins: [
  structureTool({ ... }),
  presentationTool({
    previewUrl: {
      origin: process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
      previewMode: {
        enable: "/api/sanity/preview",
      },
    },
    resolve: {
      mainDocuments: defineDocuments([
        { route: "/about", filter: `_type == "marketingPage" && slug.current == "about"` },
        { route: "/join", filter: `_type == "marketingPage" && slug.current == "join"` },
        { route: "/events", filter: `_type == "event"` },
        { route: "/gallery", filter: `_type == "galleryImage"` },
      ]),
      locations: {
        marketingPage: defineLocations({
          select: { title: "title", slug: "slug.current" },
          resolve: (doc) => ({
            locations: [{ title: doc?.title || "Page", href: `/${doc?.slug}` }],
          }),
        }),
      },
    },
  }),
  visionTool(),
],
```

This tells the Studio how to load the frontend in a preview iframe and enables the Presentation view where editors can see live changes.

### 5. Switch marketing pages to live `sanityFetch`

Update the 4 marketing pages (`about`, `join`, `events`, `gallery`) and the marketing layout to import `sanityFetch` from `@/lib/sanity/live` instead of `@/lib/sanity/client`.

The `defineLive` version of `sanityFetch` has a slightly different API — it takes `{ query, params }` just like the old one, but returns `{ data }` with automatic draft content and stega encoding when draft mode is active.

## Architecture

```
Studio (Presentation Tool)
  │
  ├── Opens frontend in iframe
  ├── Hits /api/sanity/preview → enables draft mode
  │
  └── Frontend (marketing pages)
        ├── sanityFetch (from defineLive) → returns stega-encoded draft content
        ├── <VisualEditing /> → reads stega DOM strings → renders edit overlays
        ├── <SanityLive /> → subscribes to content changes → auto-revalidates
        └── Click overlay → postMessage to Studio → jumps to document/field
```

## Files affected

**Create:**
- `src/lib/sanity/live.ts` — defineLive setup

**Modify:**
- `src/app/(marketing)/layout.tsx` — add VisualEditing + SanityLive
- `src/app/(marketing)/about/page.tsx` — switch to live sanityFetch
- `src/app/(marketing)/join/page.tsx` — switch to live sanityFetch
- `src/app/(marketing)/events/page.tsx` — switch to live sanityFetch
- `src/app/(marketing)/gallery/page.tsx` — switch to live sanityFetch
- `src/app/api/sanity/preview/route.ts` — use defineEnableDraftMode
- `src/sanity/sanity.config.ts` — add presentationTool

**Keep unchanged:**
- `src/lib/sanity/client.ts` — stays as backward-compat client
- `src/app/api/sanity/disable-draft/route.ts` — stays as-is

## Prerequisites

- Sanity CORS: add the preview deployment URL (e.g., `*.vercel.app`) with credentials enabled
- `SANITY_API_READ_TOKEN` must have Viewer permissions or higher
- `NEXT_PUBLIC_APP_URL` should be set for preview environments (already set)

## Out of scope

- Visual editing for portal pages (Storyblok/hardcoded content)
- Live editing of email templates
- Sanity webhooks for on-demand revalidation (SanityLive handles this client-side)
