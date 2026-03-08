# Bundle Analysis — 2026-03-08

## Tooling note

`@next/bundle-analyzer` is **not compatible with Turbopack** (the default bundler in Next.js 15+). Running `ANALYZE=true pnpm build` prints a warning and generates no HTML report. The findings below were obtained by directly measuring `.next/static/chunks/` output and cross-referencing library signatures in the compiled files.

To run a proper webpack-based visual treemap in the future, pass `--webpack` to `next build`:

```bash
ANALYZE=true pnpm next build --webpack
```

Alternatively, use the new Turbopack-native analyzer (currently experimental):

```bash
pnpm next experimental-analyze
```

## Total bundle size

| Metric | Value |
|--------|-------|
| JS chunks (uncompressed) | 4.0 MB across 140 files |
| JS chunks (gzip estimate) | ~1.3 MB |
| CSS chunks (uncompressed) | ~24 kB |

> All routes are dynamically server-rendered (`ƒ`); no route-level First Load JS numbers are emitted by Turbopack in non-TTY mode.

## Top 5 largest JS chunks

| Rank | File hash | Raw | Gzip | Primary contents |
|------|-----------|-----|------|-----------------|
| 1 | `a1883a86d3c11eac.js` | 489 kB | 149 kB | `@cyntler/react-doc-viewer` + `pdfjs-dist` (inline PDF rendering) |
| 2 | `bd2467c39dec29de.js` | 359 kB | 112 kB | `@tiptap/react` + ProseMirror (rich-text editor) |
| 3 | `95c46515152b48f4.js` | 334 kB | 102 kB | `@sentry/nextjs` client SDK |
| 4 | `100e7ce2c425991e.js` | 197 kB | 62 kB | `react-dom` runtime |
| 5 | `776ced7a81887d28.js` | 181 kB | 45 kB | Next.js navigation + `zod` |

Combined top-5 raw: **1.56 MB** | gzip: **470 kB**

Notable just outside top 5:
- `e8c6e134284767e1.js` (104 kB) — `@clerk/nextjs` + `@tanstack/react-query` + `sonner` + `next-axiom`

## Key route context

Because Turbopack's build output omits per-route sizes in non-TTY environments, exact per-route First Load JS numbers are not available without a TTY build. Client-reference manifests reveal the following pages load the most client modules:

| Route | Largest contributing factor |
|-------|-----------------------------|
| `/apply` | Largest `_client-reference-manifest.js` (127 kB manifest) |
| `/member/summer-camp` | 86 kB manifest |
| `/admin/shifts` | 85 kB manifest |
| `/member/pay-dues` | 84 kB manifest |
| `/member/rideshare` | 83 kB manifest |
| `/member/dashboard` | 78 kB manifest |
| `/admin/dashboard` | in top 10 by manifest size |

> Manifest size correlates with number of client components on the page, not directly with JS payload.

## Notable findings

### 1. `@cyntler/react-doc-viewer` + `pdfjs-dist` — 489 kB raw (149 kB gzip)

The largest single chunk is entirely due to the PDF/document viewer. The component is used in exactly **one place**: `src/components/documents/document-viewer-dialog.tsx`. This is a modal dialog, making it an ideal candidate for `next/dynamic` with `ssr: false`. Lazy-loading this component would remove the entire 149 kB gzip chunk from the initial load of every page that imports it.

### 2. `@tiptap/react` + ProseMirror — 359 kB raw (112 kB gzip)

The rich-text editor is used only in `src/components/content-editor/rich-text-editor.tsx`, which itself is only imported by `src/app/(portal)/admin/content/emails/page.tsx` (the email template editor). This is a deep admin route. The full editor bundle is currently part of the shared chunk graph, meaning it may be loaded on non-editor pages. Wrapping the editor import in `next/dynamic({ ssr: false })` would defer it entirely.

### 3. `@sentry/nextjs` — 334 kB raw (102 kB gzip)

The Sentry browser SDK is large but unavoidable for error tracking. The `widenClientFileUpload: true` config uploads extra source maps for better stack traces but does not affect bundle size. Options to reduce impact: use Sentry's `tunnelRoute` (already configured), consider `@sentry/browser` tree-shaking, or evaluate whether all Sentry integrations (replay, profiling) are enabled in `instrumentation-client.ts`.

### 4. OneSignal — loaded via CDN script tag (not bundled)

Initial investigation suggested OneSignal was in the Sentry chunk, but it is actually loaded via an external CDN `<script>` tag in `src/components/onesignal-init.tsx`. No bundle impact.

### 5. No webpack-compatible treemap available

Until the project moves to `next build --webpack` for analysis runs, or the Turbopack experimental analyzer matures, chunk attribution must be done manually (as above).

## Recommendations

| Priority | Action | Est. saving |
|----------|--------|-------------|
| High | Wrap `DocumentViewerDialog` (`@cyntler/react-doc-viewer`) in `next/dynamic({ ssr: false })` | ~149 kB gzip off initial load for pages that include it |
| High | Wrap `RichTextEditor` (`@tiptap/react`) in `next/dynamic({ ssr: false })` | ~112 kB gzip off all non-editor routes |
| Medium | Audit Sentry client config in `instrumentation-client.ts`; disable unused integrations (Replay, Profiling) if not in use | ~20–40 kB gzip potential |
| Medium | Evaluate replacing `recharts` with a lighter charting alternative (e.g. `victory-native` or hand-rolled SVG) if chart usage is minimal | varies |
| Low | Run `ANALYZE=true pnpm next build --webpack` in a one-off webpack build to get a full interactive treemap for deeper attribution | — |
| Low | Audit `@aws-sdk/client-s3` and `@aws-sdk/client-bedrock-runtime` — AWS SDK v3 is modular but still ships client-side code if accidentally imported in client components | varies |

## Next steps

1. Convert `DocumentViewerDialog` to a dynamic import (highest ROI, single file change).
2. Convert `RichTextEditor` to a dynamic import.
3. Enable Turbopack experimental analyzer when stable for accurate per-route attribution.
4. Re-measure after lazy-loading changes with `pnpm next build --webpack` to confirm savings.
