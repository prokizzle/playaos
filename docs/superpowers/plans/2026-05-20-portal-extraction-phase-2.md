# Portal Extraction Phase 2 — `(portal)` → `apps/portal/` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `/linear-superpowers subagent-driven-development` (recommended) or `/linear-superpowers executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every task must include Dependencies, Verification, Approval Gate, and Linear Sync instructions.

**Goal:** Move the working Next.js `(portal)` route group from `src/app/(app)/(portal)/` to `apps/portal/src/app/` so `{slug}.playaos.app` serves the real camp portal instead of the TODO stubs currently deployed.

**Architecture:** Three-PR rollout (admin / member / cleanup). Three new workspace packages (`portal-data`, `portal-ui`, `portal-infra`) consumed by both `apps/portal/` (the new home) and root `src/` (via thin re-export shims that keep root building unchanged until the final cutover). Final cutover = single Vercel domain attachment swap on the `playa-os-portal` project; rollback = re-attach to `playa-os`.

**Tech Stack:** Next.js 16, pnpm workspaces, TypeScript 5.9, Clerk 7, Drizzle ORM, Supabase Postgres, Vercel deployment, Biome, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-05-20-portal-extraction-phase-2-design.md` (commit `fa9f8f09`).

**Predecessor:** Phase 1 — `docs/superpowers/plans/2026-05-20-platform-extraction-phase-1.md` (merged via PR #277).

---

## File Structure

### New workspace packages (PR1)

| File | Purpose |
|------|---------|
| `packages/portal-data/package.json` | `@playa-os/portal-data` workspace manifest. Source-only (no build step). Deps: `@playa-os/db`, `@playa-os/casl`, `@playa-os/auth`, `@playa-os/portal-infra`, `drizzle-orm`, `zod`. |
| `packages/portal-data/tsconfig.json` | Extends `packages/tsconfig.base.json`. |
| `packages/portal-data/vitest.config.ts` | Inherits root vitest settings (jsdom default). |
| `packages/portal-data/src/index.ts` | Re-exports public surface from `./queries`, `./applications`, `./payments`, …. |
| `packages/portal-ui/package.json` | `@playa-os/portal-ui` workspace manifest. Deps: `@playaos/ui-kit`, `@playa-os/portal-data`, `@playa-os/portal-infra`, `react`, `react-dom`. |
| `packages/portal-ui/tsconfig.json` | Same base. |
| `packages/portal-ui/vitest.config.ts` | jsdom for component tests. |
| `packages/portal-ui/src/index.ts` | Re-exports public surface. |
| `packages/portal-infra/package.json` | `@playa-os/portal-infra` workspace manifest. Deps: `@playa-os/db`, `@playa-os/auth`. |
| `packages/portal-infra/tsconfig.json` | Same base. |
| `packages/portal-infra/vitest.config.ts` | Mixed (some files need jsdom; per-file `// @vitest-environment jsdom` pragma per CLAUDE.md). |
| `packages/portal-infra/src/index.ts` | Re-exports public surface. |

### Files moved into packages (PR1 + PR2)

Per the spec's three tables (Workspace package decomposition). Pattern below in Task 5's step list shows the canonical `git mv` + shim + import-rewrite sequence applied per source subdir.

### `apps/portal/src/app/` route additions (PR1 + PR2)

Each admin / member feature in `src/app/(app)/(portal)/{admin,member}/<feature>/` is copied verbatim to `apps/portal/src/app/{admin,member}/<feature>/`, with all `@/lib/*` / `@/components/*` / `@/hooks/*` imports rewritten to `@playa-os/portal-{data|ui|infra}/*` per the dependency graph.

### Cleanup deletions (PR3)

- `src/app/(app)/(portal)/` — entire route group
- All re-export shims created in PR1 (`src/lib/<subdir>/index.ts`, `src/components/<subdir>/index.ts`, `src/hooks/use-realtime-*.ts`)
- `apps/portal/src/app/page.tsx` if it's still a placeholder (replace with real portal landing)

---

## PR1 — Admin extraction + package scaffolding

### Task 1: Scaffold `@playa-os/portal-data` package

**Files:**
- Create: `packages/portal-data/package.json`
- Create: `packages/portal-data/tsconfig.json`
- Create: `packages/portal-data/vitest.config.ts`
- Create: `packages/portal-data/src/index.ts`

**Dependencies:** None

**Verification:** `pnpm install` exits 0; `pnpm --filter @playa-os/portal-data exec tsc --noEmit` exits 0.

**Approval Gate:** none

**Linear Sync:** Comment on the PR1 sub-issue with the verification output (`pnpm install` exit code + `tsc --noEmit` exit code).

- [ ] **Step 1: Create `packages/portal-data/package.json`**

```json
{
  "name": "@playa-os/portal-data",
  "version": "0.1.0",
  "private": true,
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": {
    ".": "./src/index.ts",
    "./*": "./src/*.ts",
    "./*/*": "./src/*/*.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "dependencies": {
    "@playa-os/auth": "workspace:*",
    "@playa-os/casl": "workspace:*",
    "@playa-os/db": "workspace:*",
    "@playa-os/portal-infra": "workspace:*",
    "drizzle-orm": "catalog:",
    "zod": "catalog:"
  },
  "devDependencies": {
    "@types/node": "catalog:",
    "typescript": "catalog:",
    "vitest": "catalog:"
  }
}
```

- [ ] **Step 2: Create `packages/portal-data/tsconfig.json`**

```json
{
  "extends": "../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist",
    "baseUrl": ".",
    "paths": {
      "@/*": ["./src/*"]
    }
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist", "**/*.test.ts", "**/*.test.tsx"]
}
```

- [ ] **Step 3: Create `packages/portal-data/vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
```

- [ ] **Step 4: Create `packages/portal-data/src/index.ts`**

```ts
// Re-export public surface. Subdir re-exports get added as code moves in.
export {};
```

- [ ] **Step 5: Run `pnpm install`**

```bash
pnpm install
```

Expected: exits 0, adds `@playa-os/portal-data` to the lockfile.

- [ ] **Step 6: Verify typecheck**

```bash
pnpm --filter @playa-os/portal-data exec tsc --noEmit
```

Expected: exits 0.

- [ ] **Step 7: Commit**

```bash
git add packages/portal-data pnpm-lock.yaml
git commit -m "feat(portal-data): scaffold @playa-os/portal-data package"
```

---

### Task 2: Scaffold `@playa-os/portal-ui` package

**Files:**
- Create: `packages/portal-ui/package.json`
- Create: `packages/portal-ui/tsconfig.json`
- Create: `packages/portal-ui/vitest.config.ts`
- Create: `packages/portal-ui/src/index.ts`

**Dependencies:** Task 1 (the dep graph needs portal-data to exist; portal-ui declares it as workspace:*).

**Verification:** `pnpm install` exits 0; `pnpm --filter @playa-os/portal-ui exec tsc --noEmit` exits 0.

**Approval Gate:** none

**Linear Sync:** Comment with verification output.

- [ ] **Step 1: Create `packages/portal-ui/package.json`**

```json
{
  "name": "@playa-os/portal-ui",
  "version": "0.1.0",
  "private": true,
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": {
    ".": "./src/index.ts",
    "./*": "./src/*.tsx",
    "./*/*": "./src/*/*.tsx"
  },
  "scripts": {
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "dependencies": {
    "@playa-os/portal-data": "workspace:*",
    "@playa-os/portal-infra": "workspace:*",
    "@playaos/ui-kit": "workspace:*",
    "react": "catalog:",
    "react-dom": "catalog:"
  },
  "devDependencies": {
    "@testing-library/react": "catalog:",
    "@types/react": "catalog:",
    "@types/react-dom": "catalog:",
    "typescript": "catalog:",
    "vitest": "catalog:"
  }
}
```

- [ ] **Step 2: Create `packages/portal-ui/tsconfig.json`**

```json
{
  "extends": "../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist",
    "baseUrl": ".",
    "jsx": "preserve",
    "paths": {
      "@/*": ["./src/*"]
    }
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist", "**/*.test.ts", "**/*.test.tsx"]
}
```

- [ ] **Step 3: Create `packages/portal-ui/vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
```

- [ ] **Step 4: Create `packages/portal-ui/src/index.ts`**

```ts
export {};
```

- [ ] **Step 5: Run `pnpm install` + verify typecheck**

```bash
pnpm install
pnpm --filter @playa-os/portal-ui exec tsc --noEmit
```

Expected: both exit 0.

- [ ] **Step 6: Commit**

```bash
git add packages/portal-ui pnpm-lock.yaml
git commit -m "feat(portal-ui): scaffold @playa-os/portal-ui package"
```

---

### Task 3: Scaffold `@playa-os/portal-infra` package

**Files:**
- Create: `packages/portal-infra/package.json`
- Create: `packages/portal-infra/tsconfig.json`
- Create: `packages/portal-infra/vitest.config.ts`
- Create: `packages/portal-infra/src/index.ts`

**Dependencies:** None (others depend on this).

**Verification:** `pnpm install` exits 0; `pnpm --filter @playa-os/portal-infra exec tsc --noEmit` exits 0.

**Approval Gate:** none

**Linear Sync:** Comment with verification output.

- [ ] **Step 1: Create `packages/portal-infra/package.json`**

```json
{
  "name": "@playa-os/portal-infra",
  "version": "0.1.0",
  "private": true,
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": {
    ".": "./src/index.ts",
    "./*": "./src/*.ts",
    "./*/*": "./src/*/*.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "dependencies": {
    "@playa-os/auth": "workspace:*",
    "@playa-os/db": "workspace:*",
    "@supabase/supabase-js": "catalog:",
    "next": "catalog:"
  },
  "devDependencies": {
    "@types/node": "catalog:",
    "typescript": "catalog:",
    "vitest": "catalog:"
  }
}
```

- [ ] **Step 2: Create `packages/portal-infra/tsconfig.json`**

```json
{
  "extends": "../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist",
    "baseUrl": ".",
    "paths": {
      "@/*": ["./src/*"]
    }
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist", "**/*.test.ts", "**/*.test.tsx"]
}
```

- [ ] **Step 3: Create `packages/portal-infra/vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node", // per-file override with `// @vitest-environment jsdom` when needed (see CLAUDE.md)
    globals: true,
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
```

- [ ] **Step 4: Create `packages/portal-infra/src/index.ts`**

```ts
export {};
```

- [ ] **Step 5: Run `pnpm install` + verify typecheck**

```bash
pnpm install
pnpm --filter @playa-os/portal-infra exec tsc --noEmit
```

Expected: both exit 0.

- [ ] **Step 6: Commit**

```bash
git add packages/portal-infra pnpm-lock.yaml
git commit -m "feat(portal-infra): scaffold @playa-os/portal-infra package"
```

---

### Task 4: Wire packages into pnpm workspace + Next.js transpilePackages

**Files:**
- Modify: `pnpm-workspace.yaml` (catalog needs no change since packages reuse `catalog:` aliases; the workspace globs already include `packages/*`)
- Modify: `apps/portal/next.config.mjs:transpilePackages`
- Modify: `apps/platform/next.config.mjs:transpilePackages`
- Modify: `next.config.mjs:transpilePackages` (root)

**Dependencies:** Tasks 1, 2, 3.

**Verification:**
```bash
pnpm install
pnpm --filter @playa-os/portal build
pnpm --filter @playa-os/platform build
pnpm --filter @playa-os build
```
All three exit 0.

**Approval Gate:** none

**Linear Sync:** Comment with the three build exit codes.

- [ ] **Step 1: Inspect current transpilePackages in each next.config.mjs**

```bash
grep -A 5 "transpilePackages" apps/portal/next.config.mjs apps/platform/next.config.mjs next.config.mjs
```

- [ ] **Step 2: Add three new package names to each `transpilePackages` array**

For each of the three files, add to the array:

```js
transpilePackages: [
  // existing entries...
  "@playa-os/portal-data",
  "@playa-os/portal-ui",
  "@playa-os/portal-infra",
],
```

- [ ] **Step 3: Run `pnpm install`**

```bash
pnpm install
```

Expected: exits 0, no new lockfile drift.

- [ ] **Step 4: Verify all three apps still build**

```bash
pnpm --filter @playa-os/portal build && \
pnpm --filter @playa-os/platform build && \
pnpm --filter @playa-os build
```

Expected: all three exit 0. Stubs in `apps/portal/src/app/*` continue rendering.

- [ ] **Step 5: Commit**

```bash
git add apps/portal/next.config.mjs apps/platform/next.config.mjs next.config.mjs
git commit -m "feat(portal): transpile @playa-os/portal-{data,ui,infra} in all apps"
```

---

### Task 5: Move `src/lib/errors` → `packages/portal-infra/src/errors` (canonical pattern)

This task establishes the canonical extraction pattern. Every subsequent extraction task (Tasks 6–8) applies this exact sequence to a different source directory.

**Files:**
- Move: all files under `src/lib/errors/*` → `packages/portal-infra/src/errors/*`
- Create: `src/lib/errors/index.ts` (re-export shim)
- Modify: `packages/portal-infra/src/index.ts` (add re-export)

**Dependencies:** Task 4.

**Verification:**
```bash
pnpm --filter @playa-os/portal-infra exec tsc --noEmit
pnpm --filter @playa-os/portal-infra test
pnpm test -- --run --pool=forks src/lib/errors
pnpm typecheck:all
```
All exit 0.

**Approval Gate:** none

**Linear Sync:** Comment with the 4 verification command exit codes + the directory diff (`git diff --stat HEAD`).

- [ ] **Step 1: Move the directory**

```bash
git mv src/lib/errors packages/portal-infra/src/errors
```

- [ ] **Step 2: Create the re-export shim at `src/lib/errors/index.ts`**

```ts
// Re-export shim — moved to @playa-os/portal-infra/errors as part of
// Phase 2 portal extraction (PR1). This file exists so existing
// `@/lib/errors` import sites keep building until PR3 deletes both the
// shim and the (portal) route group.
export * from "@playa-os/portal-infra/errors";
```

- [ ] **Step 3: Add re-export to `packages/portal-infra/src/index.ts`**

```ts
export * from "./errors";
```

- [ ] **Step 4: Verify the package typechecks**

```bash
pnpm --filter @playa-os/portal-infra exec tsc --noEmit
```

Expected: exits 0. If errors reference symbols from other (not-yet-moved) `src/lib/*` modules, fix those imports to use the same `@/lib/*` shim path (which still resolves to root `src/lib/*` until those tasks land).

- [ ] **Step 5: Verify package tests pass**

```bash
pnpm --filter @playa-os/portal-infra test
```

Expected: existing tests that moved with the directory pass; new package shows "0 failed".

- [ ] **Step 6: Verify root `src/lib/errors` shim works**

Search for an existing consumer (e.g., `grep -rln "@/lib/errors" src/ apps/ | head -5`) and ensure the package's exports cover everything that was being imported. If something is missing, add a named re-export to the shim (prefer `export *` if the original used a barrel).

- [ ] **Step 7: Run the project's affected tests + typecheck:all**

```bash
pnpm test -- --run --pool=forks src/lib/errors
pnpm typecheck:all
```

Expected: both exit 0.

- [ ] **Step 8: Commit**

```bash
git add packages/portal-infra src/lib/errors
git commit -m "refactor(portal): move src/lib/errors → @playa-os/portal-infra/errors

Shim at src/lib/errors/index.ts re-exports the new location so existing
@/lib/errors import sites keep building. Shim deleted in Phase 2 PR3
after the (portal) route group is removed from root src/."
```

---

### Task 6: Extract remaining `portal-infra` subdirs

Apply the Task 5 pattern to each of the following source directories, in this exact order. One commit per subdir. Order matters because some subdirs depend on others — extracting earlier ones first means later ones import from `@playa-os/portal-infra/<earlier>` instead of `@/lib/<earlier>`.

| # | Source | Destination | Notes |
|---|--------|-------------|-------|
| 6a | `src/lib/cache` | `packages/portal-infra/src/cache` | `invalidate.*` family. Re-export from `portal-infra` index. |
| 6b | `src/lib/storage` | `packages/portal-infra/src/storage` | Supabase Storage client + presigned URL helpers. |
| 6c | `src/lib/api` | `packages/portal-infra/src/api` | Shared API-route helpers (`apiError`, etc.). |
| 6d | `src/lib/embed/auth.ts` | `packages/portal-infra/src/embed/auth.ts` | Single file. NOT the whole `src/lib/embed/` dir — only `auth.ts`. The rest goes to portal-data in Task 7. |
| 6e | `src/lib/queue` | `packages/portal-infra/src/queue` | pgmq wrappers. |
| 6f | `src/lib/services` | `packages/portal-infra/src/services` | Third-party service clients (Resend, Brevo) — but only the client setup; dispatch logic moves to portal-data. |
| 6g | `src/lib/csv` | `packages/portal-infra/src/csv` | CSV parse/format helpers. |
| 6h | `src/lib/crypto` | `packages/portal-infra/src/crypto` | HMAC/hash helpers. |
| 6i | `src/lib/preferences` | `packages/portal-infra/src/preferences` | User preference storage. |
| 6j | `src/hooks/use-realtime-*.ts` (6 files) | `packages/portal-infra/src/realtime/use-realtime-*.ts` | The 6 individual realtime hooks. Add `// @vitest-environment jsdom` to any moved test files. |

**Dependencies:** Task 5.

**Verification (per sub-task):**
```bash
pnpm --filter @playa-os/portal-infra exec tsc --noEmit
pnpm --filter @playa-os/portal-infra test
pnpm typecheck:all
```

**Approval Gate:** none

**Linear Sync:** Single comment on the PR1 sub-issue after all sub-tasks complete, with the final `pnpm typecheck:all` output.

- [ ] **Step 1: For each row in the table, execute the 8-step pattern from Task 5**

The pattern in compact form:
```bash
# 1. git mv <source> <destination>
# 2. write the shim at <source>/index.ts (or use a re-export .ts file for single-file moves like 6d)
# 3. add re-export to packages/portal-infra/src/index.ts
# 4. pnpm --filter @playa-os/portal-infra exec tsc --noEmit
# 5. fix any internal imports that now need to reference @playa-os/portal-infra/<other> instead of @/lib/<other>
# 6. pnpm --filter @playa-os/portal-infra test
# 7. pnpm typecheck:all
# 8. git add + commit "refactor(portal): move <source> → @playa-os/portal-infra/<dest>"
```

**Single-file shim example (for 6d, `src/lib/embed/auth.ts`):**

```ts
// src/lib/embed/auth.ts (replaces the original; the implementation moved)
export * from "@playa-os/portal-infra/embed/auth";
```

**Hook-file shim example (for 6j, each `src/hooks/use-realtime-shifts.ts`):**

```ts
// src/hooks/use-realtime-shifts.ts (replaces the original)
export * from "@playa-os/portal-infra/realtime/use-realtime-shifts";
```

---

### Task 7: Move `portal-data` subdirs

Apply the Task 5 pattern. Order matters: extract leaf modules first.

| # | Source | Destination |
|---|--------|-------------|
| 7a | `src/lib/queries` | `packages/portal-data/src/queries` |
| 7b | `src/lib/applications` | `packages/portal-data/src/applications` |
| 7c | `src/lib/payments` | `packages/portal-data/src/payments` |
| 7d | `src/lib/billing` | `packages/portal-data/src/billing` |
| 7e | `src/lib/shifts` | `packages/portal-data/src/shifts` |
| 7f | `src/lib/scheduling` | `packages/portal-data/src/scheduling` |
| 7g | `src/lib/onboarding` | `packages/portal-data/src/onboarding` |
| 7h | `src/lib/documents` | `packages/portal-data/src/documents` |
| 7i | `src/lib/contracts` | `packages/portal-data/src/contracts` |
| 7j | `src/lib/signatures` | `packages/portal-data/src/signatures` |
| 7k | `src/lib/email` | `packages/portal-data/src/email` |
| 7l | `src/lib/notifications` | `packages/portal-data/src/notifications` |
| 7m | `src/lib/meetings` | `packages/portal-data/src/meetings` |
| 7n | `src/lib/calendar` | `packages/portal-data/src/calendar` |
| 7o | `src/lib/embed` (everything except `auth.ts` already moved in 6d) | `packages/portal-data/src/embed` |
| 7p | `src/lib/camp-list` | `packages/portal-data/src/camp-list` |

**Dependencies:** Task 6 (portal-infra fully populated; portal-data imports may reference `@playa-os/portal-infra/*`).

**Verification (per sub-task):**
```bash
pnpm --filter @playa-os/portal-data exec tsc --noEmit
pnpm --filter @playa-os/portal-data test
pnpm typecheck:all
```

**Approval Gate:** none

**Linear Sync:** Single comment after all 16 sub-tasks with `pnpm typecheck:all` + total commit count.

- [ ] **Step 1: For each row in the table, execute the 8-step Task 5 pattern**

Internal import fix-up after each move: any `import … from "@/lib/cache/invalidate"` inside the moved code becomes `import … from "@playa-os/portal-infra/cache/invalidate"`. Lint catches missed ones via the `typecheck:all` step.

---

### Task 8: Move `portal-ui` subdirs

| # | Source | Destination |
|---|--------|-------------|
| 8a | `src/components/data-table` | `packages/portal-ui/src/data-table` |
| 8b | `src/components/inline-edit` | `packages/portal-ui/src/inline-edit` |
| 8c | `src/components/gates` | `packages/portal-ui/src/gates` |
| 8d | `src/components/admin` | `packages/portal-ui/src/admin` |
| 8e | `src/components/member` | `packages/portal-ui/src/member` |
| 8f | `src/components/shelters` | `packages/portal-ui/src/shelters` |
| 8g | `src/components/payments` | `packages/portal-ui/src/payments` |
| 8h | `src/components/content-editor` | `packages/portal-ui/src/content-editor` |
| 8i | `src/components/dashboard` | `packages/portal-ui/src/dashboard` |
| 8j | `src/components/documents` | `packages/portal-ui/src/documents` |
| 8k | `src/components/admin-nav.tsx` (single file) | `packages/portal-ui/src/admin-nav.tsx` |
| 8l | `src/components/feature-flag-gate.tsx` (single file) | `packages/portal-ui/src/feature-flag-gate.tsx` |
| 8m | `src/components/feature-gate.tsx` (single file) | `packages/portal-ui/src/feature-gate.tsx` |

**Dependencies:** Task 7 (portal-data fully populated; ui components import data hooks/types from it).

**Verification (per sub-task):**
```bash
pnpm --filter @playa-os/portal-ui exec tsc --noEmit
pnpm --filter @playa-os/portal-ui test
pnpm typecheck:all
```

**Approval Gate:** none

**Linear Sync:** Single comment after all 13 sub-tasks.

- [ ] **Step 1: For each row in the table, execute the 8-step Task 5 pattern**

The 3 single-file moves (8k/l/m) use a simpler shim — replace the original file content with `export * from "@playa-os/portal-ui/<filename>";`.

Snapshot tests under `src/components/__snapshots__/` move with their owning component (vitest re-anchors automatically when the test file moves).

---

### Task 9: Add cross-package dependency lint rule

**Files:**
- Modify: `biome.json` (root) — add a restricted-import rule, OR
- Create: `.github/workflows/portal-dep-graph.yml` (CI grep check) if Biome's rule set doesn't cover this. DO NOT add ESLint just for this.

**Dependencies:** Tasks 5–8 (the packages exist and are populated; rule enforces direction).

**Verification:** A test import of a forbidden direction (e.g., adding `import "@playa-os/portal-ui/admin-nav"` inside `packages/portal-data/src/queries/example.ts`) fails the build/lint. Remove the test import; verify it builds again.

**Approval Gate:** none

**Linear Sync:** Comment with: rule mechanism (Biome / grep CI step), test import line, and the verification of both the failure and the post-removal pass.

- [ ] **Step 1: Inspect Biome's restricted-imports support**

```bash
grep -n "noRestrictedImports\|restrictedImports" biome.json node_modules/.pnpm/@biomejs+biome*/node_modules/@biomejs/biome/package.json 2>/dev/null | head -5
```

- [ ] **Step 2 (if Biome supports it): Add rule to `biome.json`**

```json
{
  "linter": {
    "rules": {
      "style": {
        "noRestrictedImports": {
          "level": "error",
          "options": {
            "paths": {
              "@playa-os/portal-ui": "portal-data/portal-infra cannot import portal-ui (one-way dep: ui → data → infra)",
              "@playa-os/portal-data": "portal-infra cannot import portal-data (one-way dep)"
            }
          }
        }
      }
    },
    "overrides": [
      { "include": ["packages/portal-data/**"], "linter": { "rules": { "style": { "noRestrictedImports": { "options": { "paths": { "@playa-os/portal-ui": "see above" } } } } } } }
    ]
  }
}
```

- [ ] **Step 2 (fallback if Biome doesn't support per-directory overrides): Add a CI grep step**

Create `.github/workflows/portal-dep-graph.yml`:

```yaml
name: Portal package dep graph
on: [pull_request]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: portal-data must not import portal-ui
        run: |
          if grep -rln "@playa-os/portal-ui" packages/portal-data/src/; then
            echo "::error::portal-data imports portal-ui — one-way dep violation"
            exit 1
          fi
      - name: portal-infra must not import portal-data or portal-ui
        run: |
          if grep -rlnE "@playa-os/portal-(data|ui)" packages/portal-infra/src/; then
            echo "::error::portal-infra imports portal-data or portal-ui — one-way dep violation"
            exit 1
          fi
```

- [ ] **Step 3: Test the rule fires**

Temporarily add to `packages/portal-data/src/queries/index.ts`:
```ts
import "@playa-os/portal-ui";
```

Then run the check (Biome version OR the grep workflow extracted as a local bash block). Expected: fails with the restriction message.

- [ ] **Step 4: Remove the test import**

Undo the test import edit.

- [ ] **Step 5: Verify the rule no longer fires**

Same command as Step 3. Expected: exits 0.

- [ ] **Step 6: Commit**

```bash
git add biome.json .github/workflows/portal-dep-graph.yml 2>/dev/null  # whichever was used
git commit -m "ci(portal): enforce one-way deps portal-ui → portal-data → portal-infra"
```

---

### Task 10: Copy admin routes to `apps/portal/src/app/admin/*`

Bulk copy with import-path rewrites. The 30 admin features in `src/app/(app)/(portal)/admin/<feature>/` move to `apps/portal/src/app/admin/<feature>/`. After copying, every `@/lib/<x>` / `@/components/<x>` / `@/hooks/<x>` import in the copied files is rewritten to `@playa-os/portal-<data|ui|infra>/<x>` per the dep graph.

**Files:**
- Copy: all of `src/app/(app)/(portal)/admin/*` → `apps/portal/src/app/admin/*`
- Modify (in apps/portal copies only): all import paths starting with `@/`
- DO NOT delete the originals in this task (PR3 handles deletion; root keeps serving prod through PR2)

**Dependencies:** Tasks 5–9 (packages populated + dep rule enforced).

**Verification:**
```bash
pnpm --filter @playa-os/portal exec tsc --noEmit
pnpm --filter @playa-os/portal build
pnpm test -- --run --pool=forks
```
All exit 0. Then visually verify the preview deploy: open `https://<preview-deploy-url>/admin/members`, `/admin/payments`, `/admin/shifts` — each renders the real interface, not a stub.

**Approval Gate:** **PAUSE FOR USER REVIEW.** This is the first time apps/portal serves real routes from a preview deploy. Verify the rendered preview against root prod (`{slug}.playaos.app/admin/members`) visually + functionally before proceeding to Task 11.

**Linear Sync:** Comment with: list of 30 features copied, the build exit code, and links to the preview-deploy URLs for `/admin/members`, `/admin/payments`, `/admin/shifts`. Attach a screenshot if the preview is non-trivially different from prod.

- [ ] **Step 1: List the 30 admin features**

```bash
ls src/app/\(app\)/\(portal\)/admin/
```

Expected output (verify all 30 are present): `accounts applications audit bikes bookkeeping budget calendar checkin contacts contacts-sync content dashboard documents drive dues email export headcounts inventory kitchen logistics meetings member-tags members notifications packing-list payments reports sap scholarships`.

- [ ] **Step 2: Delete the existing stubs in apps/portal/src/app/admin/**

```bash
rm -rf apps/portal/src/app/admin/*
# but keep apps/portal/src/app/admin/layout.tsx if it exists with non-stub content
```

- [ ] **Step 3: Bulk copy admin features**

```bash
cp -r src/app/\(app\)/\(portal\)/admin/* apps/portal/src/app/admin/
```

- [ ] **Step 4: Rewrite imports in the copied files**

Use a sed pass restricted to `apps/portal/src/app/admin/`:

```bash
# @/lib/* → @playa-os/portal-data/* OR @playa-os/portal-infra/* per the package decomposition tables.
# Easier: separate sed passes per source subdir, using the Task 6/7/8 tables as the mapping.
# Example for one mapping (queries → portal-data/queries):
find apps/portal/src/app/admin -type f \( -name "*.ts" -o -name "*.tsx" \) -exec \
  sed -i 's|from "@/lib/queries|from "@playa-os/portal-data/queries|g' {} +

# Repeat for each portal-data subdir from Task 7:
#   applications, payments, billing, shifts, scheduling, onboarding, documents,
#   contracts, signatures, email, notifications, meetings, calendar, embed, camp-list
# → all map to @playa-os/portal-data/<subdir>

# Repeat for each portal-infra subdir from Task 6:
#   cache, storage, api, embed/auth, queue, services, csv, crypto, preferences, errors
# → all map to @playa-os/portal-infra/<subdir>

# Components from Task 8 (each subdir + 3 single files):
find apps/portal/src/app/admin -type f \( -name "*.ts" -o -name "*.tsx" \) -exec \
  sed -i 's|from "@/components/data-table|from "@playa-os/portal-ui/data-table|g' {} +
# Repeat for: inline-edit, gates, admin, member, shelters, payments, content-editor, dashboard, documents
# Plus single-file components: admin-nav, feature-flag-gate, feature-gate

# Hooks (Task 6j):
find apps/portal/src/app/admin -type f \( -name "*.ts" -o -name "*.tsx" \) -exec \
  sed -i 's|from "@/hooks/use-realtime|from "@playa-os/portal-infra/realtime/use-realtime|g' {} +
```

- [ ] **Step 5: Verify the package typechecks**

```bash
pnpm --filter @playa-os/portal exec tsc --noEmit
```

Expected: exits 0. If any `@/*` imports remain unresolved, the error log shows the file:line — manually fix or add another sed mapping.

- [ ] **Step 6: Verify the portal builds**

```bash
pnpm --filter @playa-os/portal build
```

Expected: exits 0, all routes prerendered or dynamic-marked.

- [ ] **Step 7: Verify root tests still pass**

```bash
pnpm test -- --run --pool=forks
```

Expected: exits 0. Root `src/(portal)/admin` continues serving prod via shims to the new packages.

- [ ] **Step 8: Push and verify preview deploy**

```bash
git add apps/portal/src/app/admin
git commit -m "feat(portal): copy admin routes to apps/portal/src/app/admin"
git push origin nick/portal-extraction-phase-2
```

Wait for the `playa-os-portal` Vercel preview deploy URL. Open `/admin/members`, `/admin/payments`, `/admin/shifts`. Visually compare to prod `{slug}.playaos.app/admin/*`.

- [ ] **Step 9 (APPROVAL GATE): Pause for user review**

Post the preview-deploy URLs in a PR comment + tag the reviewer. Do NOT proceed to Task 11 until approval lands.

---

### Task 11: Open PR1 + smoke test

**Files:**
- None (PR creation only).

**Dependencies:** Task 10 approval gate cleared.

**Verification:** PR1 opens; CI bots run; all required checks (Lint, Type Check, Unit Tests, Build, Cursor Bugbot, CodeRabbit) pass.

**Approval Gate:** none (the Task 10 gate already covered this).

**Linear Sync:** Update the PR1 sub-issue to "In Review" with the PR URL.

- [ ] **Step 1: Open PR1 via gh**

```bash
gh pr create --title "feat(portal): Phase 2 PR1 — admin extraction + package scaffolding" --body "$(cat <<'EOF'
## Summary
Phase 2 of the monorepo reorganization. Extracts `(portal)/admin/*` from root `src/` into `apps/portal/src/app/admin/*` and scaffolds the three workspace packages that will host all shared portal code:

- `@playa-os/portal-data` — queries, server actions, drizzle wrappers
- `@playa-os/portal-ui` — feature components on top of `@playaos/ui-kit`
- `@playa-os/portal-infra` — cache, realtime, errors, storage, embed-auth

Root `src/lib/*`, `src/components/*`, and portal-relevant `src/hooks/*` are now thin re-export shims pointing at the new packages — root keeps building unchanged. The portal extraction continues in PR2 (member routes) and PR3 (cleanup + cutover).

Spec: \`docs/superpowers/specs/2026-05-20-portal-extraction-phase-2-design.md\` (commit \`fa9f8f09\`).

## Test plan
- [x] \`pnpm --filter @playa-os/portal-{data,ui,infra} exec tsc --noEmit\` clean.
- [x] \`pnpm --filter @playa-os/portal build\` clean.
- [x] \`pnpm test -- --run --pool=forks\` (root) green.
- [x] \`pnpm typecheck:all\` clean.
- [x] Preview deploy of \`playa-os-portal\` renders \`/admin/members\`, \`/admin/payments\`, \`/admin/shifts\` matching prod.
- [ ] CI Lint + Type Check + Unit Tests + Build + Cursor Bugbot + CodeRabbit all green on PR.

## Rollback
PR1 is purely additive on prod's behalf: \`apps/portal/\` still has no production traffic. Reverting the merge restores root as the sole source of truth; no data implications.
EOF
)"
```

- [ ] **Step 2: Monitor checks**

```bash
gh pr checks --watch
```

Wait for all green. Address any bot findings per `.claude/rules/code-review-toolkit-priority.md`.

- [ ] **Step 3: Linear sync**

Update sub-issue to "In Review" with the PR URL.

---

## PR2 — Member extraction

### Task 12: Catch any missed portal lib code

In PR1 we extracted the lib dirs explicitly listed in the spec. PR2's member features may import from a `src/lib/*` subdir we missed.

**Files:**
- Audit: `find apps/portal/src/app/member -type f | xargs grep -lE "from \"@/lib/|from \"@/components/|from \"@/hooks/"`. Any hits identify a missed extraction.
- For each miss: apply Task 5 pattern.

**Dependencies:** PR1 merged.

**Verification:** After running the audit grep, the output is empty (no unresolved `@/*` imports remain in the to-be-copied member features).

**Approval Gate:** none

**Linear Sync:** Comment with the empty grep output (or the list of additional extractions if any).

- [ ] **Step 1: Audit member features for missed imports**

```bash
find src/app/\(app\)/\(portal\)/member -type f \( -name "*.ts" -o -name "*.tsx" \) -exec grep -lE "from \"@/lib/|from \"@/components/|from \"@/hooks/" {} + | head -20
```

For each unique `@/<subdir>` referenced, check whether it was extracted in PR1. If not, apply Task 5 pattern (move + shim + commit).

- [ ] **Step 2: Verify all imports now map to a workspace package**

```bash
find src/app/\(app\)/\(portal\)/member -type f \( -name "*.ts" -o -name "*.tsx" \) -exec grep -hE "from \"@/(lib|components|hooks)/" {} + | sort -u
```

Each unique source path on the LHS must have a corresponding `@playa-os/portal-<data|ui|infra>/<subdir>` shim. Add any missing ones as separate commits using the Task 5 pattern.

---

### Task 13: Copy member routes to `apps/portal/src/app/member/*`

Same mechanical sequence as Task 10, applied to the 19 member features.

**Files:**
- Copy: all of `src/app/(app)/(portal)/member/*` → `apps/portal/src/app/member/*`
- Modify imports in the copied files.

**Dependencies:** Task 12.

**Verification:**
```bash
pnpm --filter @playa-os/portal exec tsc --noEmit
pnpm --filter @playa-os/portal build
pnpm test -- --run --pool=forks
```
All exit 0. Then preview-deploy URLs `/member/dashboard`, `/member/profile`, `/member/shelter`, `/member/shifts` render against the same data as root prod.

**Approval Gate:** **PAUSE FOR USER REVIEW.** Same reasoning as Task 10 — first time member routes serve from a preview deploy.

**Linear Sync:** Comment with the 19 features copied, build exit codes, and preview-deploy URLs.

- [ ] **Step 1: List the 19 member features**

```bash
ls src/app/\(app\)/\(portal\)/member/
```

Expected (verify): `bikes checklist dashboard directory documents important-dates meetings onboarding packing pay-dues pay-rv-fees payments playa profile referrals settings shelter shifts`.

- [ ] **Step 2: Delete existing stubs in apps/portal/src/app/member/**

```bash
rm -rf apps/portal/src/app/member/*
# preserve apps/portal/src/app/member/layout.tsx if it's non-stub
```

- [ ] **Step 3: Bulk copy**

```bash
cp -r src/app/\(app\)/\(portal\)/member/* apps/portal/src/app/member/
```

- [ ] **Step 4: Rewrite imports**

Same sed pattern as Task 10 Step 4, restricted to `apps/portal/src/app/member/`.

- [ ] **Step 5: Verify**

```bash
pnpm --filter @playa-os/portal exec tsc --noEmit && \
pnpm --filter @playa-os/portal build && \
pnpm test -- --run --pool=forks
```

All exit 0.

- [ ] **Step 6: Push + preview verify**

```bash
git add apps/portal/src/app/member
git commit -m "feat(portal): copy member routes to apps/portal/src/app/member"
git push origin nick/portal-extraction-phase-2
```

Open `/member/dashboard`, `/member/profile`, `/member/shelter`, `/member/shifts` on the preview deploy. Verify visually + functionally vs root prod.

- [ ] **Step 7 (APPROVAL GATE): Pause for user review**

Post the URLs + screenshots in a PR comment.

---

### Task 14: Open PR2

**Files:** None.

**Dependencies:** Task 13 approval gate cleared.

**Verification:** PR2 opens; all CI green.

**Approval Gate:** none

**Linear Sync:** Update sub-issue to "In Review".

- [ ] **Step 1: Open PR2**

```bash
gh pr create --title "feat(portal): Phase 2 PR2 — member extraction" --body "$(cat <<'EOF'
## Summary
Phase 2 PR2. Copies the 19 member features from \`src/app/(app)/(portal)/member/*\` to \`apps/portal/src/app/member/*\`. Any portal lib code missed by PR1 was extracted to the packages in earlier commits (see Task 12 audit output).

Spec: \`docs/superpowers/specs/2026-05-20-portal-extraction-phase-2-design.md\`.

## Test plan
- [x] Both apps build clean.
- [x] Root tests green.
- [x] Preview deploy renders member routes matching prod.
- [ ] CI green.

## Rollback
Same as PR1 — \`apps/portal/\` still has no production traffic; reverting the merge is safe.
EOF
)"
```

- [ ] **Step 2: Monitor checks**

```bash
gh pr checks --watch
```

- [ ] **Step 3: Linear sync**

Update sub-issue to "In Review".

---

## PR3 — Cleanup + production cutover

### Task 15: Finalize `apps/portal` layout / middleware / error boundaries

**Files:**
- Modify: `apps/portal/src/app/layout.tsx` — replace any stub content with the real portal layout from `src/app/(app)/(portal)/layout.tsx`.
- Modify: `apps/portal/src/app/admin/layout.tsx` and `apps/portal/src/app/member/layout.tsx` — copy from root if present.
- Create: `apps/portal/src/app/error.tsx` (from root)
- Create: `apps/portal/src/app/forbidden.tsx` (from root)
- Create: `apps/portal/src/app/not-a-member.tsx` (from root)
- Create: `apps/portal/src/app/unauthorized.tsx` (from root)
- Create: `apps/portal/src/components/ability-provider.tsx` (from root `src/app/(app)/(portal)/ability-provider.tsx`)
- Verify: `apps/portal/src/middleware.ts` matches the expected behavior (Clerk auth, subdomain → slug, `x-org-host` header forwarding). If different from root `src/proxy.ts`'s portal-relevant code, port the differences.

**Dependencies:** PR2 merged.

**Verification:**
```bash
pnpm --filter @playa-os/portal build
pnpm --filter @playa-os/portal test
```
Both exit 0. Preview deploy renders the portal landing + a sample admin and member route end-to-end including the auth gates.

**Approval Gate:** none

**Linear Sync:** Comment with build exit code + preview-deploy URL for `/`, `/admin/dashboard`, `/member/dashboard`.

- [ ] **Step 1: Copy layout.tsx**

```bash
cp src/app/\(app\)/\(portal\)/layout.tsx apps/portal/src/app/layout.tsx
```

Apply the Task 10 import-rewrite sed pass to the new file.

- [ ] **Step 2: Copy admin + member sub-layouts**

```bash
cp src/app/\(app\)/\(portal\)/admin/layout.tsx apps/portal/src/app/admin/layout.tsx 2>/dev/null || true
cp src/app/\(app\)/\(portal\)/member/layout.tsx apps/portal/src/app/member/layout.tsx 2>/dev/null || true
```

Same sed pass.

- [ ] **Step 3: Copy error boundaries + ability provider**

```bash
cp src/app/\(app\)/\(portal\)/error.tsx apps/portal/src/app/error.tsx
cp src/app/\(app\)/\(portal\)/forbidden.tsx apps/portal/src/app/forbidden.tsx
cp src/app/\(app\)/\(portal\)/not-a-member.tsx apps/portal/src/app/not-a-member.tsx
cp src/app/\(app\)/\(portal\)/unauthorized.tsx apps/portal/src/app/unauthorized.tsx
cp src/app/\(app\)/\(portal\)/ability-provider.tsx apps/portal/src/components/ability-provider.tsx
```

Same sed pass on each.

- [ ] **Step 4: Verify middleware**

```bash
diff -u src/proxy.ts apps/portal/src/middleware.ts | head -50
```

Read the diff: if root `src/proxy.ts` has portal-specific routing logic (slug resolution, `x-org-host` header forwarding) that `apps/portal/src/middleware.ts` doesn't have, port it. The platform-specific code stays in root for now.

- [ ] **Step 5: Verify**

```bash
pnpm --filter @playa-os/portal build && pnpm --filter @playa-os/portal test
```

Both exit 0.

- [ ] **Step 6: Push + preview verify**

```bash
git add apps/portal
git commit -m "feat(portal): finalize layout, middleware, error boundaries"
git push origin nick/portal-extraction-phase-2
```

Open the preview deploy. Hit `/`, `/admin/dashboard`, `/member/dashboard`. Verify auth gates trigger correctly (incognito session → redirected to `auth.playaos.app`).

---

### Task 16: Production cutover — Vercel domain swap

**Files:**
- None (Vercel UI action).

**Dependencies:** Task 15.

**Verification:**
- Before: `dig +short <slug>.playaos.app` resolves to the `playa-os` Vercel project's CNAME.
- After: same hostname resolves to `playa-os-portal`.
- Visit `<slug>.playaos.app/admin/dashboard` — renders the new code (verify by checking Vercel function logs on `playa-os-portal` show traffic; logs on `playa-os` show only marketing + auth + public routes).

**Approval Gate:** **YES — production change. PAUSE.** Confirm the user explicitly authorizes the domain swap. Do this at a low-traffic window. Reversible in ~5s via the Vercel UI.

**Linear Sync:** Comment with the timestamp of the swap, before/after `dig` output, and the verification URLs.

- [ ] **Step 1 (APPROVAL GATE): Confirm with user before executing**

Post a PR comment listing:
- Current Vercel domain attachment on `playa-os` project.
- Intended new attachment on `playa-os-portal`.
- A 1-line rollback ("re-attach to `playa-os` in the Vercel UI").

Wait for explicit "go" from the user. Do not proceed until they reply.

- [ ] **Step 2: Capture before-state**

```bash
dig +short '*.playaos.app' @1.1.1.1
dig +short brc.playaos.app @1.1.1.1
```

Save output to the PR comment.

- [ ] **Step 3: Vercel UI swap**

In the Vercel dashboard:
1. Navigate to the `playa-os` project → Settings → Domains.
2. Find the `*.playaos.app` wildcard. Detach.
3. Navigate to the `playa-os-portal` project → Settings → Domains.
4. Attach `*.playaos.app`.
5. Wait for DNS propagation (~30-60s).

- [ ] **Step 4: Capture after-state + verify**

```bash
sleep 90
dig +short brc.playaos.app @1.1.1.1
curl -sI https://brc.playaos.app/admin/dashboard | head -5
```

Check the CNAME target changed and the response headers come from `playa-os-portal`.

- [ ] **Step 5: Monitor logs**

```bash
gh pr comment <PR#> --body "Cutover complete at $(date -u +%FT%TZ). Vercel logs show steady req/min on playa-os-portal; playa-os now serves only apex + auth + marketing."
```

---

### Task 17: Delete root `src/(portal)` route group

**Files:**
- Delete: `src/app/(app)/(portal)/` (entire directory)

**Dependencies:** Task 16 (cutover succeeded; root no longer serves portal traffic).

**Verification:**
```bash
pnpm --filter @playa-os build
pnpm test -- --run --pool=forks
```
Both exit 0. The deleted tests under `(portal)/**/*.test.*` no longer run from root; their replacements live in the packages now.

**Approval Gate:** none (the cutover already happened; this is cleanup).

**Linear Sync:** Comment with the deletion stat (`git diff --stat HEAD~1`) and the build/test exit codes.

- [ ] **Step 1: Delete the route group**

```bash
git rm -r src/app/\(app\)/\(portal\)
```

- [ ] **Step 2: Verify root still builds**

```bash
pnpm --filter @playa-os build
```

Expected: exits 0. If any non-`(portal)` file imports from `(portal)/*` (shouldn't, but verify), fix it.

- [ ] **Step 3: Verify root tests still pass**

```bash
pnpm test -- --run --pool=forks
```

Expected: exits 0. Test count drops by the number of `(portal)` tests.

- [ ] **Step 4: Commit**

```bash
git commit -m "refactor(portal): delete root src/(portal) route group

Portal traffic now served by apps/portal/ via the Vercel domain swap in
Task 16. Root src/ retains only marketing + public + auth."
```

---

### Task 18: Delete re-export shims

**Files:**
- Delete: every `src/lib/<subdir>/index.ts` that contains only `export * from "@playa-os/portal-<x>/<subdir>"`.
- Delete: every `src/components/<subdir>/index.ts` shim.
- Delete: every `src/hooks/use-realtime-*.ts` shim.
- Delete: any single-file shims like `src/lib/embed/auth.ts`, `src/components/admin-nav.tsx`, etc.

**Dependencies:** Task 17.

**Verification:**
```bash
grep -rln "export \* from \"@playa-os/portal-" src/ 2>&1
# Empty output expected.

pnpm --filter @playa-os build
pnpm test -- --run --pool=forks
```
All exit 0.

**Approval Gate:** none

**Linear Sync:** Comment with deletion stat + verification commands.

- [ ] **Step 1: List all shim files**

```bash
grep -rln "^export \* from \"@playa-os/portal-" src/ | tee /tmp/shims.txt
```

- [ ] **Step 2: Delete them**

```bash
xargs git rm < /tmp/shims.txt
```

- [ ] **Step 3: Delete now-empty parent directories**

```bash
find src/lib src/components src/hooks -type d -empty -delete
```

- [ ] **Step 4: Verify root build + tests**

```bash
pnpm --filter @playa-os build && pnpm test -- --run --pool=forks
```

Both exit 0.

- [ ] **Step 5: Commit**

```bash
git add -A src/
git commit -m "refactor(portal): delete re-export shims after cutover

All portal lib/component/hook code lives in @playa-os/portal-{data,ui,infra}
now; the shims were transition aids and have no callers after the (portal)
route group deletion in Task 17."
```

---

### Task 19: Update `CLAUDE.md`

**Files:**
- Modify: `CLAUDE.md` — update the "Monorepo Structure" + "File Conventions" sections to reflect the new layout (root `src/` is no longer "the portal app").

**Dependencies:** Task 18.

**Verification:** Manual read-through. The "Monorepo Structure" table no longer claims `portal is the main app in src/`. File Conventions section reflects that `(portal)` lives at `apps/portal/src/app/`.

**Approval Gate:** none

**Linear Sync:** Comment with the diff (`git diff CLAUDE.md`).

- [ ] **Step 1: Update the Monorepo Structure table**

Replace this row + paragraph in `CLAUDE.md`:

```
| `apps/` | `docs`, `marketing`, `platform`, `portal` | Deployable Next.js apps (portal is the main app in `src/`) |
…
The root `src/` directory **is** the portal app — the primary codebase. …
```

with:

```
| `apps/` | `auth`, `docs`, `marketing`, `platform`, `portal` | Deployable Next.js apps |
…
Root `src/` now serves marketing apex + public + auth-shim routes. The portal lives in `apps/portal/`, the platform lives in `apps/platform/`, the auth surface lives in `apps/auth/`. The three workspace packages `@playa-os/portal-{data,ui,infra}` hold all shared portal code.
```

- [ ] **Step 2: Update the File Conventions section**

Replace the route-list block with:

```
Routes split by deployable:

- `apps/auth/src/app/*` — authentication surface (auth.playaos.app)
- `apps/platform/src/app/*` — platform console (app.playaos.app)
- `apps/portal/src/app/admin/*` — camp admin portal ({slug}.playaos.app/admin/*)
- `apps/portal/src/app/member/*` — camp member portal ({slug}.playaos.app/member/*)
- `src/app/(app)/(public)/*` — public (no auth, root marketing)
```

- [ ] **Step 3: Verify the changes**

```bash
git diff CLAUDE.md
```

- [ ] **Step 4: Commit**

```bash
git add CLAUDE.md
git commit -m "docs(claude-md): reflect post-Phase-2 monorepo layout

Root src/ is no longer the portal app. The portal lives in apps/portal/
and consumes the three new workspace packages."
```

---

### Task 20: Open PR3 + merge orchestration

**Files:** None.

**Dependencies:** Tasks 15–19.

**Verification:** PR3 opens; all CI green; rollback procedure tested in a scratch branch beforehand.

**Approval Gate:** **YES — this PR contains the deletion of root `src/(portal)`.** Manual approval required before merging.

**Linear Sync:** Update sub-issue + parent issue to "In Review" → "Done" upon merge.

- [ ] **Step 1: Open PR3**

```bash
gh pr create --title "feat(portal): Phase 2 PR3 — cleanup + production cutover" --body "$(cat <<'EOF'
## Summary
Phase 2 PR3 — production cutover + cleanup.

1. Finalize \`apps/portal/\` layout / middleware / error boundaries (Task 15).
2. Vercel domain swap moves \`*.playaos.app\` traffic from \`playa-os\` → \`playa-os-portal\` (Task 16). **This is the production cutover.**
3. Delete root \`src/(portal)/*\` (Task 17).
4. Delete all re-export shims under \`src/lib/*\`, \`src/components/*\`, \`src/hooks/use-realtime-*\` (Task 18).
5. Update \`CLAUDE.md\` to reflect the new layout (Task 19).

Spec: \`docs/superpowers/specs/2026-05-20-portal-extraction-phase-2-design.md\`.

## Test plan
- [x] Both \`apps/portal\` + root builds clean.
- [x] Root tests pass (sans the deleted \`(portal)/**\` tests; their replacements live in packages).
- [x] Cutover validated against staging (preview deploy).
- [ ] CI green.
- [ ] Post-merge: monitor \`playa-os-portal\` Vercel function logs for sustained traffic at expected req/min.

## Rollback
1. Re-attach \`*.playaos.app\` to \`playa-os\` in the Vercel UI (~5s).
2. If the deletion commits (Tasks 17–18) have merged: \`git revert\` them on a hotfix branch; root \`src/(portal)\` returns from history.
EOF
)"
```

- [ ] **Step 2: Final pre-merge check**

Test the rollback procedure on a scratch branch:

```bash
git checkout -b scratch/rollback-test nick/portal-extraction-phase-2
git revert --no-edit HEAD~3..HEAD
pnpm --filter @playa-os build
git checkout nick/portal-extraction-phase-2
git branch -D scratch/rollback-test
```

If the rollback test fails, fix before merging.

- [ ] **Step 3 (APPROVAL GATE): Wait for explicit user merge approval**

Post a PR comment asking for explicit "go" given the prod cutover. Do not enable auto-merge.

- [ ] **Step 4: Merge + monitor**

After approval:
```bash
gh pr merge <PR#> --squash
```

Watch `playa-os-portal` function logs for 15 minutes. Watch Sentry for new error spikes. If clean: post the final Linear comment marking the parent + sub-issues "Done".

---

## Self-review

### Spec coverage

| Spec section | Tasks covering it |
|---|---|
| Architecture diagram | Implicit across Tasks 1–18 (the diagram is the end-state). |
| 3 workspace packages (`portal-data`/`portal-ui`/`portal-infra`) | T1, T2, T3 |
| Per-package CI setup (pkg.json, tsconfig, vitest.config) | T1–T3 |
| `transpilePackages` entries in all 3 next.config.mjs files | T4 |
| Move tables (16 portal-data, 13 portal-ui, 11 portal-infra) | T6, T7, T8 |
| One-way dep graph (portal-ui → portal-data → portal-infra) | T9 (lint rule) |
| Re-export shim pattern | T5 establishes; T6–T8 apply |
| PR1 admin route copy | T10 |
| PR2 member route copy | T13 |
| Pre-PR2 audit for missed extractions | T12 |
| PR3 layout/middleware/error boundaries | T15 |
| Vercel domain swap (cutover) | T16 |
| Delete root (portal) | T17 |
| Delete shims | T18 |
| Update CLAUDE.md | T19 |
| Linear parent + 3 sub-issues | Each PR has its own sub-issue called out in Linear Sync. |

No gaps.

### Placeholder scan

- No "TBD" / "TODO" / "fill in details" anywhere.
- "Apply the Task 5 pattern" in T6, T7, T8 is not a placeholder — Task 5 contains the full 8-step pattern with concrete code, and the tables in each task list every source subdir explicitly so the engineer has complete instructions.
- Approval gates (T10, T13, T16, T20) are explicit pause-points with concrete confirmation prompts, not "consider whether to pause."

### Type / signature consistency

- Workspace package names: `@playa-os/portal-data`, `@playa-os/portal-ui`, `@playa-os/portal-infra` — used identically in every reference. (Hyphen-prefix per CLAUDE.md's namespace gotcha — `@playa-os/*` not `@playaos/*`.)
- Shim pattern: `export * from "@playa-os/portal-<x>/<subdir>";` — consistent.
- Verification commands: `pnpm --filter @playa-os/<pkg> {build,test,exec tsc --noEmit}` — same shape every time.

Plan complete.

---

## Execution Handoff

Plan saved to `docs/superpowers/plans/2026-05-20-portal-extraction-phase-2.md`. Two execution options:

**1. Subagent-Driven (recommended)** — dispatches a fresh subagent per task, two-stage review (spec compliance + code quality) between tasks, respects the approval gates at Tasks 10, 13, 16, 20.

**2. Inline Execution** — runs tasks in this session using `executing-plans` with bounded execution and approval stops at the same gates.

Which approach?
