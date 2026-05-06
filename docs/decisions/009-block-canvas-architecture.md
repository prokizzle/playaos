# ADR-009: Block-canvas architecture (Phase 2.0)

**Status**: Accepted
**Date**: 2026-05-06
**Context**: PLA-436 (UI kit dogfood Phase 2) replaces marketing/product CMS scaffolding (Storyblok-shaped, never wired) with a portable block-canvas runtime. The runtime ships across the existing 3-tier kit (ADR-005): contracts and headless components live in `@playaos/ui`, default DaisyUI styling in `@playaos/ui-default`, branded look in `@playaos/ui-kit` (which is what apps consume). This ADR pins the contracts before any kit code ships — every Phase 2 child (PLA-438..442) depends on the type shapes, persistence, edit semantics, CSS sharing strategy, and publish flow landing here. Research inputs: Sanity Studio, Plate.js, Editor.js, BlockNote, TipTap (block-registration patterns); Vercel docs + CMS integrations (publish flow); shadcn / Park UI / DaisyUI examples (Tailwind v4 sharing).

## Decision

A small set of contracts:

1. **`BlockDef<TProps>` is a typed render+default tuple. The `BlockRegistry` is a sealed object literal built at module load — not mutable at runtime.**
2. **`<Editable kind path>` wraps a primitive and emits patches via context. Edit chrome is an absolutely-positioned overlay; the rendered DOM is identical in `live` / `preview` / `edit` modes.**
3. **`<EditModeProvider>` exposes `mode` + `dispatch(patch)`. Patches are per-field (Sanity-style) but coalesced into a whole-canvas save on a debounce — granular client-side, single-write server-side.**
4. **`page_blocks` is a single Postgres table keyed on `page_id text PRIMARY KEY`, `org_id uuid NULLABLE`, `blocks jsonb`. Global pages are `org_id IS NULL`. RLS allows public/org-member reads. **All writes go through the server-side editor route under the service role** — RLS denies direct client writes; the editor route enforces admin authorization at the application layer.**
5. **Tailwind v4 + DaisyUI 5 are shared via a `@playaos/ui-kit/tokens.css` import with a `@theme` block. Each app runs its own Tailwind build + registers DaisyUI itself. Kit owns the tokens; apps own the build.**
6. **Publish is a single server route (`POST /api/v1/pages/:pageId/publish`) that holds the Vercel Deploy Hook URL and returns a `deploymentId` the editor polls for status. No webhooks in MVP.**
7. **MVP scope confirmed: no DnD (up/down arrow buttons), no versioning, no media library, no realtime collab.**

## Rationale

- **Sealed registry.** Every OSS block editor surveyed (Sanity, Plate.js, Editor.js, BlockNote, TipTap) seals their registry at module load. Runtime mutation is not a thing in production CMSes — the registry IS the schema, and schema changes ship with code, not user actions. Forcing seal at the type level prevents a class of bugs where a registry mutation invalidates already-rendered blocks.
- **Overlay edit chrome instead of slot-swap.** The dominant pattern in Slate/ProseMirror-based editors (Plate.js, BlockNote, TipTap) is engine-level decorations + absolutely-positioned external UI that don't alter the persisted document. The alternative (different component tree per mode) doubles render code paths and creates a class of "looks different in edit mode" visual regressions. Identical render keeps live/preview/edit visually consistent.
- **Per-field patches client-side, whole-canvas write server-side.** Sanity ships per-mutation patches over the wire because they support real-time collab. We don't (yet). Coalescing patches into a debounced whole-canvas save is one DB round-trip per session vs N per keystroke. The dispatch contract stays granular so we can swap upstream serialization to per-mutation later without touching the public hook surface.
- **Service-role writes via server route, not RLS write policies.** Admin enforcement at the application layer (`requireAdminContext()`) lives in code we already own and test. RLS write policies for "admin role" require Clerk-role-aware predicates in SQL, which add complexity for no extra safety in our single-server-write-path model. RLS read policies remain — they protect direct anon-key reads.
- **`page_id text` PK over composite `(org_id, slug)`.** Foreign keys from future tables (e.g., `page_drafts`) reference one column. Global pages share the same key shape as scoped (`{slug}` vs `{orgId}/{slug}`) — one URL helper. The check constraint enforces the namespacing invariant at the DB layer.
- **Hybrid Tailwind sharing (single tokens.css + per-app builds).** Pre-compiled CSS forces every app to ship the kit's full theme, killing tree-shaking and pinning Tailwind versions across the workspace. Per-app builds preserve tree-shaking + per-app upgrade independence; a single source-of-truth `tokens.css` with `@theme` keeps brand tokens unified. (Tailwind v4 doesn't support v3-style `presets` arrays — the supported shape is just an importable CSS file, so any "shared preset" path collapses to "shared CSS file" anyway.)
- **Polling for deploy status, no webhooks in MVP.** Webhook setup adds an inbound endpoint + signature verification + idempotency tracking. Polling Vercel REST every 2s is one round-trip per second of build (~30s of polls per deploy). Status latency is bounded by the poll interval; we'll switch to webhooks if that's felt.

## Type skeletons

These ship in `@playaos/ui` (headless tier) — no styling, no DaisyUI, just structure.

```ts
// packages/ui/src/canvas/types.ts

import type { ComponentType, ReactNode } from "react";

/** A single block instance persisted in `page_blocks.blocks[]`. */
export interface Block<TKind extends string = string, TProps = Record<string, unknown>> {
  /** Stable id within the page; survives reorders. Generated client-side. */
  id: string;
  /** Discriminator — must match a key in the BlockRegistry. */
  kind: TKind;
  /** Block-specific props. Shape constrained by the matching BlockDef. */
  props: TProps;
}

/** A registered block type — render component + defaults + label for the picker. */
export interface BlockDef<TProps = Record<string, unknown>> {
  /** Human label shown in the "Add block" picker. */
  label: string;
  /** The component that renders this block in `live` and `edit` modes alike. */
  render: ComponentType<{ props: TProps }>;
  /** Defaults applied when a new block of this kind is created. */
  defaults: TProps;
}

/** Sealed registry — keys are block kinds, values are BlockDefs. Built once
 *  at module load via `defineRegistry()` (no runtime mutation). The freeze
 *  is recursive so consumers can't mutate individual `BlockDef` props
 *  either (e.g. `registry.hero.label = "..."` throws in strict mode). */
export type BlockRegistry = Readonly<Record<string, Readonly<BlockDef>>>;

export function defineRegistry<R extends Record<string, BlockDef>>(r: R): Readonly<R> {
  for (const def of Object.values(r)) Object.freeze(def);
  return Object.freeze(r);
}

/** Discriminated-union type derived from a registry — gives each `kind`
 *  the corresponding `BlockDef`'s prop shape. Use this in consumer code
 *  to get type-safe `Block` construction:
 *
 *      const myRegistry = defineRegistry({
 *        hero: { label: "Hero", render: HeroBlock, defaults: { title: "" } },
 *        cta: { label: "CTA", render: CtaBlock, defaults: { href: "" } },
 *      });
 *      type AnyBlock = BlockFromRegistry<typeof myRegistry>;
 *      // AnyBlock = { id; kind: "hero"; props: { title: string } }
 *      //         | { id; kind: "cta";  props: { href: string } }
 */
export type BlockFromRegistry<R extends Record<string, BlockDef<any>>> = {
  [K in keyof R & string]: R[K] extends BlockDef<infer P> ? Block<K, P> : never;
}[keyof R & string];

// --- Editable contract -------------------------------------------------------

/** Path to a nested prop. Array-of-segments (Sanity-style) — more robust than
 *  dotted strings because array indices are first-class and stable `_key`
 *  selectors can be added later for reorderable arrays without breaking the
 *  contract. v1 only uses string segments. */
export type Path = ReadonlyArray<string | number>;

export type EditableKind = "text" | "richtext" | "image";

export interface EditableTextProps {
  kind: "text";
  blockId: string;
  path: Path;
  value: string;
}
export interface EditableRichTextProps {
  kind: "richtext";
  blockId: string;
  path: Path;
  value: string; // serialized TipTap JSON; primitive at the wire level
}
export interface EditableImageProps {
  kind: "image";
  blockId: string;
  path: Path;
  value: { src: string; alt: string };
}

export type EditableProps = EditableTextProps | EditableRichTextProps | EditableImageProps;

// --- EditModeProvider --------------------------------------------------------

export type EditMode = "live" | "preview" | "edit";

/** Patch emitted by `<Editable>` on local change. The provider coalesces
 *  these into a single whole-canvas write on a debounce. */
export interface BlockPatch {
  blockId: string;
  path: Path;
  /** `set` is the only op needed for MVP; arrays/inserts ship later. */
  op: "set";
  value: unknown;
}

export interface EditModeContext {
  mode: EditMode;
  /** Read-only, always defined (empty array if not in `edit`). */
  blocks: ReadonlyArray<Block>;
  /** No-op outside `edit` mode. */
  dispatch: (patch: BlockPatch) => void;
}

export interface EditModeProviderProps {
  initialMode?: EditMode;
  registry: BlockRegistry;
  initialBlocks: ReadonlyArray<Block>;
  /** Fires after the debounce window with the full coalesced state. */
  onSave?: (blocks: ReadonlyArray<Block>) => void | Promise<void>;
  saveDebounceMs?: number; // default 600
  children: ReactNode;
}
```

`<Canvas registry blocks>` (in `@playaos/ui`) iterates `blocks` and looks up each `kind` against `registry`. In `edit` mode it wraps each block's render in an overlay shell that draws the selection ring + delete + up/down buttons absolutely-positioned; the rendered children are unchanged from `live` mode so visual fidelity is identical between modes.

## Persistence

```sql
-- supabase/migrations/0NN_page_blocks.sql

create table page_blocks (
  page_id     text primary key,
  org_id      uuid references organizations(id) on delete cascade,
  blocks      jsonb not null default '[]'::jsonb,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references profiles(id),
  -- page_id encoding for org pages: `{orgId}/{slug}`. Global pages: `{slug}`.
  -- The PK is fine for direct lookup; the partial org_id index below covers
  -- "list all pages owned by org X" queries.
  constraint page_blocks_global_or_scoped check (
    (org_id is null and page_id !~ '/')
    or (org_id is not null and page_id like (org_id::text || '/%'))
  )
);

-- Partial index: only org-scoped rows. Powers admin "list my org's pages"
-- queries; global rows are looked up by exact page_id via the PK.
create index page_blocks_org_id_idx on page_blocks(org_id) where org_id is not null;

alter table page_blocks enable row level security;

-- Public read on global pages (org_id IS NULL).
create policy page_blocks_read_global on page_blocks
  for select using (org_id is null);

-- Org-member read on scoped pages.
create policy page_blocks_read_org on page_blocks
  for select using (
    org_id is not null
    and exists (
      select 1 from profiles
      where profiles.org_id = page_blocks.org_id
        and profiles.clerk_user_id = (auth.jwt() ->> 'sub')
    )
  );

-- Writes: NO RLS write policies are defined.
-- The editor route at app.playaos.app/marketing/pages/[pageId]/edit calls a
-- server action that uses the Supabase service role to upsert the row. The
-- server action checks `requireAdminContext()` (or `requireSuperAdminContext()`
-- for global pages) at the application layer before writing, so admin-only
-- enforcement lives in code, not in RLS. Direct client writes from the
-- anon key are denied because no `for insert/update/delete` policy exists.
-- This single-write-path makes the publish-+-write transaction
-- straightforward; if we later need direct-client writes (e.g. Realtime
-- co-edit), revisit by adding explicit RLS write policies.
```

`page_id` as `text` wins over `(org_id, slug)` composite because:
- Global pages get the same key shape as org-scoped (`{slug}` vs `{orgId}/{slug}`) — one URL row helper, not two.
- Foreign keys from other tables (e.g., a future `page_drafts`) reference one column.
- The `check` constraint enforces the namespacing invariant at the DB layer.

## Edit chrome — overlay, not slot swap

The editor wraps each block in an absolutely-positioned overlay container; the live block render is unchanged. This lets the kit render identically in `live` (server-rendered marketing page) and `edit` (admin route) without forking components.

```tsx
// Sketch — actual implementation in packages/ui/src/canvas/Canvas.tsx
function CanvasItem({ block, def, mode }) {
  const Render = def.render;
  if (mode !== "edit") return <Render props={block.props} />;
  return (
    // `group` enables the ring's hover variant on the absolutely-positioned
    // overlay below — the ring darkens when the block container is hovered.
    <div className="group relative" data-block-id={block.id}>
      <Render props={block.props} />
      <div className="absolute inset-0 pointer-events-none ring-2 ring-primary/40 group-hover:ring-primary" />
      <BlockChrome blockId={block.id} />
    </div>
  );
}
```

`<Editable>` is similar — in `live`/`preview` it returns the primitive (e.g. `<span>{value}</span>`); in `edit` it returns the same primitive wrapped in an overlay that captures click → opens an inline form bound to the path.

## Tailwind v4 + DaisyUI 5 sharing

Marketing already uses `@tailwindcss/vite` + DaisyUI 5 with a `@plugin "daisyui/theme"` block (oklch colors). The kit currently has `--playaos-color-*` hex tokens in `tokens.css` — separate, divergent. We unify on the marketing oklch theme: the kit becomes the source of truth.

**The shape:**

| Layer | Owns |
|---|---|
| `@playaos/ui-kit/tokens.css` | A single uncompiled `@theme { ... }` block with the canonical token set (oklch colors, radii, motion). Plus a single `@plugin "daisyui/theme" { ... }` block named `blackrock`. |
| Each app (`apps/marketing`, `apps/portal`, `apps/platform`) | Imports `@playaos/ui-kit/tokens.css` from its own `global.css`. Registers DaisyUI itself via `@plugin "daisyui"` — DaisyUI ships per-app, not per-kit, to avoid double-registration. Runs its own Tailwind build (per-app tree-shaking). |

**Why hybrid (not "kit ships compiled CSS"):**
- Compiled CSS would force every app to ship the kit's full theme even if it only uses 5 components — kills tree-shaking.
- Compiled CSS pins kit + consumer Tailwind versions together; the hybrid lets each app upgrade independently.

**Why hybrid (not "shared preset"):**
- Tailwind v4 doesn't support v3-style `presets` arrays. The supported shape is a CSS `@theme` block — which is just a file that gets imported. So the "preset" path collapses to "shared CSS file" anyway.

**Migration**: drop `packages/ui-kit/src/tokens.css` (hex). Add `packages/ui-kit/tokens.css` (oklch + DaisyUI theme). Update the kit's `package.json` `exports` to surface `./tokens.css`. Each app imports it.

## Publish flow

```text
[Editor "Publish" button]
        │
        │  POST /api/v1/pages/:pageId/publish
        ▼
[Server route]──────────────► [Vercel Deploy Hook URL] ── { job: { id, state, createdAt } }
        │  (uses VERCEL_DEPLOY_HOOK_PUBLISH_URL env var; URL never leaves server)
        │
        │  Returns: { deploymentId: <job.id>, status: "queued" }
        ▼
[Editor polls GET /api/v1/pages/:pageId/publish/:deploymentId/status every 2s]
        │
        │  Server proxies Vercel REST GET /v6/deployments/:id (using VERCEL_API_TOKEN)
        ▼
[UI shows: "Publishing..." → "Live" / "Failed"]
```

**`deploymentId` correlation.** Vercel's deploy hook is *not* fire-and-forget — its response body is `{ job: { id, state, createdAt } }` where `job.id` is the same identifier the REST API uses (`GET /v6/deployments/:id`). The server route returns that ID directly to the editor; no out-of-band correlation (timestamp matching, project enumeration) is needed.

**Rationale (per Vercel research)**:
- Deploy hook URL is a sensitive secret — server-side only, never client.
- Vercel auto-cancels prior builds for the same hook → idempotency for free.
- Polling (~2s) is the simplest status flow for MVP. Webhooks can layer later for instant "live" signals; not blocking for v1.
- For pure Next.js content (no Astro), `revalidatePath()` would beat a deploy. But marketing is Astro static — full deploy is the only path. For org-scoped portal pages later, switch to ISR + on-demand revalidation.

## What we considered and rejected

- **Plate.js / Slate as the editor engine.** Wrong tool for this scope. Plate excels at rich text inside a single document; we want shallow blocks with deep prop edits. The block layer would fight the slate document model.
- **Sanity Studio embedded.** Sanity solves real-time collab + studio chrome perfectly, but bundles ~1 MB and pulls a hosted backend. Out of scope for v1; unifies poorly with our portal auth.
- **Per-mutation patches sent immediately to the server.** Real-time collab is out of scope. Coalescing patches client-side and writing the whole `blocks` jsonb on a debounce is one round-trip per session, vs N per keystroke. We can switch later without breaking the public hook surface (the dispatch contract stays the same; only the upstream serialization changes).
- **Composite `(org_id, slug)` primary key.** Forces every consumer of `page_blocks` to know about the namespacing split. The `text` PK + check constraint is simpler.
- **Drag-and-drop for reordering.** Up/down arrow buttons are sufficient for MVP and cost zero extra deps; DnD libs (dnd-kit) ship behind a touchscreen+keyboard accessibility cost we don't want to take in spike scope.

## Consequences

### Good

- One source of truth for design tokens. Brand changes flow from `tokens.css` outward; the marketing/portal divergence ends here.
- The block contract is unopinionated about state management — `EditModeProvider` is a thin wrapper over `useReducer` + debounce, easy to test, easy to swap for a real-time backend later if we want.
- The DB shape is one row per page, no migration churn when we add block kinds (kinds live in code, not in the DB). Schema is stable; only `blocks` jsonb evolves.
- Editor UI lives at `app.playaos.app/marketing/pages/[pageId]/edit` — uses existing Clerk auth, no new auth surface.

### Bad

- We own a small JSON schema validator for `blocks` — bad block shapes would otherwise crash render. Ships in PLA-439 (the kit primitives) as a Zod schema per `BlockDef`.
- Tailwind v4 + DaisyUI 5 are still relatively young; if upstream changes the `@theme` directive surface, we'd revisit the sharing strategy. Mitigated by pinning versions across all apps.
- Per-block patches are coalesced on a debounce — if the user closes the tab during the debounce window, the last edits are lost. Acceptable for MVP; a beforeunload save can ship if it bites.
- No realtime collab. Two admins editing the same page get last-write-wins. Likely fine at our scale; flag if it bites.

## Out of scope

- DnD reordering — up/down arrows in MVP.
- Versioning / drafts — overwrite-on-publish in MVP.
- Media library — `image` block accepts a URL only (Supabase Storage upload UX layered later).
- Realtime collab — single-editor optimistic UI only.
- Webhook-driven deploy status — polling in MVP, webhooks layer later if status latency is felt.
- A new block-canvas package (`@playaos/blocks` etc.) — primitives ship inside `@playaos/ui` first; we'll split if it grows >30 LOC of registry surface.

## Implementation tracking

Children of PLA-436, all gated on this ADR:

- **PLA-438** — `page_blocks` migration + RLS
- **PLA-439** — kit primitives (`Canvas`, `BlockRegistry`, `Editable`, `EditModeProvider`)
- **PLA-440** — first three blocks (Hero, FeatureGrid, CTA)
- **PLA-441** — wire marketing site (`@astrojs/react` + Canvas on `pricing.astro`)
- **PLA-442** — editor surface (`/marketing/pages/[pageId]/edit` + Publish)

Each child PR may surface gaps in this ADR — when that happens, amend the ADR in the same PR rather than ignoring the conflict.
