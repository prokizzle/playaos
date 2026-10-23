# PlayaOS UI Kit Adoption — Phases 1, 3, 4

**Date:** 2026-06-03  
**Branch:** `nick/harden-auth-and-fix-refresh`  
**Author:** Nick Prokesch

---

## Background

The admin applications table was migrated to `@playaos/ui` `DataTable` (commit `8a02342`). This spec covers the next three phases of kit adoption across the admin portal and the future member portal.

**Package constraint (from the DataTable work):**  
- Use headless `@playaos/ui` components only — not `@playaos/ui-default` (DaisyUI baked in, clashes with the BRC Tailwind v4 palette).  
- `next.config.ts` already has `experimental.optimizePackageImports: ["@playaos/ui"]` — every new import from the barrel rides this workaround automatically.

---

## Phase 1 — Headless Primitives

Replace scattered hand-rolled elements in the admin portal with headless kit primitives, styled to the court/cream palette via Tailwind className props.

### Primitives to adopt

| Kit export | Replaces | File(s) |
|---|---|---|
| `Badge` (tone, size, …rest) | `StatusBadge` hand-rolled span | `app/admin/applications/_components/StatusBadge.tsx` |
| `Card` (title, titleClassName, headerClassName, bodyClassName) | Local `Section()` wrapper | `app/admin/applications/[id]/page.tsx` |
| `PageHeader` (title, titleClassName, className) | Bare `<h1>` | `app/admin/applications/page.tsx` |
| `Button` (loading, variant, size, …rest) | Bare `<button>` in `SignOutButton` | `app/admin/_components/SignOutButton.tsx` |

### Explicit non-replacements

- **Local `Field` display helper** in `[id]/page.tsx` — the kit's `Field` is a form-input wrapper (`htmlFor` required, wraps `<input>`). The admin detail view uses `Field` for **read-only label+value display pairs**, which is a different semantic. The local helper stays; it could be renamed `DetailRow` for clarity in a later cleanup pass.
- **`errorView` in `app/auth/callback/page.tsx`** — `AlertTile` renders as either a `<button>` or `<a>` (no static block variant). Using it for a non-interactive error message would produce an invalid button with no click handler. Deferred until the kit adds a static tile variant or `asChild` covers a `<div>`.
- **Sign-in page card wrapper** — low-value replacement; the sign-in card is a single-use layout element, not a component.

### Styling approach

All three kit primitives (`Badge`, `Card`, `PageHeader`, `Button`) are fully headless — they render bare elements with no default className. Styling is applied by the consumer via the per-slot className props. The BRC court/cream palette tokens (`text-court`, `text-court/50`, `bg-white`, `border-court/15`, etc.) are used throughout. The `tone` and `variant` props are passthrough hints for potential future default-layer adoption.

### Acceptance criteria

- `npx tsc --noEmit` clean.
- `pnpm build` clean.
- Visual parity with current admin portal (same colors, same spacing).
- `"use client"` removed from `StatusBadge` (Badge renders a plain `<span>`, no hooks needed).

---

## Phase 3 — Admin Shell Layout

Replace the hand-rolled header + `AdminNav` sidebar with `AdminShellLayout` from `@playaos/ui`.

### Blocker: DaisyUI dependency

`AdminShellLayout` uses DaisyUI classes internally (`drawer`, `drawer-open`, `drawer-toggle`, `drawer-content`, `navbar`, `bg-base-200`, `menu`, `btn btn-outline`, `drawer-side`, `drawer-overlay`). Without the DaisyUI Tailwind plugin installed, the layout renders as unstyled HTML — the drawer toggle mechanism doesn't function.

**Decision required before implementation:**

| Option | Trade-off |
|---|---|
| **A. Install `daisyui` + configure** | Adds DaisyUI to Tailwind config. Must configure `daisyui.themes` to use BRC palette tokens (`--color-court` → DaisyUI `--p` etc.) to prevent DaisyUI's default palette from overriding BRC colors. Non-trivial mapping work. |
| **B. Skip `AdminShellLayout`, keep hand-rolled layout** | No DaisyUI, but no kit layout reuse. Phase 3 becomes just confirming current layout is sufficient for the portal MVP. |
| **C. Fork layout into BRC codebase** | Copy and adapt `AdminShellLayout` source with BRC Tailwind classes. Diverges from kit; maintenance burden. |

**Recommendation:** Option B (keep hand-rolled layout) for the admin MVP. Option A becomes necessary when Phase 4 lands — `MemberShellLayout` uses the same DaisyUI drawer pattern. Consolidate the DaisyUI install decision into Phase 4 planning.

### What can proceed in Phase 3 without DaisyUI

- Wire the existing `AdminNav` as `navSlot` (in case DaisyUI decision flips later — no code change needed, `navSlot` already accepts a `ReactNode`).
- Move `SignOutButton` to `sidebarFooter` slot (after DaisyUI is resolved).

---

## Phase 4 — Member Portal

New `/member/*` routes. No code exists today.

### PlayaOSProvider and publishable key

Member portal data hooks (`useMembers`, `useMember`, `useDues`, `useShifts`) require `PlayaOSProvider` mounted client-side. This uses `NEXT_PUBLIC_PLAYAOS_CLIENT_ID` and `NEXT_PUBLIC_PLAYAOS_ORG_SLUG`, which are **already in the bundle** via `app/sign-in/page.tsx`. Scoping `PlayaOSProvider` to `app/member/layout.tsx` does not worsen bundle exposure. The server-only `pk_live_*` key remains in `lib/playaos/client.ts` behind `server-only`.

### DaisyUI dependency (same as Phase 3)

`MemberShellLayout` uses the same DaisyUI drawer pattern as `AdminShellLayout`. The Phase 4 layout is blocked until DaisyUI is installed and configured. **Recommendation: resolve DaisyUI as the first task of Phase 4**, then build the shell.

### Deliverables

| Route | Component | Data source |
|---|---|---|
| `/member` → redirect `/member/dashboard` | — | — |
| `/member/layout.tsx` | `MemberShellLayout` + `PlayaOSProvider` | `getSession()` for profile name |
| `_components/MemberNav.tsx` | Custom nav (kit doesn't model member nav structure) | — |
| `_components/UserMenu.tsx` | User menu for navbar right slot | Session claims |
| `/member/dashboard` | `StatCard` (dues status, application status) | `useDues`, `useApplications` |
| `/member/profile` | `Card`, `Field` display + `useUpdateMember` form | `useMember` |
| `/member/applications` | `DataTable` or list view | `useApplications` |

### Assets needed

- BRC logo image (navbar + sidebar variants) for `MemberShellLayout`'s `navbarLogo` and `sidebarLogo` slots. Check `public/` for existing assets.

### Acceptance criteria

- `PlayaOSProvider` is scoped to `/member/layout.tsx` only (not root layout).
- No PlayaOS API calls from `/member/*` routes use the server-only client directly — all reads go through React Query hooks.
- Admin routes are unaffected (no provider in `/admin/layout.tsx`).
- `npx tsc --noEmit` and `pnpm build` clean.
