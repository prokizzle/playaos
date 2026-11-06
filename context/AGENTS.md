# AGENTS.md

> **Why this file is here and not at the repository root.**
>
> Root `AGENTS.md` is a **tracked git symlink to `CLAUDE.md`** (mode `120000`). Writing to it would
> follow the symlink and overwrite `CLAUDE.md` — the project's 367-line canonical agent
> instruction file, referenced throughout the repo. That file already fills the AGENTS.md role.
>
> This file is the Context Mesh **supplement**: it covers the `context/` tree only. `CLAUDE.md`
> remains authoritative on everything else, and where the two disagree, `CLAUDE.md` wins.
>
> To promote this file to the root instead, see [Promoting to Root](#promoting-to-root).

## Setup Commands

- **Install**: `pnpm install` (pnpm 10.28.0, enforced via corepack)
- **Build packages first** (required on a fresh checkout before typecheck/build resolves types): `pnpm build:packages`
- **Dev**: `pnpm dev` (localhost:3000) — `pnpm dev:local` for SSL on `*.playaos.local`
- **Test**: `pnpm test` — full suite: `pnpm test -- --run --pool=forks`
- **Build**: `pnpm run build`
- **Lint**: `npx biome check` (**not** `pnpm lint`); `npx biome check --write` to fix
- **Typecheck**: `pnpm typecheck:all`
- **E2E**: `pnpm test:e2e`
- **DB schema**: `pnpm db:pull` after migrations, then apply post-pull fixes

Per-app builds before opening a PR (Turbopack is stricter than the dev compiler):

| Touched | Run |
|---|---|
| `apps/portal/**`, `packages/ui*` | `pnpm --filter @playa-os/portal run build` |
| `apps/platform/**` | `pnpm --filter @playa-os/platform run build` |
| `services/api/**` | `pnpm --filter @playa-os/api run build` |
| root marketing | `pnpm run build` |

## Code Style

- **Biome**: 2 spaces, 120 cols, double quotes, semicolons, trailing commas, `@/*` path aliases
- **TypeScript**: no `any`; prefer `interface` for objects; avoid `!`; real null checks
- **Naming**: PascalCase components, camelCase functions/vars, UPPER_SNAKE constants, kebab-case util files
- **React**: Server Components by default; `"use client"` only when needed; `className` not inline styles
- **Namespaces**: `@playaos/*` (no hyphen) = published; `@playa-os/*` (hyphen) = internal. Easy to mix up.
- Follow patterns from `@context/knowledge/patterns/`

## Context Files to Load

**Hard gate:** do not edit product/schema/MCP code for a behavioural change until you have
loaded the framework + project intent + matching feature file in this task, and named them
in the plan. Path→feature map: `.cursor/rules/context-mesh.mdc`.

Before starting any work:

- `@context/.context-mesh-framework.md` (always — the separation rules)
- `@context/intent/project-intent.md` (always)
- `@context/intent/feature-*.md` (for the feature you are touching)
- `@context/decisions/*.md` (relevant decisions)
- `@context/knowledge/patterns/*.md` (patterns to follow)
- `@context/knowledge/anti-patterns/*.md` (mistakes that have already happened here)

Also authoritative, and **not** superseded by `context/`:

- `CLAUDE.md` — canonical operating instructions (includes a Context Mesh section)
- `docs/decisions/` — the real ADR log
- `.cursor/rules/context-mesh.mdc` — always-apply load/update obligations + DoD hard gate
- `.cursor/rules/*.mdc` — per-topic implementation rules
- `llms.txt` — product and capability guide

Local warn hooks (gitignored `*.local.md`, install on each machine):

- `.claude/hookify.context-mesh-update-required.local.md` — fires on product-path edits
- `.claude/hookify.context-mesh-done-check.local.md` — fires when a turn sounds like delivery

Copy from `context/agents/context-mesh-hooks.md` if missing.

## Project Structure

```
root/
├── CLAUDE.md              canonical agent instructions (AGENTS.md → symlink to this)
├── llms.txt               product guide
├── apps/                  portal, platform, auth, docs, status, wafflecamp, brc-pickleball-club, wafflecamp-mobile
├── packages/              db, portal-{auth,data,infra,ui}, casl, queue, shared, ui kit, SDKs
├── services/              api, workers, ai
├── docs/decisions/        70 ADRs — the decision log
├── supabase/migrations/   schema migrations
└── context/
    ├── .context-mesh-framework.md
    ├── AGENTS.md          this file
    ├── intent/            project intent + 13 feature files
    ├── decisions/         index over docs/decisions (015 files)
    ├── knowledge/
    │   ├── patterns/      13 patterns, with real code from this repo
    │   └── anti-patterns/ 7 anti-patterns, each from a real defect
    ├── agents/
    └── evolution/changelog.md
```

## AI Agent Rules

### Always

- Load context before implementing
- Follow decisions in `@context/decisions/` and `docs/decisions/`
- Use patterns from `@context/knowledge/patterns/`
- Scope every tenant query to `orgId` — including JOIN conditions and helpers
  (exception: global public reference tables such as `bm_*` — see decision 014)
- Prefer `@playa-os/db/schema/<domain>` imports over the mega-barrel
- Resolve identity from the session, never from form input or an unverified header
- Derive the camp year from data, never from the server clock
- Revalidate through `invalidate.*`, never `revalidatePath()` directly
- Update context after any change

### Never

- Ignore a documented decision (supersede it explicitly instead)
- Use anything in `@context/knowledge/anti-patterns/`
- Leave context stale after a change
- Reintroduce `@clerk/*` (fully removed — use `requireOrgContext()`)
- Add tRPC procedures (frozen — REST `/api/v1` is canonical)
- Reintroduce a third-party CMS (Storyblok / Payload / Sanity / Contentful)
- Add `Co-Authored-By` lines to commits
- Merge a PR by hand — arm auto-merge instead: `gh pr merge <num> --auto --squash`. Graphite and the `merge-queue` label are gone (2026-08-04)
- Key browser-reachable RLS only on `current_org_id()` — session tokens omit that claim

### Testing

- Run the **whole affected suite**, not just the tests you wrote. Adding a
  `@playa-os/portal-data/queries/**` import to a layout or page breaks sibling render tests that
  do not mock it — this has surfaced in CI twice.
- Model the real caller, not the API. A test that sends what no browser sends will pass while the
  feature is broken.
- When a test pins a regression, verify it **fails** against the old behaviour. A green test that
  would also pass on the bug proves nothing.

### After Any Changes (Critical)

- Update the relevant feature intent if behaviour changed — **required**, not optional when UX/status/API contracts change
- Add/update a `context/decisions/` index when the technical approach changed (ADR lives in `docs/decisions/`)
- Bidirectional links: feature ↔ decision ↔ pattern. One-way links are a bug
- Add `Outcomes` to a decision file if the approach differed from what was recorded
- Add a changelog fragment in `context/evolution/changelog.d/` (one file per change; `changelog.md` is a frozen archive)
- Record a new anti-pattern if a mistake is likely to recur
- **Changelog-only is incomplete** when a matching `intent/feature-*.md` exists — update the feature too

## Definition of Done (Build Phase)

- [ ] Mesh files for this area were loaded *before* implementation (or change was trivial)
- [ ] ADR exists before implementation (in `docs/decisions/`) where the change is ADR-shaped
- [ ] Code follows documented patterns
- [ ] Decisions respected
- [ ] Tests passing — full affected suite, not the diff's slice
- [ ] `npx biome check` clean
- [ ] Typecheck clean
- [ ] Affected app builds locally
- [ ] Matching feature intent updated (or explicitly unchanged with reason)
- [ ] Decision index + bidirectional links when approach changed
- [ ] Changelog updated

## Promoting to Root

Only if you want `AGENTS.md` to be a real file rather than a pointer to `CLAUDE.md`. This changes
tracked git state and detaches `AGENTS.md` from `CLAUDE.md`, so agents reading `AGENTS.md` would
stop seeing the canonical instructions unless this file absorbs them first.

```bash
git rm --cached AGENTS.md && rm AGENTS.md
cp context/AGENTS.md AGENTS.md
```

The safer alternative — and the current arrangement — is to leave the symlink alone and let
`CLAUDE.md` stay canonical, with this file as the Context Mesh supplement.

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-08-11 (hard gates + hookify install notes after camp_has mesh miss)
- **Status**: Active
- **Note**: Supplement to `CLAUDE.md`, which remains authoritative.
