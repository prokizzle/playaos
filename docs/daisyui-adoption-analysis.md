# DaisyUI Adoption — RESOLVED (all-in on DaisyUI 5)

**Status:** ✅ Resolved as of 2026-06-26. The monorepo is **all-in on DaisyUI 5**. This doc previously described a "half DaisyUI, half shadcn" split — that state no longer exists (it predated the portal extraction + theming).

## Current reality (audited 2026-06-26)

A per-app inventory (root, `apps/{portal,platform,auth,status}`, `packages/ui-kit`/`ui-default`/`ui`) found:

- **DaisyUI 5 installed + themed** everywhere via `@plugin "daisyui"` + `@plugin "daisyui/theme"` (`blackrock` / `blackrock-dark`) with DaisyUI semantic tokens (`--color-base-100`, `--color-primary`, …).
- **No shadcn token system** (`--background`/`--foreground`/`--muted`/`--destructive`/…) defined anywhere.
- **No shadcn/radix deps** — zero `@radix-ui/*`, zero `class-variance-authority`. Only `clsx` + `tailwind-merge` for class merging.
- **`@playaos/ui-kit` is the DaisyUI-based component layer** (~300 imports across portal + platform). All 17 primitives use DaisyUI classes. Dialogs use native `<dialog>` + `.modal`, not radix.
- `apps/auth` + `apps/status` are 100% DaisyUI-native reference implementations.

## What was cleaned up (this resolution)

- **Bumped** `daisyui` `5.5.23 → 5.6.0` monorepo-wide.
- **Deleted dead root code** orphaned by the portal extraction: `src/components/ui/*` (7 re-exports from `@playa-os/portal-ui`), `src/components/catalyst/*` (9 legacy Daisy files using the removed-in-Daisy-5 `form-control`), and the dead `src/components/notification-toast-listener.tsx`.

## Known follow-up (out of scope here)

- **`sonner` toast lib** is still used: live in root (`src/app/(app)/layout.tsx` `<Toaster>`) and as a phantom dep in `apps/portal/src/app/member/checklist/checklist.tsx` (imported but not declared in portal's `package.json`). Orthogonal to DaisyUI; a future task can standardize portal on `@playa-os/portal-ui`'s DaisyUI `ToastProvider` and decide root's toast strategy.

## Policy

New code uses DaisyUI classes + `@playaos/ui-kit` primitives. Do **not** reintroduce a shadcn-style token system, `@radix-ui/*`, or `class-variance-authority`.
