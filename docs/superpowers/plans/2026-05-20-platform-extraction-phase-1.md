# Platform Extraction Phase 1 — `(platform)` → `apps/platform/` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `/linear-superpowers subagent-driven-development` (recommended) or `/linear-superpowers executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every task must include Dependencies, Verification, Approval Gate, and Linear Sync instructions.

**Goal:** Move the working Next.js `(platform)` route group from `src/app/(app)/(platform)/` to `apps/platform/src/app/` so `app.playaos.app` (already wired to the `playa-os-platform` Vercel project) serves the real org-creation wizard + dashboard instead of TODO stubs. Unblocks user onboarding which has been blocked since `apps/platform/` was scaffolded but never finished.

**Architecture:** Three independent Next.js apps in the monorepo — `apps/platform/` for the platform console (this phase), `apps/portal/` for camp portals (Phase 2, separate plan), root `src/` continues to serve the portal in the interim. Shared cross-app code that both platform and portal need (CASL abilities/presets, drizzle-zod insert schemas) gets extracted into workspace packages (`@playa-os/casl` new; `@playa-os/db` expanded) so neither app duplicates source. Root `src/lib/casl/` becomes a thin re-export shim for existing callers; deletion of the `(platform)` route group from root `src/` is deferred until the apps/platform deploy proves stable (Phase 1 follow-up commit).

**Tech Stack:** Next.js 16, pnpm workspaces, Clerk 7, Drizzle ORM, CASL ability builder, Zod v4 (via `zod/v4` subpath), Vercel deployment, drizzle-zod for schema-derived validators.

**Out of scope for Phase 1 — separate plans needed:**
- Phase 2: Move `(portal)` route group → `apps/portal/`
- Phase 3: Migrate `apps/marketing/` → root `src/`
- Deleting `(platform)` from root `src/` after burn-in (small follow-up commit, not a plan)
- Refactoring platform actions to consume `@playaos/api-client` instead of direct Drizzle (the original `apps/platform/` TODO direction — judged out of scope; the working code uses direct Drizzle and parity ports faster than a rewrite)

---

## File Structure

### New workspace package: `packages/casl/`

| File | Purpose |
|------|---------|
| `package.json` | Workspace package manifest; deps: `@casl/ability`, `@playa-os/db` |
| `tsconfig.json` | Extends `packages/tsconfig.base.json` |
| `src/abilities.ts` | `AppAbility`, `OrgFeature`, `OrgSubject`, `OrgAction` types (verbatim from root) |
| `src/presets.ts` | `OrgPreset` enum, `buildPresetFeatures`, `DEFAULT_ROLE_ABILITIES` (verbatim) |
| `src/build-ability.ts` | `buildOrgAbility` — runtime ability construction (verbatim) |
| `src/seed-org-abilities.ts` | `seedOrgAbilities(orgId)` — DB write, imports `@playa-os/db` |
| `src/features.ts` | `isFeatureEnabled`, `requireFeatureFromOrg` — depends on `ForbiddenError` (re-exported from `@playa-os/auth`) |
| `src/index.ts` | Re-exports public surface |

### Expanded: `packages/db/`

| File | Purpose |
|------|---------|
| `src/schemas/organizations.ts` (new) | `insertOrgSchema`, `selectOrgSchema` via `drizzle-zod` |
| `src/schemas/profiles.ts` (new) | `insertProfileSchema`, `selectProfileSchema` |
| `src/schemas/index.ts` (new) | Re-exports |
| `package.json` (modify) | Add `drizzle-zod` to deps, add `./schemas` to exports |
| `src/index.ts` (modify) | Re-export from `./schemas` |

### `apps/platform/` additions

| File | Purpose |
|------|---------|
| `src/lib/utils.ts` (new) | `cn()` helper (clsx + tailwind-merge) |
| `src/app/orgs/new/page.tsx` (replace stub) | 3-step wizard (preset → name/slug → invites) |
| `src/app/orgs/new/actions.ts` (new) | `createOrg` server action |
| `src/app/orgs/new/actions.test.ts` (new) | Existing tests, ported |
| `src/app/orgs/new/step-indicator.tsx` (new) | Step pill component |
| `src/app/orgs/new/step-indicator.test.tsx` (new) | Existing test, ported |
| `src/app/orgs/page.tsx` (replace stub) | Org list — `db.query.organizations.findMany` by `ownerClerkUserId` |
| `src/app/page.tsx` (replace stub) | Dashboard — same query, card layout |
| `package.json` (modify) | Add `@casl/ability`, `@playa-os/casl`, `@playa-os/db`, `drizzle-orm`, `drizzle-zod`, `zod`, `lucide-react`, `clsx`, `tailwind-merge` |
| `next.config.ts` (modify) | Add new workspace packages to `transpilePackages` |

### Root `src/` — minimal touches in Phase 1

| File | Change |
|------|--------|
| `src/lib/casl/abilities.ts` | Replace body with `export * from "@playa-os/casl"` (re-export shim) |
| `src/lib/casl/presets.ts` | Replace body with re-export shim |
| `src/lib/casl/build-ability.ts` | Replace body with re-export shim |
| `src/lib/casl/features.ts` | Replace body with re-export shim |
| `src/lib/casl/seed-org-abilities.ts` | Replace body with re-export shim |
| `src/lib/drizzle/schemas/organizations.ts` | Replace body with `export * from "@playa-os/db/schemas"` |
| `src/lib/drizzle/schemas/profiles.ts` | Replace body with re-export shim |
| `package.json` (modify) | Add `@playa-os/casl` workspace dep |
| `(platform)` route group | UNCHANGED — stays as backup until Phase 1 follow-up cleanup commit |

### Vercel — no config changes

The `playa-os-platform` project already builds `apps/platform/` and is bound to `app.playaos.app`. On next push to main, it'll deploy the new code automatically. No domain transfers, no project edits.

---

## Pre-flight

### Task 0: Create feature branch + worktree

**Files:** None — git operations

**Dependencies:** None — start from main

**Verification:** `git status` clean on new branch

**Approval Gate:** none

**Linear Sync:** Create Linear issue `[PLA-XXX] Platform extraction Phase 1 — move (platform) → apps/platform/` with this plan as body, sync to "In Progress" on branch creation.

- [ ] **Step 1: Confirm clean working tree on main**

```bash
cd "$(git rev-parse --show-toplevel)"
git status
git log --oneline -1
```

Expected: working tree clean, HEAD is `7bf06560` or later (post-#276 squash merge).

- [ ] **Step 2: Create worktree**

```bash
git fetch origin main
git worktree add -b nick/platform-extraction-phase-1 .worktrees/platform-phase-1 origin/main
cd .worktrees/platform-phase-1
```

- [ ] **Step 3: Verify worktree builds clean before any changes**

```bash
pnpm install
pnpm --filter @playa-os/platform-app run build
```

Expected: stub build passes (it's currently the broken-but-buildable state).

---

## Task 1: Create `@playa-os/casl` workspace package — scaffolding

**Files:**
- Create: `packages/casl/package.json`
- Create: `packages/casl/tsconfig.json`
- Create: `packages/casl/src/index.ts`

**Dependencies:** Task 0

**Verification:** `pnpm install` resolves the new workspace; `pnpm --filter @playa-os/casl typecheck` passes on the empty package.

**Approval Gate:** none

**Linear Sync:** Comment "Task 1 done at <SHA>: @playa-os/casl scaffold created and resolved by pnpm".

- [ ] **Step 1: Create directory + package.json**

```bash
mkdir -p packages/casl/src
```

Write `packages/casl/package.json`:

```json
{
  "name": "@playa-os/casl",
  "version": "0.1.0",
  "private": true,
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@casl/ability": "^6.7.3",
    "@playa-os/db": "workspace:*"
  },
  "devDependencies": {
    "@types/node": "^22.15.0",
    "typescript": "^5.9.3"
  }
}
```

(Confirm `@casl/ability` version by `cat package.json | grep @casl/ability` at repo root and matching.)

- [ ] **Step 2: tsconfig.json**

Write `packages/casl/tsconfig.json`:

```json
{
  "extends": "../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src"
  },
  "include": ["src/**/*"]
}
```

- [ ] **Step 3: Empty index.ts placeholder**

Write `packages/casl/src/index.ts`:

```ts
// @playa-os/casl — CASL ability builder + role/feature presets.
// Source-of-truth for org abilities, presets, and feature flags shared
// across apps/platform, apps/portal, and root src/ (transitionally).
export {};
```

- [ ] **Step 4: Install + verify**

```bash
pnpm install
pnpm --filter @playa-os/casl typecheck
```

Expected: both succeed; no TS errors.

- [ ] **Step 5: Commit**

```bash
git add packages/casl/
git commit -m "feat(casl): scaffold @playa-os/casl workspace package"
```

---

## Task 2: Move CASL source into `@playa-os/casl`

**Files:**
- Create: `packages/casl/src/{abilities,presets,build-ability,seed-org-abilities,features}.ts`
- Modify: `packages/casl/src/index.ts`

**Dependencies:** Task 1

**Verification:** `pnpm --filter @playa-os/casl typecheck` passes. Root src/ still builds (Task 3 fixes the re-exports).

**Approval Gate:** none

**Linear Sync:** Comment "Task 2 done at <SHA>: CASL source copied into @playa-os/casl with import paths rewritten".

- [ ] **Step 1: Copy source files verbatim**

```bash
cp src/lib/casl/abilities.ts packages/casl/src/abilities.ts
cp src/lib/casl/presets.ts packages/casl/src/presets.ts
cp src/lib/casl/build-ability.ts packages/casl/src/build-ability.ts
cp src/lib/casl/seed-org-abilities.ts packages/casl/src/seed-org-abilities.ts
cp src/lib/casl/features.ts packages/casl/src/features.ts
```

- [ ] **Step 2: Rewrite imports in seed-org-abilities.ts**

Edit `packages/casl/src/seed-org-abilities.ts` — replace:

```ts
import { db } from "@/lib/drizzle";
import { orgAbilities } from "@/lib/drizzle/schema/schema";
```

with:

```ts
import { db, orgAbilities } from "@playa-os/db";
```

- [ ] **Step 3: Rewrite imports in features.ts**

Edit `packages/casl/src/features.ts` — replace:

```ts
import { ForbiddenError } from "@/lib/errors/errors";
```

with:

```ts
import { ForbiddenError } from "@playa-os/auth";
```

Verify `ForbiddenError` is exported from `packages/auth/src/index.ts`. If it isn't — STOP and add it before continuing (open `packages/auth/src/errors.ts`, confirm `ForbiddenError` class exists; if not, copy the class from `src/lib/errors/errors.ts` first).

- [ ] **Step 4: Update index.ts to re-export everything**

Write `packages/casl/src/index.ts`:

```ts
export * from "./abilities";
export * from "./presets";
export * from "./build-ability";
export * from "./seed-org-abilities";
export * from "./features";
```

- [ ] **Step 5: Typecheck**

```bash
pnpm --filter @playa-os/casl typecheck
```

Expected: PASS. If it fails on `ForbiddenError` import, finish Step 3's diagnostic and retry.

- [ ] **Step 6: Commit**

```bash
git add packages/casl/
git commit -m "feat(casl): port CASL source into @playa-os/casl"
```

---

## Task 3: Re-export from root `src/lib/casl/` so existing callers keep working

**Files:**
- Modify: `src/lib/casl/abilities.ts` → shim
- Modify: `src/lib/casl/presets.ts` → shim
- Modify: `src/lib/casl/build-ability.ts` → shim
- Modify: `src/lib/casl/seed-org-abilities.ts` → shim
- Modify: `src/lib/casl/features.ts` → shim
- Modify: `package.json` (root) — add `@playa-os/casl` dep

**Dependencies:** Task 2

**Verification:** Root `tsc` passes; root build succeeds; all existing CASL tests in root still pass.

**Approval Gate:** none

**Linear Sync:** Comment "Task 3 done at <SHA>: root src/lib/casl/ converted to re-export shims; @playa-os/casl is now the source of truth".

- [ ] **Step 1: Add @playa-os/casl to root package.json dependencies**

Edit `package.json` (root), add to `dependencies`:

```json
"@playa-os/casl": "workspace:*",
```

Run:

```bash
pnpm install
```

- [ ] **Step 2: Replace each casl file body with a re-export**

For each of `src/lib/casl/{abilities,presets,build-ability,seed-org-abilities,features}.ts`:

```ts
// Re-export shim — source-of-truth is @playa-os/casl.
// Delete this file after all callers under src/ migrate to direct imports.
export * from "@playa-os/casl";
```

- [ ] **Step 3: Typecheck root**

```bash
pnpm exec tsc --noEmit
```

Expected: PASS.

- [ ] **Step 4: Run CASL tests in root**

```bash
pnpm test -- --run --pool=forks src/lib/casl/
```

Expected: all CASL tests pass (they import via `@/lib/casl/...` which now goes through the shim → `@playa-os/casl`).

- [ ] **Step 5: Run a broader test suite to catch consumer breakage**

```bash
pnpm test -- --run --pool=forks
```

Expected: PASS. If any tests fail with import errors, the shim isn't transparent — investigate before continuing.

- [ ] **Step 6: Commit**

```bash
git add package.json pnpm-lock.yaml src/lib/casl/
git commit -m "refactor(casl): src/lib/casl/ re-exports @playa-os/casl"
```

---

## Task 4: Add drizzle-zod helpers to `@playa-os/db`

**Files:**
- Create: `packages/db/src/schemas/organizations.ts`
- Create: `packages/db/src/schemas/profiles.ts`
- Create: `packages/db/src/schemas/index.ts`
- Modify: `packages/db/package.json` — add `drizzle-zod` dep + new `./schemas` export
- Modify: `packages/db/src/index.ts` — re-export `./schemas`

**Dependencies:** Task 0

**Verification:** `pnpm --filter @playa-os/db typecheck` passes; root `src/lib/drizzle/schemas/organizations.ts` will be shimmed in Task 5.

**Approval Gate:** none

**Linear Sync:** Comment "Task 4 done at <SHA>: drizzle-zod helpers moved to @playa-os/db".

- [ ] **Step 1: Confirm drizzle-zod version**

```bash
grep -r '"drizzle-zod"' package.json packages/*/package.json | head -5
```

Note the version used elsewhere. If absent in `packages/db/package.json`, add it (matching the root version).

- [ ] **Step 2: Write `packages/db/src/schemas/organizations.ts`**

```ts
import { createInsertSchema, createSelectSchema } from "drizzle-zod";

import { organizations } from "../schema/schema";

export const insertOrgSchema = createInsertSchema(organizations);
export const selectOrgSchema = createSelectSchema(organizations);
```

- [ ] **Step 3: Write `packages/db/src/schemas/profiles.ts`**

```ts
import { createInsertSchema, createSelectSchema } from "drizzle-zod";

import { profiles } from "../schema/schema";

export const insertProfileSchema = createInsertSchema(profiles);
export const selectProfileSchema = createSelectSchema(profiles);
```

- [ ] **Step 4: Write `packages/db/src/schemas/index.ts`**

```ts
export * from "./organizations";
export * from "./profiles";
```

- [ ] **Step 5: Export from `packages/db/src/index.ts`**

Append:

```ts
export * from "./schemas";
```

- [ ] **Step 6: Update `packages/db/package.json` exports map**

If the package has an `exports` field, add:

```json
"./schemas": "./src/schemas/index.ts"
```

(So consumers can import `@playa-os/db/schemas` directly if they want a narrower import path. Optional — the re-export from root index also works.)

- [ ] **Step 7: Typecheck**

```bash
pnpm install
pnpm --filter @playa-os/db typecheck
```

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add packages/db/
git commit -m "feat(db): expose drizzle-zod insert/select schemas (org + profile)"
```

---

## Task 5: Shim root `src/lib/drizzle/schemas/` to use `@playa-os/db`

**Files:**
- Modify: `src/lib/drizzle/schemas/organizations.ts` → shim
- Modify: `src/lib/drizzle/schemas/profiles.ts` → shim

**Dependencies:** Task 4

**Verification:** root typecheck + tests pass.

**Approval Gate:** none

**Linear Sync:** Comment "Task 5 done at <SHA>: root drizzle-zod schemas now re-export from @playa-os/db".

- [ ] **Step 1: Replace `src/lib/drizzle/schemas/organizations.ts` body**

```ts
// Re-export shim — source-of-truth is @playa-os/db/schemas.
export { insertOrgSchema, selectOrgSchema } from "@playa-os/db";
```

- [ ] **Step 2: Replace `src/lib/drizzle/schemas/profiles.ts` body**

```ts
// Re-export shim — source-of-truth is @playa-os/db/schemas.
export { insertProfileSchema, selectProfileSchema } from "@playa-os/db";
```

- [ ] **Step 3: Typecheck root**

```bash
pnpm exec tsc --noEmit
```

Expected: PASS.

- [ ] **Step 4: Run tests touching these schemas**

```bash
pnpm test -- --run --pool=forks src/app/\(app\)/\(platform\)/orgs/new/actions.test.ts
```

Expected: PASS — the existing test still validates against the same generated schema (now via shim).

- [ ] **Step 5: Commit**

```bash
git add src/lib/drizzle/schemas/
git commit -m "refactor(db): src/lib/drizzle/schemas re-exports @playa-os/db"
```

---

## Task 6: Add `apps/platform/` workspace deps

**Files:**
- Modify: `apps/platform/package.json`
- Modify: `apps/platform/next.config.ts` — `transpilePackages`

**Dependencies:** Tasks 2–5

**Verification:** `pnpm install` resolves; `pnpm --filter @playa-os/platform-app typecheck` passes on the existing stub code.

**Approval Gate:** none

**Linear Sync:** Comment "Task 6 done at <SHA>: apps/platform deps + transpile config updated for upcoming ports".

- [ ] **Step 1: Add deps to `apps/platform/package.json`**

Add to `dependencies`:

```json
"@casl/ability": "^6.7.3",
"@playa-os/casl": "workspace:*",
"@playa-os/db": "workspace:*",
"clsx": "^2.1.1",
"drizzle-orm": "<match root version>",
"drizzle-zod": "<match root version>",
"lucide-react": "<match root version>",
"tailwind-merge": "^2.5.5",
"zod": "<match root version>"
```

Confirm each version against root `package.json`:

```bash
grep -E '"(drizzle-orm|drizzle-zod|lucide-react|zod|clsx|tailwind-merge|@casl/ability)"' package.json
```

- [ ] **Step 2: Update `apps/platform/next.config.ts`**

Edit the `transpilePackages` array to include the new workspace packages:

```ts
transpilePackages: ["@playa-os/auth", "@playa-os/db", "@playa-os/shared", "@playa-os/casl", "@playaos/ui", "@playaos/ui-kit"],
```

- [ ] **Step 3: Install + typecheck**

```bash
pnpm install
pnpm --filter @playa-os/platform-app typecheck
```

Expected: PASS — apps/platform stub code still compiles.

- [ ] **Step 4: Commit**

```bash
git add apps/platform/package.json apps/platform/next.config.ts pnpm-lock.yaml
git commit -m "chore(platform): add workspace deps for incoming port"
```

---

## Task 7: Port `cn()` helper into `apps/platform/`

**Files:**
- Create: `apps/platform/src/lib/utils.ts`

**Dependencies:** Task 6

**Verification:** `apps/platform/src/lib/utils.ts` exists with `cn()`; typecheck passes.

**Approval Gate:** none

**Linear Sync:** Comment "Task 7 done at <SHA>".

- [ ] **Step 1: Write `apps/platform/src/lib/utils.ts`**

```ts
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
```

- [ ] **Step 2: Typecheck**

```bash
pnpm --filter @playa-os/platform-app typecheck
```

Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/platform/src/lib/utils.ts
git commit -m "feat(platform): port cn() helper"
```

---

## Task 8: Port `StepIndicator` component to `apps/platform/`

**Files:**
- Create: `apps/platform/src/app/orgs/new/step-indicator.tsx`
- Create: `apps/platform/src/app/orgs/new/step-indicator.test.tsx`

**Dependencies:** Task 7

**Verification:** typecheck PASS; the ported step-indicator test PASSES in the apps/platform context.

**Approval Gate:** none

**Linear Sync:** Comment "Task 8 done at <SHA>: step-indicator ported with test".

- [ ] **Step 1: Copy step-indicator.tsx**

```bash
cp 'src/app/(app)/(platform)/orgs/new/step-indicator.tsx' apps/platform/src/app/orgs/new/step-indicator.tsx
```

No import rewrites needed if root's path alias `@/lib/utils` resolves identically in apps/platform — verify by reading the file. The line `import { cn } from "@/lib/utils";` should now resolve to `apps/platform/src/lib/utils.ts` (Task 7).

- [ ] **Step 2: Copy step-indicator.test.tsx**

```bash
cp 'src/app/(app)/(platform)/orgs/new/step-indicator.test.tsx' apps/platform/src/app/orgs/new/step-indicator.test.tsx
```

- [ ] **Step 3: Typecheck**

```bash
pnpm --filter @playa-os/platform-app typecheck
```

Expected: PASS.

- [ ] **Step 4: Test (if apps/platform has vitest configured — otherwise defer to Task 13's smoke test)**

```bash
pnpm vitest --config apps/platform/vitest.config.ts run apps/platform/src/app/orgs/new/step-indicator.test.tsx
```

If `apps/platform/vitest.config.ts` doesn't exist yet, **skip this step** and add a TODO in Task 13.

- [ ] **Step 5: Commit**

```bash
git add apps/platform/src/app/orgs/new/
git commit -m "feat(platform): port step-indicator + test"
```

---

## Task 9: Port `createOrg` server action

**Files:**
- Create: `apps/platform/src/app/orgs/new/actions.ts`
- Create: `apps/platform/src/app/orgs/new/actions.test.ts`

**Dependencies:** Tasks 2 (casl), 4 (db schemas), 6 (deps)

**Verification:** typecheck PASS; the ported actions test PASSES.

**Approval Gate:** none — this is a verbatim port; behavior unchanged.

**Linear Sync:** Comment "Task 9 done at <SHA>: createOrg action ported".

- [ ] **Step 1: Copy source files**

```bash
cp 'src/app/(app)/(platform)/orgs/new/actions.ts' apps/platform/src/app/orgs/new/actions.ts
cp 'src/app/(app)/(platform)/orgs/new/actions.test.ts' apps/platform/src/app/orgs/new/actions.test.ts
```

- [ ] **Step 2: Rewrite imports in actions.ts**

Edit `apps/platform/src/app/orgs/new/actions.ts` — replace these import lines:

| Before | After |
|--------|-------|
| `import { PLANS } from "@/config/plans";` | `import { PLANS } from "@playa-os/db";` (PLANS re-exported from @playa-os/db/plans) |
| `import type { OrgPreset } from "@/lib/casl/presets";` | `import type { OrgPreset } from "@playa-os/casl";` |
| `import { buildPresetFeatures } from "@/lib/casl/presets";` | `import { buildPresetFeatures } from "@playa-os/casl";` |
| `import { seedOrgAbilities } from "@/lib/casl/seed-org-abilities";` | `import { seedOrgAbilities } from "@playa-os/casl";` |
| `import { db } from "@/lib/drizzle";` | `import { db } from "@playa-os/db";` |
| `import { organizations, profiles } from "@/lib/drizzle/schema/schema";` | `import { organizations, profiles } from "@playa-os/db";` |
| `import { insertOrgSchema } from "@/lib/drizzle/schemas/organizations";` | `import { insertOrgSchema } from "@playa-os/db";` |

Confirm by `grep -n "@/" apps/platform/src/app/orgs/new/actions.ts` — there should be zero `@/` imports remaining.

- [ ] **Step 3: Rewrite imports in actions.test.ts**

Apply the same import rewrites. Also check for vi.mock paths (e.g., `vi.mock("@/lib/drizzle")` → `vi.mock("@playa-os/db")`).

- [ ] **Step 4: Typecheck**

```bash
pnpm --filter @playa-os/platform-app typecheck
```

Expected: PASS. If it fails on a missing export, verify Tasks 2 + 4 added it correctly.

- [ ] **Step 5: Run the ported test**

If `apps/platform/vitest.config.ts` exists:

```bash
pnpm vitest --config apps/platform/vitest.config.ts run apps/platform/src/app/orgs/new/actions.test.ts
```

Otherwise add a TODO in Task 13. Don't skip — the test must run before this PR ships.

- [ ] **Step 6: Commit**

```bash
git add apps/platform/src/app/orgs/new/
git commit -m "feat(platform): port createOrg server action + test"
```

---

## Task 10: Port the 3-step wizard page

**Files:**
- Modify: `apps/platform/src/app/orgs/new/page.tsx` (replace stub)

**Dependencies:** Tasks 8 + 9

**Verification:** typecheck PASS; build passes; manually loadable via `pnpm --filter @playa-os/platform-app dev` and navigating to `/orgs/new` (will require Clerk auth — see Approval Gate).

**Approval Gate:** **pause for user verification.** This is the user-facing page that was broken. After local dev confirms the wizard renders all 3 steps, deploy a preview and have the user click through.

**Linear Sync:** Comment "Task 10 done at <SHA>: wizard ported; preview URL <URL>". After user approves preview, comment "Task 10 verified by user".

- [ ] **Step 1: Replace stub page.tsx**

```bash
cp 'src/app/(app)/(platform)/orgs/new/page.tsx' apps/platform/src/app/orgs/new/page.tsx
```

- [ ] **Step 2: Confirm no `@/` imports outside the local path alias**

```bash
grep -n "^import" apps/platform/src/app/orgs/new/page.tsx
```

The page should only import from `./actions`, `./step-indicator`, and `next/navigation` / `react`. No `@/` imports needed for the wizard page itself (presets are inlined).

- [ ] **Step 3: Typecheck**

```bash
pnpm --filter @playa-os/platform-app typecheck
```

Expected: PASS.

- [ ] **Step 4: Build**

```bash
pnpm --filter @playa-os/platform-app build
```

Expected: PASS. The wizard page should appear in the route list as `/orgs/new (ƒ)`.

- [ ] **Step 5: Local smoke test**

```bash
pnpm --filter @playa-os/platform-app dev
```

In another terminal, `curl -sI http://localhost:3001/orgs/new` (or whatever port apps/platform uses). Expect a 200 (signed-in) or 307/redirect (signed-out). NOT a 404, NOT a 500.

- [ ] **Step 6: Commit**

```bash
git add apps/platform/src/app/orgs/new/page.tsx
git commit -m "feat(platform): port 3-step org-creation wizard"
```

- [ ] **Step 7: Push branch and request preview deploy**

```bash
git push -u origin nick/platform-extraction-phase-1
```

Vercel will auto-deploy a preview. Comment the URL on the Linear issue and **pause for user confirmation** before continuing.

---

## Task 11: Port org list page

**Files:**
- Modify: `apps/platform/src/app/orgs/page.tsx` (replace stub)

**Dependencies:** Task 6 (deps)

**Verification:** typecheck + build pass. `/orgs` returns a 200 when signed-in and shows either the org list or "No organizations yet" zero state.

**Approval Gate:** none — the user-approved preview from Task 10 covers this transitively because successful org creation redirects to `<slug>.playaos.app/admin`. But verify locally that `/orgs` itself renders.

**Linear Sync:** Comment "Task 11 done at <SHA>".

- [ ] **Step 1: Copy + import rewrite**

```bash
cp 'src/app/(app)/(platform)/orgs/page.tsx' apps/platform/src/app/orgs/page.tsx
```

Apply same import rewrites as Task 9:

| Before | After |
|--------|-------|
| `import { db } from "@/lib/drizzle";` | `import { db } from "@playa-os/db";` |
| `import { organizations } from "@/lib/drizzle/schema/schema";` | `import { organizations } from "@playa-os/db";` |

- [ ] **Step 2: Typecheck + build**

```bash
pnpm --filter @playa-os/platform-app typecheck
pnpm --filter @playa-os/platform-app build
```

Both PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/platform/src/app/orgs/page.tsx
git commit -m "feat(platform): port org list page"
```

---

## Task 12: Port dashboard page

**Files:**
- Modify: `apps/platform/src/app/page.tsx` (replace stub)

**Dependencies:** Task 6

**Verification:** typecheck + build pass. `/` returns 200 with the dashboard (or zero state) when signed-in.

**Approval Gate:** none

**Linear Sync:** Comment "Task 12 done at <SHA>".

- [ ] **Step 1: Inspect root dashboard for parity**

```bash
cat 'src/app/(app)/(platform)/dashboard/page.tsx'
```

Note: root has `/dashboard` while apps/platform has `/` as the home. Decide based on what users actually hit — if `/dashboard` is the canonical home in root, copy that body into `apps/platform/src/app/page.tsx`.

- [ ] **Step 2: Copy with destination rename**

```bash
cp 'src/app/(app)/(platform)/dashboard/page.tsx' apps/platform/src/app/page.tsx
```

Apply same import rewrites as Task 9 (likely `db` + `organizations`).

- [ ] **Step 3: Verify route shape**

The component name + exports should still resolve. Default export is what matters. If the root version expected to be at `/dashboard`, internal links may say `/dashboard/...`. Audit for hard-coded routes:

```bash
grep -n 'href="/dashboard' apps/platform/src/app/page.tsx
```

If any are found, either decide to add a `/dashboard` route too (small additional task) or rewrite the hrefs to `/`.

- [ ] **Step 4: Typecheck + build**

Both must PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/platform/src/app/page.tsx
git commit -m "feat(platform): port dashboard"
```

---

## Task 13: Wire vitest config for apps/platform (if absent)

**Files:**
- Create or modify: `apps/platform/vitest.config.ts`
- Modify: `apps/platform/package.json` — add `test` script

**Dependencies:** Tasks 8 + 9

**Verification:** `pnpm --filter @playa-os/platform-app test -- --run` passes (or reports zero tests if test files weren't ported).

**Approval Gate:** none — config-only.

**Linear Sync:** Comment "Task 13 done at <SHA>: vitest configured for apps/platform".

- [ ] **Step 1: Check if vitest config already exists**

```bash
ls apps/platform/vitest.config.ts apps/platform/vitest.config.mts 2>/dev/null
```

If yes, skip to Step 4 to verify it runs.

- [ ] **Step 2: Write `apps/platform/vitest.config.ts`**

Mirror `apps/auth/vitest.config.ts` shape:

```ts
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: [],
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
```

Add `@vitejs/plugin-react`, `vitest`, `jsdom` to devDependencies in `apps/platform/package.json` if absent (match root versions).

- [ ] **Step 3: Add test script to package.json**

```json
"scripts": {
  ...
  "test": "vitest"
}
```

- [ ] **Step 4: Run**

```bash
pnpm install
pnpm --filter @playa-os/platform-app test -- --run
```

Expected: tests pass (or zero tests reported if none were ported). If failures, fix before continuing.

- [ ] **Step 5: Commit**

```bash
git add apps/platform/vitest.config.ts apps/platform/package.json pnpm-lock.yaml
git commit -m "test(platform): configure vitest for apps/platform"
```

---

## Task 14: Pre-deploy verification — full repo check

**Files:** None — verification only.

**Dependencies:** Tasks 1–13

**Verification:** all green:
- `pnpm exec tsc --noEmit` (root)
- `pnpm --filter @playa-os/platform-app build`
- `pnpm --filter @playa-os/portal run build` (the existing portal must still build)
- `pnpm test -- --run --pool=forks` (root tests)
- `pnpm --filter @playa-os/platform-app test -- --run` (apps/platform tests)
- `npx biome check`
- **Env audit**: Vercel `playa-os-platform` has `CLERK_SECRET_KEY` + `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` + `DATABASE_URL` set for Production

**Approval Gate:** **pause and surface results to user.** They will preview-deploy and confirm `/orgs/new` works end-to-end.

**Linear Sync:** Comment "Task 14: pre-deploy verification complete — all checks green. Preview deploy ready."

- [ ] **Step 1: Root typecheck**

```bash
pnpm exec tsc --noEmit
```

PASS required.

- [ ] **Step 2: apps/platform build**

```bash
pnpm --filter @playa-os/platform-app build
```

PASS required. Verify route list includes `/orgs/new`, `/orgs`, `/`.

- [ ] **Step 3: Existing portal build (cross-check that shimming didn't break root)**

```bash
pnpm --filter @playa-os/portal run build
```

PASS required.

- [ ] **Step 4: Root tests**

```bash
pnpm test -- --run --pool=forks
```

PASS required.

- [ ] **Step 5: apps/platform tests**

```bash
pnpm --filter @playa-os/platform-app test -- --run
```

PASS required.

- [ ] **Step 6: Biome**

```bash
npx biome check
```

ZERO errors required. If lint failures, fix and re-stage before merging.

- [ ] **Step 7: Vercel env audit for playa-os-platform**

```bash
vercel env ls --cwd apps/platform 2>&1 | grep -E "CLERK_SECRET_KEY|NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY|DATABASE_URL"
```

All three must be present for Production. If any missing, set them (see how `playa-os-auth` was wired in conversation transcript).

- [ ] **Step 8: Push final branch state**

```bash
git push
```

Confirm Vercel preview deploys clean for `playa-os-platform`.

---

## Task 15: User-validated preview deploy + merge

**Files:** None — coordination only.

**Dependencies:** Task 14 GREEN

**Verification:** Preview URL loads `/orgs/new`; user completes the wizard; org appears in production DB; user sees the camp at `<slug>.playaos.app/admin` (which is served by the existing portal deployment).

**Approval Gate:** **EXPLICIT user approval required.** Do not merge until user confirms preview works end-to-end.

**Linear Sync:** Comment "Preview <URL>: user verified <name> camp creation works. Merging."

- [ ] **Step 1: Get the preview URL**

```bash
vercel ls --scope <team> playa-os-platform 2>&1 | head -5
```

Or pull from Vercel deployment notification in PR. Post URL to user.

- [ ] **Step 2: User clicks through the wizard on preview**

User actions:
- Visit `<preview-url>/orgs/new`
- Pick a preset, name, slug, optional invites
- Click "Create my camp"
- Confirm redirect lands on `<slug>.playaos.app/admin` (production portal serves this; not the preview)
- Confirm org appears in the `organizations` table (or just confirm portal home loads with admin chrome)

- [ ] **Step 3: Merge PR**

Squash merge per established convention:

```bash
gh pr merge --squash --delete-branch
```

- [ ] **Step 4: Confirm prod**

After Vercel finishes deploying main:

```bash
curl -sI https://app.playaos.app/orgs/new
```

Should return 307 (sign-in redirect) or 200 if signed-in test cookie present — NOT 404 and not a blank stub form. Spot-check the rendered HTML for "Choose Type" or the preset card text.

- [ ] **Step 5: Linear close-out**

Update issue to Done; comment with prod SHA + merge URL.

---

## Phase 1 follow-up (separate, smaller commit, no plan needed)

After **at least 24 hours of clean production behavior** (no Sentry errors from /orgs/new, no DB anomalies):

- Delete `src/app/(app)/(platform)/orgs/new/`, `src/app/(app)/(platform)/orgs/page.tsx`, `src/app/(app)/(platform)/dashboard/page.tsx` from root
- Audit the rest of `src/app/(app)/(platform)/` — anything remaining is unfinished or genuinely co-deployed work; resolve case-by-case (move into apps/platform incrementally, or delete)
- Remove the `app.${BASE_DOMAIN}` branch from `src/proxy.ts`
- Update CLAUDE.md to reflect: platform routes live in `apps/platform/`, not root

This is a janitorial PR — no plan needed if it stays small.

---

## Phase 2 & Phase 3 (out of scope for this plan)

| Phase | Scope | Estimate | Trigger |
|-------|-------|----------|---------|
| **Phase 2** | Move all `(portal)` route group + portal-specific lib code from root `src/` → `apps/portal/`. Many more files than Phase 1 (members, applications, shifts, kitchen, payments, etc.). Will require extracting more workspace packages (`@playa-os/queries`?, `@playa-os/realtime`?). | Multi-day | After Phase 1 lands and prod is stable |
| **Phase 3** | Migrate `apps/marketing/` (Astro) into root `src/`. Decide: keep Astro at root (just file moves + Vercel rebind) or rewrite to Next.js. Resolve config conflicts (apex domain routing, marketing rewrites in proxy.ts). | Half day if file-move; ~2 days if rewrite | After Phase 2 lands |

Each phase deserves its own plan document with the same TDD structure as this one.

---

## Self-Review checklist

**Spec coverage:**
- User goal: unblock org creation at app.playaos.app → addressed by Tasks 9, 10, 11
- Move (platform) to apps/platform → in scope
- Drop confusion of dual platform locations → Phase 1 follow-up cleanup commit
- Marketing reorg → explicitly out of scope, marked as Phase 3

**Placeholder scan:** None ("Add error handling" / "fill in details" / "TBD") — all code blocks contain executable code or precise file-cp commands.

**Type consistency:**
- `OrgPreset` used identically in Task 9 (action) and the wizard page (Task 10)
- `db`, `organizations`, `profiles`, `insertOrgSchema` all re-exported from `@playa-os/db` in Tasks 4–5; consumers in Tasks 9 + 11 + 12 use those identical names
- `seedOrgAbilities`, `buildPresetFeatures` named the same in `@playa-os/casl` (Task 2) and the action (Task 9)

**Open risks flagged for execution:**
1. `apps/platform`'s Clerk session must work for `app.playaos.app` traffic. Verified earlier in conversation that `CLERK_SECRET_KEY` + `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` are on `playa-os-auth`; **Task 14 step 7 verifies they're on `playa-os-platform` too**.
2. The root `src/proxy.ts` will continue to special-case `app.${BASE_DOMAIN}`, but the wildcard `*.playaos.app` route group attached to `playa-os-portal` doesn't catch `app.playaos.app` because Vercel routes specific subdomain bindings first. So even if both deployments contain platform code (root has it via the route group, apps/platform has the ports), only the explicitly-bound project serves `app.playaos.app`. **No conflict expected.**
3. `apps/platform/src/middleware.ts` exists — confirm it's compatible with the new pages (likely just Clerk middleware; should "just work"). If it does heavy lifting that the root middleware also does, dedup later.
