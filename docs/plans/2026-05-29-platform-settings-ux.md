# Platform settings UX Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (TDD per task: failing test → run → implement → pass → commit).

**Goal:** Four platform-console improvements (PLA-672): (1) org-list Settings button, (2) graceful provision-client failure + error boundary, (3) real color picker for the branding color, (4) branding images uploaded to Supabase Storage instead of URL inputs.

**Architecture:** All in `apps/platform`. Branding image columns (`organizations.{logoUrl,heroUrl,authLogoUrl}`) become managed by upload/remove server actions writing to a new public `branding` Supabase Storage bucket (service-role client); the color (`organizations.authPrimaryColor`) gets a `react-colorful` picker; the main `updateBranding` action drops the URL fields. Provision-client stops throwing and surfaces the real error via `useActionState`, backed by an `error.tsx` boundary.

**Tech Stack:** Next.js (platform), `@playa-os/db` (Drizzle, `organizations` table), `@playa-os/portal-infra` storage (`uploadFile`/`getPublicUrl`/`deleteFile`, service-role), `react-colorful`, `@playaos/ui-kit`, Vitest, Biome, Supabase migration.

---

## Key facts (from investigation — trust these)
- **Branding form:** `apps/platform/src/app/orgs/[orgId]/settings/branding-form.tsx` (`"use client"`, raw DaisyUI markup, only ui-kit import is `Button`). Fields: `logoUrl` (url input), `heroUrl` (url), `authLogoUrl` (url), `authPrimaryColor` (text hex, placeholder `#ff0000`), `authLegalCopy` (textarea), `authShowPoweredBy` (checkbox). On submit calls `actions.updateBranding(...)` then `router.refresh()`.
- **Actions:** `apps/platform/src/app/orgs/[orgId]/settings/actions.ts` — `updateBranding(orgId, input: BrandingInput)` (lines ~105-142), Zod `hexColor` regex `/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/` (~44-47), `httpUrl` for URLs; wraps in `toResult()` which `revalidatePath('/orgs/${orgId}/settings')`. `BrandingInput` interface (~22-29). Actions passed to the form **bound** via `updateBranding.bind(null, orgId)` from `settings/page.tsx` (~71).
- **Data:** `apps/platform/src/app/orgs/[orgId]/settings/data.ts` — `updateOrgSettings(orgId, fields)` (~66-82) writes the `organizations` table; `logoUrl`/`heroUrl`/`authLogoUrl`/`authPrimaryColor`/`authLegalCopy` set as `fields.X ?? null`, `authShowPoweredBy` conditionally. `getOrgSettings` reads them. Uses privileged `db` from `@playa-os/db`.
- **Storage:** `@playa-os/portal-infra` exports `./storage` (`uploadFile(bucket,path,file,contentType)→{path}`, `getPublicUrl(bucket,path)`, `deleteFile(bucket,path)`, `extractStorageKey`) and `./supabase/server` (`createServiceClient` using `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`, `"server-only"`). `apps/platform` does NOT depend on it yet and has no service-role client. Buckets `photos`/`documents` exist (dashboard-created); **no `branding` bucket**. Bucket-creating migration precedent: `supabase/migrations/20260520005727_pla_488_document_signatures_anchor.sql` (`insert into storage.buckets ...`).
- **Provision-client:** `apps/platform/src/app/orgs/[orgId]/integrations/page.tsx:91-97` renders `<form action={provisionPortalOAuthClientFormAction.bind(null, org.id)}>`. The action (`integrations/actions.ts:68-74`) is `Promise<void>` and **throws** on failure; inner `provisionPortalOAuthClientForUser` (~22-59) catches all errors → returns `{ success:false, error:"provision_failed" }` (generic). Client helper `apps/platform/src/lib/auth-admin-client.ts:25-52` (`provisionOAuthClient`) throws `"AUTH_ADMIN_API_TOKEN is required"` if env unset. **No `error.tsx` anywhere in `apps/platform/src`** → thrown action = "page could not load".
- **Org cards:** dashboard `apps/platform/src/app/page.tsx:67-95` already has the Settings button pattern: `<Button asChild variant="ghost" size="sm"><Link href={/orgs/${org.id}/settings}><Settings className="h-4 w-4"/>Settings</Link></Button>` (lucide `Settings`). Org-LIST `apps/platform/src/app/orgs/page.tsx:32-46` renders cards with only an "Open portal →" header action; no Settings link, no shared `OrgCard` component (duplicated markup).
- **CI parity:** root `pnpm test` (root vitest aliases `@`→root src; platform `@/lib/*` modules imported by root-run tests need an alias entry in root `vitest.config.ts` — but existing platform tests already run, so mirror their import style). `tsc --noEmit` typechecks tests. Build the platform app before finishing.

---

## Task 1: Settings button on the org-list cards

**File:** `apps/platform/src/app/orgs/page.tsx` (modify).
- Add `Settings` to the existing `lucide-react` import (add the import if none — dashboard imports `{ ExternalLink, Plus, Settings }`).
- In the card `actions` slot, add a ghost Settings button BEFORE the existing "Open portal →" button, matching the dashboard pattern: `<Button asChild variant="ghost" size="sm"><Link href={`/orgs/${org.id}/settings`}><Settings className="h-4 w-4" />Settings</Link></Button>`. Use `next/link` `Link` (already imported). Keep "Open portal →".
- No unit test (static server-component JSX); verify via `pnpm --filter @playa-os/platform run build`.
- Commit: `feat(platform): settings button on org-list cards`.

## Task 2: Provision-client — graceful failure + error boundary

**Files:** `integrations/actions.ts` (modify), new `integrations/provision-client-button.tsx` (`"use client"`), `integrations/page.tsx` (modify), new `apps/platform/src/app/error.tsx`, tests.

1. **Surface the real error.** In `provisionPortalOAuthClientForUser` (actions.ts ~22-59), change the catch to return the actual message instead of the opaque `"provision_failed"`: `catch (err) { return { success: false, error: err instanceof Error ? err.message : "Provisioning failed" }; }`. (These are config/HTTP errors safe to show a platform super_admin; no secrets are in the messages — `auth-admin-client.ts` throws `"AUTH_ADMIN_API_TOKEN is required"` etc. Do NOT log/return token VALUES.)
2. **Stop throwing — useActionState shape.** Replace `provisionPortalOAuthClientFormAction(orgId, _formData): Promise<void>` with a state-returning action suitable for `useActionState`:
   ```ts
   export interface ProvisionState { ok: boolean; error?: string }
   export async function provisionPortalOAuthClientFormAction(orgId: string, _prev: ProvisionState, _formData: FormData): Promise<ProvisionState> {
     const user = await requirePlatformUser(); // NEXT_REDIRECT propagates (no try/catch around it)
     const result = await provisionPortalOAuthClientForUser(orgId, user.id);
     return result.success ? { ok: true } : { ok: false, error: result.error };
   }
   ```
   (Bound as `provisionPortalOAuthClientFormAction.bind(null, org.id)` → `(prev, formData)` for `useActionState`.)
3. **Client button** `provision-client-button.tsx` (`"use client"`): props `{ action: (prev: ProvisionState, fd: FormData) => Promise<ProvisionState> }`. Uses `useActionState(action, { ok: false })` (third tuple element `isPending` for pending). Renders the submit `<Button type="submit">` (pending → "Provisioning…", disabled), an error alert when `state.error` (DaisyUI `alert alert-error`), and a success note when `state.ok`. On success it can call `router.refresh()` in an effect so the page reflects the new client.
4. **Wire** `integrations/page.tsx`: replace the inline `<form action={...}>` provision control with `<ProvisionClientButton action={provisionPortalOAuthClientFormAction.bind(null, org.id)} />`.
5. **Error boundary** `apps/platform/src/app/error.tsx` (`"use client"`): standard Next error component `({ error, reset }: { error: Error & { digest?: string }; reset: () => void })` rendering a friendly message + a "Try again" button (`onClick={reset}`) + a link back to `/orgs`. Use `@playaos/ui-kit` `Button`/`Card` + DaisyUI. Do NOT render `error.message` raw if it could contain internals — show a generic line plus `error.digest` for support. (Safety net for any OTHER thrown action.)
6. **Tests:** (a) `actions.test.ts` — `provisionPortalOAuthClientFormAction` returns `{ ok:false, error:<message> }` when the inner helper fails (mock `provisionOAuthClient`/`auth-admin-client` to throw `"AUTH_ADMIN_API_TOKEN is required"`), and `{ ok:true }` on success. Mock `requirePlatformUser`/`requireOrgAccess` per the platform test pattern. (b) `provision-client-button.test.tsx` (jsdom) — renders the error alert when the action resolves `{ok:false,error}`; shows pending label; mock the action prop with `vi.fn()`.
- Commit: `fix(platform): graceful provision-client failure + error boundary`.

## Task 3: Color picker for the branding color

**Files:** `apps/platform/package.json` (add `react-colorful`), new `settings/color-picker.tsx` (`"use client"`) + test, `settings/branding-form.tsx` (modify).
- Add `react-colorful` (lightweight, no deps) to `apps/platform/package.json` dependencies; run `pnpm install`.
- `color-picker.tsx`: a controlled `ColorPicker({ value, onChange, id })` client component. Shows a swatch button (background = current value) + the hex string; clicking toggles a popover containing react-colorful's `<HexColorPicker color={value} onChange={onChange} />` and `<HexColorInput color={value} onChange={onChange} prefixed />` (type or pick). Close on outside click / Escape. Style with DaisyUI/Tailwind; the swatch handles empty/invalid value gracefully (fallback border, no background). Keep `value` a hex string like `#ff0000` so the existing server-side `hexColor` Zod validation still applies.
- Wire into `branding-form.tsx`: replace the `authPrimaryColor` `<input type="text">` (lines ~113-121) with `<ColorPicker value={authPrimaryColor} onChange={setAuthPrimaryColor} id="auth-primary-color" />`, keeping the `fieldset-legend` label. Submit behavior unchanged.
- **Test** `color-picker.test.tsx` (jsdom): renders the swatch with the current value; opening shows the picker; typing a hex in the input calls `onChange` with the new value; invalid/empty value doesn't crash.
- Commit: `feat(platform): color picker for branding color`.

## Task 4: Branding image uploads → Supabase Storage

**Files:** new migration `supabase/migrations/<ts>_pla_672_branding_bucket.sql`; `apps/platform/package.json` (add `@playa-os/portal-infra` workspace dep) + `apps/platform/next.config.*` (transpilePackages if needed); `settings/actions.ts` + `settings/data.ts` (modify); `settings/branding-form.tsx` (modify) + new `settings/branding-image-field.tsx` (`"use client"`); `settings/page.tsx` (pass new actions); tests.

1. **Migration** — create a public `branding` bucket (mirror the doc-signatures migration's `insert into storage.buckets`):
   ```sql
   insert into storage.buckets (id, name, public)
   values ('branding', 'branding', true)
   on conflict (id) do nothing;
   ```
   (Public bucket → `getPublicUrl` publicly readable for serving logos on auth/portal. Service-role uploads bypass RLS, so no extra object policies needed. Use `supabase migration new pla_672_branding_bucket` for the timestamped filename, or create the file directly with a sortable `YYYYMMDDHHMMSS_` prefix matching siblings.)
2. **Platform storage access** — add `"@playa-os/portal-infra": "workspace:*"` to `apps/platform/package.json`; `pnpm install`. If `apps/platform/next.config.*` lists other `@playa-os/*`/`@playaos/*` in `transpilePackages`, add `@playa-os/portal-infra`. Verify the platform build resolves it (Task 5).
3. **Partial-update data fn** — in `data.ts`, make branding-column updates partial so upload actions don't clobber other columns and `updateBranding` doesn't clobber image URLs. Either: change `updateOrgSettings` to only `set` keys that are `!== undefined` (conditional spread per field, like `authShowPoweredBy` already does), OR add a focused `updateOrgBrandingImage(orgId, column, url|null)`. Prefer the conditional-spread refactor of `updateOrgSettings` so callers pass only what they change. Ensure `getOrgSettings` still returns all columns.
4. **Upload/remove actions** in `actions.ts`:
   ```ts
   const BRANDING_BUCKET = "branding";
   const IMAGE_KINDS = { logo: "logoUrl", hero: "heroUrl", authLogo: "authLogoUrl" } as const;
   type ImageKind = keyof typeof IMAGE_KINDS;
   ```
   - `uploadBrandingImage(orgId, kind: ImageKind, formData: FormData): Promise<Result<{ url: string }>>` — authorize (mirror `updateBranding`'s `requireOrgAccess`/auth), read `formData.get("file")` as a `File`, validate it's an image (`file.type.startsWith("image/")`) and within a size cap (≤ 5 MB) — else result error. Build path `${orgId}/${kind}-${Date.now()}.<ext-from-mime>`. `await uploadFile(BRANDING_BUCKET, path, file, file.type)`; `const url = getPublicUrl(BRANDING_BUCKET, path)`; `updateOrgSettings(orgId, { [IMAGE_KINDS[kind]]: url })`; revalidate; return `{ url }`.
   - `removeBrandingImage(orgId, kind: ImageKind): Promise<Result>` — authorize; `updateOrgSettings(orgId, { [IMAGE_KINDS[kind]]: null })`; revalidate. (Optional best-effort `deleteFile` of the old object via `extractStorageKey`, `.catch`-guarded so a storage miss doesn't fail the action.)
   - Drop `logoUrl`/`heroUrl`/`authLogoUrl` from `BrandingInput` + the `updateBranding` write (it now only updates color/legalCopy/toggle). Keep the `httpUrl` schema only if still referenced elsewhere.
5. **UI** — new `branding-image-field.tsx` (`"use client"`): props `{ label, kind, currentUrl, uploadAction, removeAction }` (actions = bound server actions). Renders the label, a preview (`<img>` of `currentUrl` or a "No image" placeholder), and a hidden `<input type="file" accept="image/*">` triggered by a "Choose file"/"Replace" `Button`; on file-select, build `FormData`, call `uploadAction(formData)` inside `useTransition`, show uploading state + error; on success `router.refresh()`. A "Remove" `Button` (when `currentUrl`) calls `removeAction()`.
   - In `branding-form.tsx`, replace the three URL `<input type="url">` blocks with `<BrandingImageField .../>` for logo/hero/authLogo. Remove their `useState`/submit handling (no longer part of `updateBranding`).
   - In `settings/page.tsx`, pass the new bound actions (`uploadBrandingImage.bind(null, orgId, kind)` per kind, `removeBrandingImage.bind(null, orgId, kind)`) alongside `updateBranding`.
6. **Tests:**
   - `actions.test.ts` — `uploadBrandingImage` happy path (mock `@playa-os/portal-infra/storage` `uploadFile`+`getPublicUrl`, mock db update) asserts upload to `branding`, derived URL, right column written, returns `{ url }`; rejects a non-image / oversize file; unauthorized → error/null per pattern. `removeBrandingImage` nulls the column.
   - `branding-image-field.test.tsx` (jsdom) — renders preview when `currentUrl` set; placeholder when null; selecting a file calls `uploadAction` with a FormData containing the file; Remove calls `removeAction`. Mock actions with `vi.fn()`.
   - Mock `@playa-os/portal-infra/storage` in the actions test (it's `"server-only"`).
- Commit: `feat(platform): upload branding images to Supabase Storage`.

## Task 5: Verification gate
- Lint: `npx biome check apps/platform/src` → 0 errors.
- Tests (CI parity, root vitest): `pnpm exec vitest run "apps/platform/src/app/orgs/[orgId]/settings" "apps/platform/src/app/orgs/[orgId]/integrations"` (+ any new dirs).
- Typecheck: `pnpm build:packages && pnpm --filter @playa-os/platform exec tsc --noEmit`.
- **Build (required — Turbopack/RSC strictness, new dep transpile):** `pnpm --filter @playa-os/platform run build`. Confirm `error.tsx`, the branding upload path, and the color picker compile; no client/server boundary violations (portal-infra storage is server-only — imported only in `actions.ts`, never client components).
- Commit any formatting fix.

## Self-review
- (1) org-list settings button: T1. (2) provision-client not crashing + real error: T2. (3) color picker not hex string: T3. (4) branding images uploaded to storage not URLs: T4 (+ migration bucket). Verify: T5.
- Env note for the PR body: branding uploads need `SUPABASE_SERVICE_ROLE_KEY` + `NEXT_PUBLIC_SUPABASE_URL` in `playa-os-platform`; provision-client needs `AUTH_ADMIN_API_TOKEN` (identical across platform & auth) + `SUPABASE_SECRET_KEY` on auth.
