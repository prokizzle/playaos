# Auth App + Clerk-MITM Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `/linear-superpowers subagent-driven-development` (recommended) or `/linear-superpowers executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every task includes Dependencies, Verification, Approval Gate, and Linear Sync instructions.

**Goal:** Extract auth into a dedicated app at `auth.playaos.app` that serves both internal services (via Clerk session cookie) and external SDK consumers (via PKCE code-exchange + short-lived ES256 JWTs).

**Architecture:** New `apps/auth/` Next.js app + new `packages/auth/` server-only verifier package. Per-camp branded login at `/c/{slug}/login`. Public OAuth clients use PKCE-only; confidential clients add `client_secret`. JWTs signed with ES256, public keys served via JWKS. Refresh tokens rotate with chain-only reuse detection backed by a `security_events` audit log.

**Tech Stack:** Next.js 16 (App Router), TypeScript, Drizzle ORM, Postgres (Supabase), Clerk (auth backing store), `jose` v5+ (JWT), Biome (lint/format), Vitest, Playwright.

**Linear:** [PLA-490](https://linear.app/feelingmindful/issue/PLA-490)
**ADR:** [ADR-014](../../decisions/014-auth-app-clerk-mitm.md)
**Design doc:** [2026-05-16-auth-app-design.md](../../plans/2026-05-16-auth-app-design.md)

---

## Scope

This plan covers all three phases of the rollout. Each phase ships independently and is independently revertible.

| Phase | Scope | Risk |
|---|---|---|
| 1 | Stand up `apps/auth` + `packages/auth` + schema + register-client UI + SDK integration. Internal apps untouched. | Low — additive only. |
| 2 | Internal apps' login routes 302 to `auth.playaos.app/c/{slug}/login`. Gated by `NEXT_PUBLIC_AUTH_APP_ENABLED`. | Medium — user-visible flow change. Env flag rollback. |
| 3 | Delete deprecated `src/app/(app)/(auth)/login/*` routes. Remove flag. | Low — code deletion. |

**Phase 1 is blocked on the threat-model writeup** landing as a comment on PLA-490 (per its acceptance criteria). The writeup is not a code task and is not included here; it should be drafted in parallel and posted before T15 (login page) merges.

## File structure

### New files

```
apps/auth/                                           ← NEW Next.js app
  package.json
  next.config.mjs
  tsconfig.json
  src/app/
    layout.tsx
    page.tsx                                         ← neutral PlayaOS landing
    not-found.tsx                                    ← unknown slug fallback
    c/[slug]/
      layout.tsx                                     ← reads branding, sets CSS vars
      login/page.tsx
      login/login-form.tsx                           ← client component
      login/sso-callback/page.tsx
      sign-up/page.tsx
    api/auth/v1/
      exchange/route.ts                              ← POST code → JWT
      refresh/route.ts                               ← POST refresh → new JWT
      userinfo/route.ts                              ← GET with Bearer → profile
    .well-known/jwks.json/route.ts                   ← public-keys endpoint
  src/lib/
    branding.ts                                      ← orgs.auth_* → BrandingProps
    exchange.ts                                      ← code issuance + single-use redemption
    refresh.ts                                       ← rotation + reuse detection
    jwt.ts                                           ← issuePlayaOSToken (ES256)
    pkce.ts                                          ← S256 challenge verify
    rate-limit.ts                                    ← reuses pattern from PLA-481
    oauth-client.ts                                  ← public/confidential validation

packages/auth/                                       ← EXISTING package; extended with the verifier
  package.json                                       ← Existing. Add `jose` to deps in T3.
  tsconfig.json                                      ← Existing. Unchanged.
  src/
    index.ts                                         ← Existing. APPEND verifier exports; do NOT delete authMiddleware/auth/etc.
    middleware.ts                                    ← Existing. Unchanged.
    server.ts                                        ← Existing. Unchanged.
    errors.ts                                        ← Existing. Unchanged.
    types.ts                                         ← NEW: TokenClaims, ScopeName, VerifyOptions, VerifyResult
    verify.ts                                        ← NEW: verifyPlayaOSToken (strict ES256)
    jwks-client.ts                                   ← NEW: cached JWKS fetcher

# Root src/ additions (admin UI for client registration)
src/app/(app)/(portal)/admin/settings/integrations/
  page.tsx                                           ← list + create OAuth clients
  oauth-clients-table.tsx
  create-client-form.tsx
  actions.ts                                         ← server actions (create/revoke)

# Shared package additions
packages/react/src/
  PlayaOSLogin.tsx                                   ← browser public-client component
  usePlayaOSAuth.ts                                  ← hook reading idToken from memory
packages/api-client/src/
  exchange.ts                                        ← server-side confidential helper

# Supabase migrations (numbered in sequence with existing)
supabase/migrations/NNN_auth_app_schema.sql
```

### Modified files

| Path | What changes |
|---|---|
| `pnpm-workspace.yaml` | Add `apps/auth` and `packages/auth` to workspaces |
| `packages/db/src/schema/schema.ts` | Add the new tables after `pnpm db:pull` regenerates them (post-pull fixes per CLAUDE.md `db:pull` notes) |
| `packages/db/src/schema/relations.ts` | Drizzle relations for `oauth_clients` ↔ `orgs`, `exchange_codes` ↔ `oauth_clients`, etc. |
| `packages/react/package.json` | Add export for `PlayaOSLogin` |
| `packages/api-client/package.json` | Add export for confidential-client helper |
| `next.config.mjs` (root) | Add `@playa-os/auth` to `transpilePackages` |
| `.github/workflows/ci.yml` | Add `apps/auth` build to the build matrix per CLAUDE.md ("CI Build now runs portal/platform/marketing/api builds on every PR") |
| `src/app/(app)/(auth)/login/page.tsx` | **Phase 2:** server-side 302 redirect to auth.playaos.app, gated by `NEXT_PUBLIC_AUTH_APP_ENABLED` |
| (same path) | **Phase 3:** deletion |

---

# Phase 1 — Stand up auth.playaos.app

Each task in Phase 1 is one PR or a clearly-delimited commit. Verification runs locally; CI runs the same commands per `.github/workflows/ci.yml`.

## Task 1: Scaffold `apps/auth` Next.js app

**Files:**
- Create: `apps/auth/package.json`
- Create: `apps/auth/next.config.mjs`
- Create: `apps/auth/tsconfig.json`
- Create: `apps/auth/src/app/layout.tsx`
- Create: `apps/auth/src/app/page.tsx`
- Modify: `pnpm-workspace.yaml` (add `apps/auth` to `packages:`)

**Dependencies:** None

**Verification:** `pnpm --filter @playa-os/auth-app run build` exits 0 with at least one route in the output.

**Approval Gate:** none

**Linear Sync:** Comment on PLA-490 with build output and the new Vercel project URL once provisioned. Do not mark PLA-490 done — many sub-tasks remain.

- [ ] **Step 1: Write `apps/auth/package.json`**

```json
{
  "name": "@playa-os/auth-app",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "next dev -p 3002",
    "build": "next build",
    "start": "next start -p 3002",
    "test": "vitest run"
  },
  "dependencies": {
    "next": "16.2.4",
    "react": "^19",
    "react-dom": "^19",
    "@clerk/nextjs": "^7",
    "@playa-os/db": "workspace:*",
    "@playa-os/auth": "workspace:*",
    "@playaos/ui-kit": "workspace:*",
    "drizzle-orm": "^0.39.0",
    "jose": "^5.9.0",
    "zod": "^3.23.0"
  },
  "devDependencies": {
    "@types/node": "^20",
    "@types/react": "^19",
    "@types/react-dom": "^19",
    "typescript": "^5",
    "vitest": "^2"
  }
}
```

- [ ] **Step 2: Write `apps/auth/next.config.mjs`**

```js
/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@playa-os/db", "@playa-os/auth", "@playaos/ui-kit", "@playaos/ui-default", "@playaos/ui"],
  experimental: { typedRoutes: true },
};
export default nextConfig;
```

- [ ] **Step 3: Write `apps/auth/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "baseUrl": ".",
    "paths": { "@/*": ["./src/*"] },
    "plugins": [{ "name": "next" }]
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

- [ ] **Step 4: Write `apps/auth/src/app/layout.tsx`**

```tsx
import "../../../portal/src/app/globals.css";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="playaos">
      <body>{children}</body>
    </html>
  );
}
```

- [ ] **Step 5: Write `apps/auth/src/app/page.tsx`** (placeholder neutral surface)

```tsx
export default function NeutralAuthPage() {
  return (
    <main className="flex min-h-screen items-center justify-center">
      <p className="text-base-content">Sign in via your camp&apos;s subdomain.</p>
    </main>
  );
}
```

- [ ] **Step 6: Add to `pnpm-workspace.yaml`**

Add `apps/auth` under `packages:` (alongside existing `apps/portal`, `apps/platform`, etc.).

- [ ] **Step 7: Install + build**

```bash
pnpm install
pnpm --filter @playa-os/auth-app run build
```

Expected: build completes; one route at `/` is statically generated.

- [ ] **Step 8: Commit**

```bash
git add apps/auth/ pnpm-workspace.yaml pnpm-lock.yaml
git commit -m "feat(auth-app): scaffold apps/auth (PLA-490)"
```

---

## Task 2: Generate ES256 keypair, set up env

**Files:**
- Create: `apps/auth/scripts/generate-keys.ts`
- Modify: `apps/auth/.env.example`
- Modify: `apps/auth/package.json` (add `generate:keys` script)

**Dependencies:** Task 1

**Verification:** `pnpm --filter @playa-os/auth-app run generate:keys` writes a key pair to stdout in the documented format; `node` can parse both halves.

**Approval Gate:** **Security review required** — the key generation script and env distribution path get a second pair of eyes before merging. The private key is shipped to `apps/auth` env only; the public key goes to `packages/auth/verify.ts` consumers.

**Linear Sync:** Comment on PLA-490 with the JWKS-endpoint URL and key-rotation plan once keys are provisioned in production.

- [ ] **Step 1: Write the keygen script**

```ts
// apps/auth/scripts/generate-keys.ts
import { generateKeyPair, exportJWK, exportPKCS8 } from "jose";

async function main() {
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = `auth-${new Date().toISOString().slice(0, 10)}`;
  publicJwk.alg = "ES256";
  publicJwk.use = "sig";
  const privatePem = await exportPKCS8(privateKey);

  console.log("=== PUBLIC JWK (set AUTH_JWT_PUBLIC_JWK in apps/auth env) ===");
  console.log(JSON.stringify(publicJwk));
  console.log("\n=== PRIVATE KEY (set AUTH_JWT_PRIVATE_KEY in apps/auth env) ===");
  console.log(privatePem);
}
main().catch(console.error);
```

- [ ] **Step 2: Add to package.json scripts**

```json
"scripts": {
  "generate:keys": "tsx scripts/generate-keys.ts"
}
```

(Also add `tsx` to devDependencies if not already present at root.)

- [ ] **Step 3: Write `apps/auth/.env.example`**

```
# ES256 private key in PKCS8 PEM. Generated via `pnpm run generate:keys`.
# DO NOT COMMIT a real value.
AUTH_JWT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----"

# Current kid; rotates when keys rotate.
AUTH_JWT_KID="auth-2026-05-16"

# Issuer URL; used in iss claim and aud validation in consumers.
AUTH_JWT_ISSUER="https://auth.playaos.app"

# Public JWK (single key for the kid above) served at /.well-known/jwks.json.
AUTH_JWT_PUBLIC_JWK='{"kty":"EC","crv":"P-256","x":"...","y":"...","kid":"auth-2026-05-16","alg":"ES256","use":"sig"}'

# Clerk publishable + secret (same as portal/platform).
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY="pk_live_..."
CLERK_SECRET_KEY="sk_live_..."

# Database (same Drizzle setup as the rest of the monorepo).
DATABASE_URL="postgresql://..."
```

- [ ] **Step 4: Run the script and verify both halves**

```bash
pnpm --filter @playa-os/auth-app run generate:keys
```

Expected: prints a JWK block and a PEM block. Save both to a local scratch file for the next task.

- [ ] **Step 5: Commit**

```bash
git add apps/auth/scripts/ apps/auth/.env.example apps/auth/package.json pnpm-lock.yaml
git commit -m "feat(auth-app): ES256 keypair generation script + env template (PLA-490)"
```

---

## Task 3: Extend the existing `packages/auth` with the JWT verifier (types + verify shell)

**Important pre-read:** `packages/auth` already exists in the workspace and exports `authMiddleware`, `auth`, `currentUser`, `AuthError`, `OrgContextError`, `ProfileNotFoundError`, `createRouteMatcher` (used by `apps/platform/src/middleware.ts:1`). This task **extends** the package, it does NOT replace it. Do not overwrite `index.ts`, `middleware.ts`, `server.ts`, or `errors.ts`.

**Files:**
- Modify: `packages/auth/package.json` (add `jose` to deps)
- Create: `packages/auth/src/types.ts`
- Create: `packages/auth/src/verify.ts` (stub — full impl in T10)
- Create: `packages/auth/src/jwks-client.ts` (stub — full impl in T10)
- Modify: `packages/auth/src/index.ts` (append new exports; do NOT delete existing ones)

**Dependencies:** Task 1

**Verification:** `pnpm --filter @playa-os/auth run typecheck` passes; `import { authMiddleware, verifyPlayaOSToken } from "@playa-os/auth"` resolves in a smoke-test file.

**Approval Gate:** none

**Linear Sync:** Note in PLA-490 that the verifier additions live alongside the existing Clerk middleware utilities; full verification logic lands in T10.

- [ ] **Step 1: Add `jose` to `packages/auth/package.json` dependencies**

Read the existing `package.json` first. Add `"jose": "^5.9.0"` to the `dependencies` object (alongside `@clerk/backend`, `@clerk/nextjs`, `@playa-os/shared`). Do not change `name`, `main`, `types`, `exports`, or `scripts` — they're already configured.

```bash
pnpm --filter @playa-os/auth add jose@^5.9.0
```

- [ ] **Step 2: Create `packages/auth/src/types.ts`**

```ts
export type ScopeName = "embed";

export interface TokenClaims {
  sub: string;          // profileId
  org: string;          // orgId
  role: "applicant" | "member" | "admin" | "super_admin";
  scope: ScopeName;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}

// Discriminated union enforces that every caller is EITHER asserting an expected
// audience (the safe default) OR explicitly opting into the audience-check bypass
// (allowed only for /userinfo — the bypass is grep-auditable via the literal
// `_unsafe_skip_audience_check` token).
// XOR shape: `never` on the opposite property forces mutual exclusivity. A literal
// object containing BOTH would be `{ expectedAud: string; _unsafe_skip_audience_check: never }`
// — assigning `true` to a `never` type is a compile error. TypeScript will then refuse
// `{ expectedAud: "...", _unsafe_skip_audience_check: true }`.
export type VerifyOptions =
  | { expectedAud: string; _unsafe_skip_audience_check?: never }   // Standard mode.
  | { expectedAud?: never; _unsafe_skip_audience_check: true };    // /userinfo only.

export type VerifyResult =
  | { ok: true; claims: TokenClaims }
  | { ok: false; reason:
      | "invalid_signature"
      | "expired"
      | "wrong_aud"
      | "wrong_iss"
      | "malformed"
      | "ttl_exceeds_max"                            // Defense-in-depth: rejects tokens issued with
                                                     // `exp - iat > MAX_TTL_SECONDS` (catches an
                                                     // accidental large-TTL issuance bug at the verifier).
    };
```

- [ ] **Step 3: Create `packages/auth/src/verify.ts`** (stub — full impl in T10)

```ts
import type { VerifyOptions, VerifyResult } from "./types";

export async function verifyPlayaOSToken(_jwt: string, _opts: VerifyOptions): Promise<VerifyResult> {
  return { ok: false, reason: "malformed" };
}
```

- [ ] **Step 4: Create `packages/auth/src/jwks-client.ts`** (stub — full impl in T10)

```ts
export async function fetchJwks(): Promise<{ keys: object[] }> {
  return { keys: [] };
}

export function _clearJwksCacheForTests() {
  // no-op until T10 implements caching
}
```

- [ ] **Step 5: Append new exports to `packages/auth/src/index.ts`** (do NOT delete the existing exports — `apps/platform/src/middleware.ts` imports `authMiddleware` from this file)

Existing file:
```ts
// @playa-os/auth — Clerk auth utilities
export { AuthError, OrgContextError, ProfileNotFoundError } from "./errors";
export type { AuthMiddlewareOptions } from "./middleware";
export { authMiddleware, createRouteMatcher } from "./middleware";
export { auth, currentUser } from "./server";
```

After this task, the file becomes:
```ts
// @playa-os/auth — Clerk auth utilities + PlayaOS JWT verifier (PLA-490).
// Server-only; no client-side imports.
export { AuthError, OrgContextError, ProfileNotFoundError } from "./errors";
export type { AuthMiddlewareOptions } from "./middleware";
export { authMiddleware, createRouteMatcher } from "./middleware";
export { auth, currentUser } from "./server";

// PlayaOS IdP JWT verifier (added in PLA-490). Full implementation lands in T10.
export { verifyPlayaOSToken } from "./verify";
export type { TokenClaims, VerifyOptions, VerifyResult, ScopeName } from "./types";
```

- [ ] **Step 6: Typecheck**

```bash
pnpm --filter @playa-os/auth run typecheck
pnpm typecheck:all   # also verifies apps/platform still resolves authMiddleware
```

- [ ] **Step 7: Commit**

```bash
git add packages/auth/
git commit -m "feat(auth): add JWT verifier stubs to existing @playa-os/auth (PLA-490)"
```

- [ ] **Step 7: Commit**

```bash
git add packages/auth/ pnpm-workspace.yaml pnpm-lock.yaml
git commit -m "feat(auth): scaffold @playa-os/auth verifier package (PLA-490)"
```

---

## Task 4: Migration — `orgs.auth_*` columns

**Files:**
- Create: `supabase/migrations/<timestamp>_orgs_auth_branding.sql`

**Dependencies:** None (DB-only task)

**Verification:** `supabase db push` succeeds; `pnpm db:pull` regenerates schema; columns appear in `packages/db/src/schema/schema.ts`.

**Approval Gate:** **Schema review** — multi-tenant column additions on the `orgs` table per CLAUDE.md ADR triggers. ADR-014 covers the decision; this PR description should link to it.

**Linear Sync:** Comment on PLA-490 with the migration filename and `db:pull` diff summary.

- [ ] **Step 1: Generate the migration**

```bash
supabase migration new orgs_auth_branding
```

- [ ] **Step 2: Write the migration SQL**

```sql
ALTER TABLE orgs ADD COLUMN auth_logo_url text;
ALTER TABLE orgs ADD COLUMN auth_primary_color text;
ALTER TABLE orgs ADD COLUMN auth_legal_copy text;
ALTER TABLE orgs ADD COLUMN auth_custom_domain text UNIQUE;
ALTER TABLE orgs ADD COLUMN auth_show_powered_by boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN orgs.auth_logo_url IS 'Per-camp branding logo for auth.playaos.app login pages.';
COMMENT ON COLUMN orgs.auth_custom_domain IS 'Optional CNAME like auth.brcpickleball.com. Branding-only; does not solve cookie sharing.';
```

- [ ] **Step 3: Apply locally**

```bash
supabase db push
```

- [ ] **Step 4: Regenerate Drizzle schema**

```bash
pnpm db:pull
```

Apply post-pull fixes per CLAUDE.md.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/ packages/db/src/schema/schema.ts
git commit -m "feat(db): add orgs.auth_* branding columns (PLA-490)"
```

---

## Task 5: Migration — `oauth_clients` table

**Files:**
- Create: `supabase/migrations/<timestamp>_oauth_clients.sql`

**Dependencies:** Task 4

**Verification:** `oauth_clients` exists with the right shape; `oauth_clients_org_id_idx` index present.

**Approval Gate:** Schema review.

**Linear Sync:** Comment with the migration filename.

- [ ] **Step 1: Generate + write SQL**

```sql
CREATE TABLE oauth_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  client_id text NOT NULL UNIQUE,
  client_secret_hash text,
  type text NOT NULL CHECK (type IN ('public', 'confidential')),
  redirect_uris text[] NOT NULL,
  name text NOT NULL,
  requires_short_session boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  CHECK (
    (type = 'public' AND client_secret_hash IS NULL) OR
    (type = 'confidential' AND client_secret_hash IS NOT NULL)
  )
);

CREATE INDEX oauth_clients_org_id_idx ON oauth_clients(org_id);
CREATE INDEX oauth_clients_client_id_idx ON oauth_clients(client_id) WHERE revoked_at IS NULL;
```

- [ ] **Step 2: Apply + pull + commit (same pattern as T4).**

---

## Task 6: Migration — `exchange_codes` table

**Files:**
- Create: `supabase/migrations/<timestamp>_exchange_codes.sql`

**Dependencies:** Task 5

**Verification:** Table exists; partial index on un-redeemed rows present.

**Approval Gate:** Schema review.

**Linear Sync:** Migration filename.

```sql
CREATE TABLE exchange_codes (
  code text PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES oauth_clients(client_id),
  code_challenge text NOT NULL,
  return_to text NOT NULL,
  expires_at timestamptz NOT NULL,
  redeemed_at timestamptz,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX exchange_codes_active_idx ON exchange_codes(code, expires_at)
  WHERE redeemed_at IS NULL;
```

Apply, pull, commit.

---

## Task 7: Migration — `refresh_tokens` table

**Files:**
- Create: `supabase/migrations/<timestamp>_refresh_tokens.sql`

**Dependencies:** Task 5

**Verification:** Table + `parent_id` self-reference exists.

**Approval Gate:** Schema review.

**Linear Sync:** Migration filename.

```sql
CREATE TABLE refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES oauth_clients(client_id),
  parent_id uuid REFERENCES refresh_tokens(id),
  used_at timestamptz,
  invalidated_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX refresh_tokens_chain_idx ON refresh_tokens(parent_id)
  WHERE invalidated_at IS NULL;
CREATE INDEX refresh_tokens_profile_client_idx ON refresh_tokens(profile_id, client_id, expires_at);
```

Apply, pull, commit.

---

## Task 8: Migration — `security_events` table

**Files:**
- Create: `supabase/migrations/<timestamp>_security_events.sql`

**Dependencies:** Task 5

**Verification:** Table exists.

**Approval Gate:** Schema review.

**Linear Sync:** Migration filename.

```sql
CREATE TABLE security_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  profile_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  client_id text REFERENCES oauth_clients(client_id),
  event_type text NOT NULL,
  metadata jsonb,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX security_events_org_id_idx ON security_events(org_id, created_at DESC);
```

Apply, pull, commit.

---

## Task 9: Drizzle schema reconciliation + relations

**Files:**
- Modify: `packages/db/src/schema/schema.ts` (post-pull fixes per CLAUDE.md)
- Modify: `packages/db/src/schema/relations.ts` (new relations)

**Dependencies:** Tasks 4–8

**Verification:** `pnpm --filter @playa-os/db run build` compiles cleanly; `pnpm typecheck:all` passes.

**Approval Gate:** none

**Linear Sync:** Confirm schema sync passes in CI.

- [ ] **Step 1: Run `pnpm db:pull`** (already done in T4–T8 if they were sequential; rerun to consolidate).

- [ ] **Step 2: Apply post-pull fixes** per CLAUDE.md:
  - `.default(')` → `.default("")` if present
  - Re-add `orgId` to any views that lost it
  - `unknown("email")` for citext → `citext("email")` from `./citext`

- [ ] **Step 3: Add relations**

```ts
// packages/db/src/schema/relations.ts (extend the file)
export const oauthClientsRelations = relations(oauthClients, ({ one, many }) => ({
  org: one(orgs, { fields: [oauthClients.orgId], references: [orgs.id] }),
  exchangeCodes: many(exchangeCodes),
  refreshTokens: many(refreshTokens),
}));

export const exchangeCodesRelations = relations(exchangeCodes, ({ one }) => ({
  org: one(orgs, { fields: [exchangeCodes.orgId], references: [orgs.id] }),
  profile: one(profiles, { fields: [exchangeCodes.profileId], references: [profiles.id] }),
  oauthClient: one(oauthClients, {
    fields: [exchangeCodes.clientId],
    references: [oauthClients.clientId],
  }),
}));

export const refreshTokensRelations = relations(refreshTokens, ({ one, many }) => ({
  org: one(orgs, { fields: [refreshTokens.orgId], references: [orgs.id] }),
  profile: one(profiles, { fields: [refreshTokens.profileId], references: [profiles.id] }),
  oauthClient: one(oauthClients, {
    fields: [refreshTokens.clientId],
    references: [oauthClients.clientId],
  }),
  parent: one(refreshTokens, {
    fields: [refreshTokens.parentId],
    references: [refreshTokens.id],
    relationName: "rotation_chain",
  }),
  children: many(refreshTokens, { relationName: "rotation_chain" }),
}));

export const securityEventsRelations = relations(securityEvents, ({ one }) => ({
  org: one(orgs, { fields: [securityEvents.orgId], references: [orgs.id] }),
  profile: one(profiles, { fields: [securityEvents.profileId], references: [profiles.id] }),
  oauthClient: one(oauthClients, {
    fields: [securityEvents.clientId],
    references: [oauthClients.clientId],
  }),
}));
```

- [ ] **Step 4: Typecheck**

```bash
pnpm --filter @playa-os/db run build
pnpm typecheck:all
```

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/schema/
git commit -m "feat(db): drizzle relations for auth-app tables (PLA-490)"
```

---

## Task 10: `packages/auth/verify.ts` — strict ES256 verifier (TDD)

**Files:**
- Create: `packages/auth/src/verify.test.ts`
- Modify: `packages/auth/src/verify.ts`
- Create: `packages/auth/src/jwks-client.ts`

**Dependencies:** Task 3

**Verification:** `pnpm --filter @playa-os/auth test` — all nine test cases pass. The discriminated-union invariant is enforced separately by tsc (typecheck:all).

**Approval Gate:** **Security review** — this is the canonical token verifier. PR description must include the threat-model writeup link.

**Linear Sync:** Once merged, mark "verifier" sub-task in PLA-490 description as complete; comment with `npx vitest --filter packages/auth` results.

- [ ] **Step 1: Write the failing test**

```ts
// packages/auth/src/verify.test.ts
import { describe, expect, it, beforeAll, vi } from "vitest";
import { generateKeyPair, SignJWT, exportJWK, type KeyLike } from "jose";

// vi.mock() MUST be at module top level — Vitest's static analysis hoists it above
// all imports. If we placed it inside beforeAll(), the verifyPlayaOSToken import below
// would have already bound to the REAL fetchJwks before the mock could intercept it.
vi.mock("./jwks-client", () => ({
  fetchJwks: vi.fn(),
}));

import { verifyPlayaOSToken } from "./verify";
import { fetchJwks } from "./jwks-client";

const ISSUER = "https://auth.playaos.app";
const AUD = "org-1";
const KID = "test-kid";

let privateKey: KeyLike;
let publicJwk: object;

beforeAll(async () => {
  const kp = await generateKeyPair("ES256", { extractable: true });
  privateKey = kp.privateKey;
  publicJwk = { ...(await exportJWK(kp.publicKey)), kid: KID, alg: "ES256", use: "sig" };
  // Configure the already-mocked fetchJwks to return the freshly-generated public key.
  vi.mocked(fetchJwks).mockResolvedValue({ keys: [publicJwk] });
});

async function signToken(payload: object, opts: { exp?: number; alg?: string } = {}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ scope: "embed", role: "member", ...payload })
    .setProtectedHeader({ alg: opts.alg ?? "ES256", kid: KID })
    .setIssuer(ISSUER)
    .setAudience(AUD)
    .setSubject("profile-1")
    .setIssuedAt(now)
    .setExpirationTime(opts.exp ?? now + 60)
    .sign(privateKey);
}

describe("verifyPlayaOSToken", () => {
  it("accepts a valid ES256 token with matching aud", async () => {
    const token = await signToken({ org: AUD });
    const r = await verifyPlayaOSToken(token, { expectedAud: AUD });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.claims.sub).toBe("profile-1");
      expect(r.claims.org).toBe(AUD);
      expect(r.claims.scope).toBe("embed");
    }
  });

  it("rejects a token whose aud does not match expectedAud", async () => {
    const token = await signToken({ org: AUD });
    const r = await verifyPlayaOSToken(token, { expectedAud: "org-OTHER" });
    expect(r).toEqual({ ok: false, reason: "wrong_aud" });
  });

  it("rejects an expired token", async () => {
    // exp must be past the 30s clockTolerance set in verify.ts; use -60 to be safely outside.
    const token = await signToken({ org: AUD }, { exp: Math.floor(Date.now() / 1000) - 60 });
    const r = await verifyPlayaOSToken(token, { expectedAud: AUD });
    expect(r).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects alg: none", async () => {
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({ sub: "x", aud: AUD, iss: ISSUER, exp: 9999999999 })).toString("base64url");
    const r = await verifyPlayaOSToken(`${header}.${payload}.`, { expectedAud: AUD });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("invalid_signature");
  });

  it("rejects a token signed with HS256 (algorithm-confusion guard)", async () => {
    const token = await new SignJWT({ org: AUD, scope: "embed", role: "member" })
      .setProtectedHeader({ alg: "HS256", kid: KID })
      .setIssuer(ISSUER).setAudience(AUD).setSubject("profile-1")
      .setIssuedAt().setExpirationTime("1m")
      .sign(new TextEncoder().encode("attacker-secret"));
    const r = await verifyPlayaOSToken(token, { expectedAud: AUD });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("invalid_signature");
  });

  it("rejects a token with wrong issuer", async () => {
    const token = await new SignJWT({ org: AUD, scope: "embed", role: "member" })
      .setProtectedHeader({ alg: "ES256", kid: KID })
      .setIssuer("https://attacker.example.com").setAudience(AUD).setSubject("profile-1")
      .setIssuedAt().setExpirationTime("1m").sign(privateKey);
    const r = await verifyPlayaOSToken(token, { expectedAud: AUD });
    expect(r).toEqual({ ok: false, reason: "wrong_iss" });
  });

  it("accepts any aud when _unsafe_skip_audience_check is true (still enforces sig/iss/exp)", async () => {
    const token = await signToken({ org: "some-other-org" });
    const r = await verifyPlayaOSToken(token, { _unsafe_skip_audience_check: true });
    expect(r.ok).toBe(true);
    if (r.ok) {
      // Caller is responsible for inspecting claims.org and trusting it (the signature check
      // ensures it wasn't forged). This mode is for /userinfo only — never use for embed APIs.
      expect(r.claims.org).toBe("some-other-org");
    }
  });

  it("still rejects expired token when _unsafe_skip_audience_check is true", async () => {
    // exp must be past the 30s clockTolerance set in verify.ts; use -60 to be safely outside.
    const token = await signToken({ org: AUD }, { exp: Math.floor(Date.now() / 1000) - 60 });
    const r = await verifyPlayaOSToken(token, { _unsafe_skip_audience_check: true });
    expect(r).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects tokens whose exp - iat exceeds MAX_TTL_SECONDS (defense-in-depth)", async () => {
    // Sign a token with TTL = 24h, far over the 900s ceiling.
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({ org: AUD, scope: "embed", role: "member" })
      .setProtectedHeader({ alg: "ES256", kid: KID })
      .setIssuer(ISSUER).setAudience(AUD).setSubject("profile-1")
      .setIssuedAt(now).setExpirationTime(now + 86400)
      .sign(privateKey);
    const r = await verifyPlayaOSToken(token, { expectedAud: AUD });
    expect(r).toEqual({ ok: false, reason: "ttl_exceeds_max" });
  });

});

// The type-system invariant on `VerifyOptions` (XOR via `never` props) is enforced at
// compile time — tsc rejects `{}`, `{ expectedAud: "x", _unsafe_skip_audience_check: true }`,
// and other invalid shapes. We deliberately do NOT add a runtime "type-system test" here
// because such a test would only assert on the JavaScript shape, not the TypeScript
// constraint; the `pnpm typecheck:all` step in T9 covers the actual invariant.
```

- [ ] **Step 2: Run the failing test**

```bash
pnpm --filter @playa-os/auth test
```

Expected: 9 FAILS (verify.ts stub always returns `{ ok: false, reason: "malformed" }`).

- [ ] **Step 3: Implement `verify.ts`**

```ts
// packages/auth/src/verify.ts
import { jwtVerify, importJWK, errors as joseErrors } from "jose";
import { fetchJwks } from "./jwks-client";
import type { TokenClaims, VerifyOptions, VerifyResult } from "./types";

const ALLOWED_ALGS = ["ES256"] as const;
const EXPECTED_ISSUER = process.env.AUTH_JWT_ISSUER ?? "https://auth.playaos.app";

// Defense-in-depth: even though the issuer sets ttlSeconds: 900 (or 300 for
// short-session), the verifier independently rejects tokens whose `exp - iat`
// exceeds this ceiling. Catches accidental large-TTL issuance bugs.
const MAX_TTL_SECONDS = 900;

export async function verifyPlayaOSToken(jwt: string, opts: VerifyOptions): Promise<VerifyResult> {
  try {
    const { keys } = await fetchJwks();
    const getKey = async (header: { kid?: string; alg?: string }) => {
      if (!header.alg || !ALLOWED_ALGS.includes(header.alg as typeof ALLOWED_ALGS[number])) {
        throw new joseErrors.JOSEAlgNotAllowed("algorithm not allowed");
      }
      const jwk = keys.find((k) => (k as { kid: string }).kid === header.kid);
      if (!jwk) throw new joseErrors.JWKSNoMatchingKey("kid not found");
      return importJWK(jwk as Parameters<typeof importJWK>[0], "ES256");
    };

    const verifyOpts: Parameters<typeof jwtVerify>[2] = {
      algorithms: [...ALLOWED_ALGS],
      issuer: EXPECTED_ISSUER,
      clockTolerance: 30,                  // 30s NTP drift tolerance
    };
    // Discriminated union: opts is either { expectedAud } OR { _unsafe_skip_audience_check: true }.
    if ("expectedAud" in opts) {
      verifyOpts.audience = opts.expectedAud;
    }
    // else: skip aud check; jose will still enforce sig/iss/exp.

    const { payload } = await jwtVerify(jwt, getKey, verifyOpts);

    // Defense-in-depth max TTL check (J7 from PLA-490 threat model).
    const iat = typeof payload.iat === "number" ? payload.iat : 0;
    const exp = typeof payload.exp === "number" ? payload.exp : 0;
    if (exp - iat > MAX_TTL_SECONDS) {
      return { ok: false, reason: "ttl_exceeds_max" };
    }


    return { ok: true, claims: payload as unknown as TokenClaims };
  } catch (err) {
    if (err instanceof joseErrors.JWTExpired) return { ok: false, reason: "expired" };
    if (err instanceof joseErrors.JWTClaimValidationFailed) {
      if (err.claim === "aud") return { ok: false, reason: "wrong_aud" };
      if (err.claim === "iss") return { ok: false, reason: "wrong_iss" };
      return { ok: false, reason: "malformed" };
    }
    if (err instanceof joseErrors.JOSEAlgNotAllowed) return { ok: false, reason: "invalid_signature" };
    if (err instanceof joseErrors.JWSSignatureVerificationFailed) return { ok: false, reason: "invalid_signature" };
    return { ok: false, reason: "invalid_signature" };
  }
}
```

- [ ] **Step 4: Implement `jwks-client.ts`** (in-memory cache with 5-min TTL)

```ts
// packages/auth/src/jwks-client.ts
const JWKS_URL = `${process.env.AUTH_JWT_ISSUER ?? "https://auth.playaos.app"}/.well-known/jwks.json`;
const TTL_MS = 5 * 60 * 1000;

let cache: { jwks: { keys: object[] }; expiresAt: number } | null = null;

export async function fetchJwks(): Promise<{ keys: object[] }> {
  if (cache && cache.expiresAt > Date.now()) return cache.jwks;
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new Error(`JWKS fetch failed: ${res.status}`);
  const jwks = (await res.json()) as { keys: object[] };
  cache = { jwks, expiresAt: Date.now() + TTL_MS };
  return jwks;
}

export function _clearJwksCacheForTests() {
  cache = null;
}
```

- [ ] **Step 5: Re-run tests**

```bash
pnpm --filter @playa-os/auth test
```

Expected: 9/9 PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/auth/src/
git commit -m "feat(auth): strict ES256 verifyPlayaOSToken with JWKS cache (PLA-490)"
```

---

## Task 11: `apps/auth/lib/jwt.ts` — token issuance (TDD)

**Files:**
- Create: `apps/auth/src/lib/jwt.test.ts`
- Create: `apps/auth/src/lib/jwt.ts`

**Dependencies:** Task 10

**Verification:** `pnpm --filter @playa-os/auth-app test src/lib/jwt.test.ts` passes; round-trip test against `verifyPlayaOSToken` passes.

**Approval Gate:** Security review.

**Linear Sync:** Note token-issuance helper exists.

- [ ] **Step 1: Test (round-trip with the verifier)**

```ts
// apps/auth/src/lib/jwt.test.ts
import { describe, expect, it, vi } from "vitest";
import { generateKeyPair, exportPKCS8, exportJWK } from "jose";
import { issuePlayaOSToken } from "./jwt";
import { verifyPlayaOSToken } from "@playa-os/auth";

async function setupKeys() {
  const kp = await generateKeyPair("ES256", { extractable: true });
  const pem = await exportPKCS8(kp.privateKey);
  const jwk = { ...(await exportJWK(kp.publicKey)), kid: "test", alg: "ES256", use: "sig" };
  return { pem, jwk };
}

describe("issuePlayaOSToken", () => {
  it("issues a token verifyPlayaOSToken accepts (round-trip)", async () => {
    const { pem, jwk } = await setupKeys();
    process.env.AUTH_JWT_PRIVATE_KEY = pem;
    process.env.AUTH_JWT_KID = "test";
    process.env.AUTH_JWT_ISSUER = "https://auth.playaos.app";

    vi.mock("@playa-os/auth/jwks-client", () => ({
      fetchJwks: vi.fn(async () => ({ keys: [jwk] })),
    }));

    const jwt = await issuePlayaOSToken({
      profileId: "p-1",
      orgId: "o-1",
      role: "member",
      ttlSeconds: 900,
    });

    const verified = await verifyPlayaOSToken(jwt, { expectedAud: "o-1" });
    expect(verified.ok).toBe(true);
  });

  it("respects ttlSeconds in exp", async () => {
    const { pem } = await setupKeys();
    process.env.AUTH_JWT_PRIVATE_KEY = pem;
    process.env.AUTH_JWT_KID = "test";

    const jwt = await issuePlayaOSToken({ profileId: "p-1", orgId: "o-1", role: "member", ttlSeconds: 300 });
    const [, body] = jwt.split(".");
    const claims = JSON.parse(Buffer.from(body, "base64url").toString());
    expect(claims.exp - claims.iat).toBe(300);
  });

  it("includes scope=embed and aud=orgId", async () => {
    const { pem } = await setupKeys();
    process.env.AUTH_JWT_PRIVATE_KEY = pem;
    process.env.AUTH_JWT_KID = "test";

    const jwt = await issuePlayaOSToken({ profileId: "p-1", orgId: "o-99", role: "admin", ttlSeconds: 900 });
    const [, body] = jwt.split(".");
    const claims = JSON.parse(Buffer.from(body, "base64url").toString());
    expect(claims.scope).toBe("embed");
    expect(claims.aud).toBe("o-99");
    expect(claims.role).toBe("admin");
  });
});
```

- [ ] **Step 2: Run failing test**

```bash
pnpm --filter @playa-os/auth-app test src/lib/jwt.test.ts
```

Expected: FAIL (file doesn't exist).

- [ ] **Step 3: Implement `jwt.ts`**

```ts
// apps/auth/src/lib/jwt.ts
import { SignJWT, importPKCS8 } from "jose";

interface IssueParams {
  profileId: string;
  orgId: string;
  role: "applicant" | "member" | "admin" | "super_admin";
  ttlSeconds: number;
}

export async function issuePlayaOSToken(p: IssueParams): Promise<string> {
  const pem = process.env.AUTH_JWT_PRIVATE_KEY;
  const kid = process.env.AUTH_JWT_KID;
  const issuer = process.env.AUTH_JWT_ISSUER ?? "https://auth.playaos.app";
  if (!pem || !kid) throw new Error("AUTH_JWT_PRIVATE_KEY and AUTH_JWT_KID are required");

  const privateKey = await importPKCS8(pem, "ES256");
  const now = Math.floor(Date.now() / 1000);

  return new SignJWT({
    scope: "embed",
    role: p.role,
    org: p.orgId,
  })
    .setProtectedHeader({ alg: "ES256", kid })
    .setIssuer(issuer)
    .setAudience(p.orgId)
    .setSubject(p.profileId)
    .setIssuedAt(now)
    .setExpirationTime(now + p.ttlSeconds)
    .sign(privateKey);
}
```

- [ ] **Step 4: Run tests**

```bash
pnpm --filter @playa-os/auth-app test src/lib/jwt.test.ts
```

Expected: 3/3 PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/auth/src/lib/jwt.ts apps/auth/src/lib/jwt.test.ts
git commit -m "feat(auth-app): issuePlayaOSToken with ES256 (PLA-490)"
```

---

## Task 12: `.well-known/jwks.json` route

**Files:**
- Create: `apps/auth/src/app/.well-known/jwks.json/route.ts`
- Create: `apps/auth/src/app/.well-known/jwks.json/route.test.ts`

**Dependencies:** Task 11

**Verification:** `GET /.well-known/jwks.json` returns `{ keys: [<jwk>] }` with `alg=ES256`, `use=sig`, the configured `kid`. Cache-Control set.

**Approval Gate:** Security review.

**Linear Sync:** Note the JWKS URL in PLA-490.

- [ ] **Step 1: Test**

```ts
// apps/auth/src/app/.well-known/jwks.json/route.test.ts
import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /.well-known/jwks.json", () => {
  it("returns the public JWKS with the configured kid", async () => {
    process.env.AUTH_JWT_PUBLIC_JWK = JSON.stringify({
      kty: "EC", crv: "P-256", x: "AAA", y: "BBB", kid: "test-kid", alg: "ES256", use: "sig",
    });
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.keys).toHaveLength(1);
    expect(body.keys[0].kid).toBe("test-kid");
    expect(body.keys[0].alg).toBe("ES256");
    expect(body.keys[0].use).toBe("sig");
  });

  it("sets a long Cache-Control header", async () => {
    process.env.AUTH_JWT_PUBLIC_JWK = JSON.stringify({ kty: "EC", crv: "P-256", x: "A", y: "B", kid: "k", alg: "ES256", use: "sig" });
    const res = await GET();
    expect(res.headers.get("cache-control")).toMatch(/max-age=\d+/);
  });
});
```

- [ ] **Step 2: Implementation**

```ts
// apps/auth/src/app/.well-known/jwks.json/route.ts
export const dynamic = "force-static";

export async function GET() {
  const jwk = process.env.AUTH_JWT_PUBLIC_JWK;
  if (!jwk) {
    return new Response(JSON.stringify({ error: "JWKS not configured" }), { status: 500 });
  }
  return new Response(JSON.stringify({ keys: [JSON.parse(jwk)] }), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "public, max-age=300, must-revalidate",
    },
  });
}
```

- [ ] **Step 3: Test + commit.**

---

## Task 13: `apps/auth/lib/pkce.ts` — PKCE verifier (TDD)

**Files:**
- Create: `apps/auth/src/lib/pkce.test.ts`
- Create: `apps/auth/src/lib/pkce.ts`

**Dependencies:** None (pure utility)

**Verification:** `verifyPkceChallenge(verifier, challenge)` returns true iff `BASE64URL(SHA-256(verifier)) === challenge`.

**Approval Gate:** Security review (PKCE is part of the trust boundary).

**Linear Sync:** none

- [ ] **Step 1: Test**

```ts
// apps/auth/src/lib/pkce.test.ts
import { describe, expect, it } from "vitest";
import { createChallenge, verifyPkceChallenge } from "./pkce";

describe("PKCE S256", () => {
  it("verifies a valid (verifier, challenge) pair", async () => {
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"; // RFC 7636 example
    const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
    expect(await verifyPkceChallenge(verifier, challenge)).toBe(true);
  });

  it("rejects a wrong verifier", async () => {
    expect(await verifyPkceChallenge("not-the-verifier", "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")).toBe(false);
  });

  it("createChallenge round-trips with verifyPkceChallenge", async () => {
    const { verifier, challenge } = await createChallenge();
    expect(await verifyPkceChallenge(verifier, challenge)).toBe(true);
  });
});
```

- [ ] **Step 2: Implementation**

```ts
// apps/auth/src/lib/pkce.ts
function base64url(bytes: ArrayBuffer): string {
  return Buffer.from(bytes).toString("base64url");
}

export async function verifyPkceChallenge(verifier: string, challenge: string): Promise<boolean> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(hash) === challenge;
}

export async function createChallenge(): Promise<{ verifier: string; challenge: string }> {
  const random = crypto.getRandomValues(new Uint8Array(32));
  const verifier = base64url(random);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(hash) };
}
```

- [ ] **Step 3: Test + commit.**

---

## Task 14: `apps/auth/lib/exchange.ts` — single-use code issuance + redemption (TDD)

**Files:**
- Create: `apps/auth/src/lib/exchange.test.ts`
- Create: `apps/auth/src/lib/exchange.ts`

**Dependencies:** Tasks 9, 13

**Verification:** Test covers: issue → redeem ok, redeem-twice rejected, expired rejected, wrong PKCE rejected, return_to validated against allowlist.

**Approval Gate:** **Security review** — the DB-enforced single-use property here IS the trust boundary.

**Linear Sync:** Mark "exchange primitive" as ready in PLA-490.

- [ ] **Step 1: Test** (uses a `vi.mock`ed db with a queue of return values; mirrors the pattern in `src/lib/embed/auth.test.ts`)

```ts
// apps/auth/src/lib/exchange.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockTx = {
  insert: vi.fn(),
  update: vi.fn(),
  select: vi.fn(),
};
const mockTransaction = vi.fn(async (cb) => cb(mockTx));

vi.mock("@/lib/drizzle", () => ({
  db: { transaction: mockTransaction },
}));

const { issueExchangeCode, redeemExchangeCode } = await import("./exchange");

describe("issueExchangeCode", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => vi.resetAllMocks());

  it("inserts a code and returns it", async () => {
    mockTx.insert.mockReturnValue({
      values: vi.fn().mockReturnThis(),
      returning: vi.fn().mockResolvedValue([{ code: "abc123" }]),
    });
    const code = await issueExchangeCode({
      orgId: "org-1",
      profileId: "p-1",
      clientId: "pk_oauth_test",
      codeChallenge: "challenge",
      returnTo: "https://camp.example.com/cb",
    });
    expect(code).toBe("abc123");
  });
});

describe("redeemExchangeCode", () => {
  beforeEach(() => vi.resetAllMocks());

  it("succeeds when row is valid + not redeemed + within window + PKCE matches", async () => {
    mockTx.select.mockReturnValue({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      for: vi.fn().mockResolvedValue([{
        code: "abc123",
        orgId: "org-1",
        profileId: "p-1",
        clientId: "pk_oauth_test",
        codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
        returnTo: "https://camp.example.com/cb",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        redeemedAt: null,
      }]),
    });
    mockTx.update.mockReturnValue({
      set: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue(undefined),
    });

    const r = await redeemExchangeCode({
      code: "abc123",
      codeVerifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
      clientId: "pk_oauth_test",
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.orgId).toBe("org-1");
      expect(r.value.profileId).toBe("p-1");
    }
  });

  it("rejects when the code row is missing (or filtered out by the partial index)", async () => {
    // The partial index `WHERE redeemed_at IS NULL` excludes already-redeemed rows,
    // so the SELECT … FOR UPDATE returns []. Both "never existed" and "already redeemed"
    // collapse into the same observable outcome at this layer.
    mockTx.select.mockReturnValue({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      for: vi.fn().mockResolvedValue([]),
    });
    const r = await redeemExchangeCode({ code: "abc123", codeVerifier: "v", clientId: "pk_oauth_test" });
    expect(r).toEqual({ ok: false, code: "code_not_found" });
  });

  it("rejects a row that's already been redeemed (defensive — if the partial index ever drops)", async () => {
    // Sanity check: even if a redeemed row makes it through the WHERE filter (e.g. someone
    // changes the index later), the in-code `if (!row || row.redeemedAt !== null)` branch
    // still returns code_not_found.
    mockTx.select.mockReturnValue({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      for: vi.fn().mockResolvedValue([{
        code: "abc123", orgId: "o", profileId: "p", clientId: "pk_oauth_test",
        codeChallenge: "c", returnTo: "x",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        redeemedAt: new Date(Date.now() - 1000).toISOString(),
      }]),
    });
    const r = await redeemExchangeCode({ code: "abc123", codeVerifier: "v", clientId: "pk_oauth_test" });
    expect(r).toEqual({ ok: false, code: "code_not_found" });
  });

  it("rejects expired code", async () => {
    mockTx.select.mockReturnValue({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      for: vi.fn().mockResolvedValue([{
        code: "abc123", orgId: "o", profileId: "p", clientId: "pk",
        codeChallenge: "c", returnTo: "x",
        expiresAt: new Date(Date.now() - 1000).toISOString(),
        redeemedAt: null,
      }]),
    });
    const r = await redeemExchangeCode({ code: "abc123", codeVerifier: "v", clientId: "pk" });
    expect(r).toEqual({ ok: false, code: "code_expired" });
  });

  it("rejects wrong PKCE verifier", async () => {
    mockTx.select.mockReturnValue({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      for: vi.fn().mockResolvedValue([{
        code: "abc123", orgId: "o", profileId: "p", clientId: "pk",
        codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
        returnTo: "x", expiresAt: new Date(Date.now() + 60_000).toISOString(),
        redeemedAt: null,
      }]),
    });
    const r = await redeemExchangeCode({ code: "abc123", codeVerifier: "wrong", clientId: "pk" });
    expect(r).toEqual({ ok: false, code: "pkce_mismatch" });
  });

  it("rejects client_id mismatch", async () => {
    mockTx.select.mockReturnValue({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      for: vi.fn().mockResolvedValue([{
        code: "abc123", orgId: "o", profileId: "p", clientId: "pk_real",
        codeChallenge: "c", returnTo: "x",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        redeemedAt: null,
      }]),
    });
    const r = await redeemExchangeCode({ code: "abc123", codeVerifier: "v", clientId: "pk_other" });
    expect(r).toEqual({ ok: false, code: "client_mismatch" });
  });
});
```

- [ ] **Step 2: Implementation**

```ts
// apps/auth/src/lib/exchange.ts
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { exchangeCodes } from "@/lib/drizzle/schema/schema";
import { verifyPkceChallenge } from "./pkce";

const CODE_TTL_SECONDS = 60;

export type RedeemResult =
  | { ok: true; value: { orgId: string; profileId: string; returnTo: string } }
  | { ok: false; code: "code_not_found" | "code_expired" | "pkce_mismatch" | "client_mismatch" };

export async function issueExchangeCode(params: {
  orgId: string;
  profileId: string;
  clientId: string;
  codeChallenge: string;
  returnTo: string;
}): Promise<string> {
  const code = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");

  return await db.transaction(async (tx) => {
    const [inserted] = await tx.insert(exchangeCodes).values({
      code,
      orgId: params.orgId,
      profileId: params.profileId,
      clientId: params.clientId,
      codeChallenge: params.codeChallenge,
      returnTo: params.returnTo,
      expiresAt: new Date(Date.now() + CODE_TTL_SECONDS * 1000).toISOString(),
    }).returning({ code: exchangeCodes.code });
    return inserted.code;
  });
}

export async function redeemExchangeCode(params: {
  code: string;
  codeVerifier: string;
  clientId: string;
}): Promise<RedeemResult> {
  return await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(exchangeCodes)
      .where(and(eq(exchangeCodes.code, params.code)))
      .for("update");

    const row = rows[0];
    if (!row || row.redeemedAt !== null) return { ok: false, code: "code_not_found" } as const;
    if (new Date(row.expiresAt).getTime() <= Date.now()) return { ok: false, code: "code_expired" } as const;
    if (row.clientId !== params.clientId) return { ok: false, code: "client_mismatch" } as const;

    const pkceOk = await verifyPkceChallenge(params.codeVerifier, row.codeChallenge);
    if (!pkceOk) return { ok: false, code: "pkce_mismatch" } as const;

    await tx
      .update(exchangeCodes)
      .set({ redeemedAt: new Date().toISOString() })
      .where(eq(exchangeCodes.code, params.code));

    return { ok: true, value: { orgId: row.orgId, profileId: row.profileId, returnTo: row.returnTo } };
  });
}
```

- [ ] **Step 3: Test + commit.**

---

## Task 15: Login pages — `/c/[slug]/login` + neutral `/login` (TDD-light + visual verification)

**Files:**
- Create: `apps/auth/src/app/c/[slug]/layout.tsx`
- Create: `apps/auth/src/app/c/[slug]/login/page.tsx`
- Create: `apps/auth/src/app/c/[slug]/login/login-form.tsx`
- Create: `apps/auth/src/app/login/page.tsx`        (neutral surface — used by platform-admin via Task 28)
- Create: `apps/auth/src/lib/branding.ts`

**Dependencies:** Tasks 1, 4, 9

**Verification:** Playwright spec at `apps/auth/e2e/login.public.spec.ts` boots a test camp, hits `/c/{slug}/login`, asserts the logo + primary color render from `orgs.auth_*` columns; second spec hits `/login` (no slug) and asserts the neutral PlayaOS surface renders without 404. **Threat-model writeup must land on PLA-490 before this task merges.**

**Approval Gate:** **Threat-model + ADR gate** — Phase 1's user-facing surface depends on the security primitives being reviewed first.

**Linear Sync:** Update PLA-490 with the deployed preview URL after merge.

- [ ] **Step 1: `lib/branding.ts`** (server-only)

```ts
// apps/auth/src/lib/branding.ts
import { eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { orgs } from "@/lib/drizzle/schema/schema";

export interface BrandingProps {
  orgId: string;
  name: string;
  logoUrl: string | null;
  primaryColor: string | null;
  legalCopy: string | null;
  showPoweredBy: boolean;
}

export async function getBrandingForSlug(slug: string): Promise<BrandingProps | null> {
  const row = await db.query.orgs.findFirst({
    columns: {
      id: true, name: true,
      authLogoUrl: true, authPrimaryColor: true,
      authLegalCopy: true, authShowPoweredBy: true,
    },
    where: eq(orgs.slug, slug),
  });
  if (!row) return null;
  return {
    orgId: row.id,
    name: row.name,
    logoUrl: row.authLogoUrl,
    primaryColor: row.authPrimaryColor,
    legalCopy: row.authLegalCopy,
    showPoweredBy: row.authShowPoweredBy ?? true,
  };
}
```

- [ ] **Step 2: `c/[slug]/layout.tsx`** (resolves branding, sets CSS vars, 404s on unknown slug)

```tsx
import { notFound } from "next/navigation";
import { getBrandingForSlug } from "@/lib/branding";

export default async function CampLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const branding = await getBrandingForSlug(slug);
  if (!branding) notFound();

  const cssVars: React.CSSProperties = {
    ["--brand-primary" as string]: branding.primaryColor ?? "#E85D04",
  };

  return (
    <div className="min-h-screen bg-base-100" style={cssVars}>
      <header className="p-4">
        {branding.logoUrl ? (
          <img src={branding.logoUrl} alt={`${branding.name} logo`} className="h-12" />
        ) : (
          <h1 className="text-xl font-semibold">{branding.name}</h1>
        )}
      </header>
      <main className="px-4 pb-8">{children}</main>
      {branding.showPoweredBy ? (
        <footer className="p-4 text-center text-xs text-base-content/60">Powered by PlayaOS</footer>
      ) : null}
    </div>
  );
}
```

- [ ] **Step 3: `login/page.tsx`** (server component reading branding + handing off to client form)

```tsx
import { getBrandingForSlug } from "@/lib/branding";
import { LoginForm } from "./login-form";

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ return_to?: string; state?: string; code_challenge?: string; mode?: string; client_id?: string }>;
}) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const branding = await getBrandingForSlug(slug);
  // Layout already handles notFound — this is reachable only when branding loaded.

  return (
    <LoginForm
      slug={slug}
      brandingName={branding!.name}
      legalCopy={branding!.legalCopy}
      returnTo={sp.return_to}
      state={sp.state}
      codeChallenge={sp.code_challenge}
      mode={sp.mode === "exchange" ? "exchange" : "session"}
      clientId={sp.client_id}
    />
  );
}
```

- [ ] **Step 4: `login-form.tsx`** (client component; reuses Clerk `useSignIn` pattern from `portal-login-form.tsx`. On Clerk success, calls server action that issues exchange code and 302s to `return_to?code=...&state=...` when `mode=exchange`, else just continues.)

(Detailed implementation tracks `src/app/(app)/(auth)/login/portal-login-form.tsx` — branch on `mode` to redirect to either `return_to` (session) or call `issueExchangeCode` and 302 to `return_to?code=...`.)

- [ ] **Step 5: Playwright spec**

```ts
// apps/auth/e2e/login.public.spec.ts
import { test, expect } from "@playwright/test";

test.describe("auth.playaos.app /c/{slug}/login", () => {
  test("renders camp branding from orgs.auth_* columns", async ({ page }) => {
    await page.goto("/c/test-camp/login");
    await expect(page.getByRole("img", { name: /test camp logo/i })).toBeVisible();
  });

  test("404s on unknown slug", async ({ page }) => {
    const res = await page.goto("/c/does-not-exist/login");
    expect(res?.status()).toBe(404);
  });

  test("renders 'Powered by PlayaOS' footer when auth_show_powered_by=true", async ({ page }) => {
    await page.goto("/c/test-camp/login");
    await expect(page.getByText(/powered by playaos/i)).toBeVisible();
  });
});
```

(File suffix `.public.spec.ts` is required for Playwright discovery per CLAUDE.md.)

- [ ] **Step 6: Run + commit.**

```bash
pnpm --filter @playa-os/auth-app exec playwright test e2e/login.public.spec.ts
git add apps/auth/src/app/c/ apps/auth/src/lib/branding.ts apps/auth/e2e/
git commit -m "feat(auth-app): /c/{slug}/login with per-camp branding (PLA-490)"
```

---

## Task 16: SSO callback route

**Files:**
- Create: `apps/auth/src/app/c/[slug]/login/sso-callback/page.tsx`

**Dependencies:** Task 15

**Verification:** Manual E2E: SSO sign-in via Google → returns to `/sso-callback` → continues to original `return_to`.

**Approval Gate:** Security review (SSO flow).

**Linear Sync:** Confirm SSO works in preview deploy.

The page mirrors `src/app/(app)/(auth)/login/sso-callback/page.tsx` but defers the post-auth handling (session vs exchange) to a tiny client component that reads the persisted `return_to` and `mode` from `sessionStorage` (set by `login-form.tsx` before the SSO redirect). Full code mirrors the existing portal SSO callback — same Clerk `useClerk().handleRedirectCallback()` pattern, with the branch on `mode` added.

---

## Task 17: `/api/auth/v1/exchange` route (TDD)

**Files:**
- Create: `apps/auth/src/app/api/auth/v1/exchange/route.test.ts`
- Create: `apps/auth/src/app/api/auth/v1/exchange/route.ts`
- Create: `apps/auth/src/lib/oauth-client.ts`

**Dependencies:** Tasks 10, 11, 14

**Verification:** Test covers happy path, single-use enforcement, PKCE mismatch, client_id mismatch, expired code, confidential vs public client (secret required/forbidden), redirect_uri allowlist.

**Approval Gate:** Security review.

**Linear Sync:** Update PLA-490 with the public endpoint URL once deployed.

- [ ] **Step 1: `lib/oauth-client.ts`**

```ts
// apps/auth/src/lib/oauth-client.ts
import { eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { oauthClients } from "@/lib/drizzle/schema/schema";
import bcrypt from "bcryptjs";

export type ClientLookupResult =
  | { ok: true; type: "public" | "confidential"; orgId: string; redirectUris: string[]; requiresShortSession: boolean }
  | { ok: false; reason: "not_found" | "revoked" | "bad_secret" | "missing_secret" };

export async function lookupClient(clientId: string, providedSecret?: string): Promise<ClientLookupResult> {
  const row = await db.query.oauthClients.findFirst({
    columns: { type: true, orgId: true, redirectUris: true, requiresShortSession: true, clientSecretHash: true, revokedAt: true },
    where: eq(oauthClients.clientId, clientId),
  });
  if (!row) return { ok: false, reason: "not_found" };
  if (row.revokedAt) return { ok: false, reason: "revoked" };

  if (row.type === "confidential") {
    if (!providedSecret) return { ok: false, reason: "missing_secret" };
    const ok = await bcrypt.compare(providedSecret, row.clientSecretHash!);
    if (!ok) return { ok: false, reason: "bad_secret" };
  }

  return {
    ok: true,
    type: row.type as "public" | "confidential",
    orgId: row.orgId,
    redirectUris: row.redirectUris ?? [],
    requiresShortSession: row.requiresShortSession,
  };
}
```

- [ ] **Step 2: Test (request-builder pattern from PLA-481's route tests)**

```ts
// apps/auth/src/app/api/auth/v1/exchange/route.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/oauth-client", () => ({ lookupClient: vi.fn() }));
vi.mock("@/lib/exchange", () => ({ redeemExchangeCode: vi.fn() }));
vi.mock("@/lib/jwt", () => ({ issuePlayaOSToken: vi.fn() }));
vi.mock("@/lib/profiles", () => ({ getProfileRole: vi.fn() }));
vi.mock("@/lib/refresh", () => ({ issueRefreshToken: vi.fn() }));

const { lookupClient } = await import("@/lib/oauth-client");
const { redeemExchangeCode } = await import("@/lib/exchange");
const { issuePlayaOSToken } = await import("@/lib/jwt");
const { getProfileRole } = await import("@/lib/profiles");
const { issueRefreshToken } = await import("@/lib/refresh");
const { POST } = await import("./route");

import type { NextRequest } from "next/server";

function req(body: object) {
  return new Request("https://auth.playaos.app/api/auth/v1/exchange", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

describe("POST /api/auth/v1/exchange", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(lookupClient).mockResolvedValue({
      ok: true, type: "public", orgId: "org-1", redirectUris: ["https://camp.example.com/cb"], requiresShortSession: false,
    });
    vi.mocked(redeemExchangeCode).mockResolvedValue({
      ok: true, value: { orgId: "org-1", profileId: "p-1", returnTo: "https://camp.example.com/cb" },
    });
    vi.mocked(getProfileRole).mockResolvedValue("member");
    vi.mocked(issuePlayaOSToken).mockResolvedValue("eyJ-jwt-mock");
  });

  it("returns 200 + idToken + expiresAt on happy path (public client)", async () => {
    const r = await POST(req({ code: "abc", code_verifier: "v", client_id: "pk_oauth_1", redirect_uri: "https://camp.example.com/cb" }));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.idToken).toBe("eyJ-jwt-mock");
    expect(body.expiresAt).toBeDefined();
    expect(body.refreshToken).toBeUndefined();
  });

  it("requires client_secret for confidential client", async () => {
    vi.mocked(lookupClient).mockResolvedValueOnce({
      ok: false, reason: "missing_secret",
    });
    const r = await POST(req({ code: "abc", code_verifier: "v", client_id: "pk_oauth_conf", redirect_uri: "https://camp.example.com/cb" }));
    expect(r.status).toBe(401);
  });

  it("returns refresh_token for confidential client", async () => {
    vi.mocked(lookupClient).mockResolvedValueOnce({
      ok: true, type: "confidential", orgId: "org-1", redirectUris: ["https://camp.example.com/cb"], requiresShortSession: false,
    });
    vi.mocked(issueRefreshToken).mockResolvedValueOnce("rt_mock");
    const r = await POST(req({ code: "abc", code_verifier: "v", client_id: "pk_oauth_conf", client_secret: "shh", redirect_uri: "https://camp.example.com/cb" }));
    const body = await r.json();
    expect(body.refreshToken).toBe("rt_mock");
  });

  it("returns 400 on PKCE mismatch", async () => {
    vi.mocked(redeemExchangeCode).mockResolvedValueOnce({ ok: false, code: "pkce_mismatch" });
    const r = await POST(req({ code: "abc", code_verifier: "wrong", client_id: "pk_oauth_1", redirect_uri: "https://camp.example.com/cb" }));
    expect(r.status).toBe(400);
  });

  it("returns 400 on already-redeemed code (single-use)", async () => {
    vi.mocked(redeemExchangeCode).mockResolvedValueOnce({ ok: false, code: "code_not_found" });
    const r = await POST(req({ code: "abc", code_verifier: "v", client_id: "pk_oauth_1", redirect_uri: "https://camp.example.com/cb" }));
    expect(r.status).toBe(400);
  });

  it("uses 5min TTL when client.requires_short_session=true", async () => {
    vi.mocked(lookupClient).mockResolvedValueOnce({
      ok: true, type: "public", orgId: "org-1", redirectUris: ["https://camp.example.com/cb"], requiresShortSession: true,
    });
    await POST(req({ code: "abc", code_verifier: "v", client_id: "pk_oauth_short", redirect_uri: "https://camp.example.com/cb" }));
    expect(issuePlayaOSToken).toHaveBeenCalledWith(expect.objectContaining({ ttlSeconds: 300 }));
  });

  it("uses 15min TTL by default", async () => {
    await POST(req({ code: "abc", code_verifier: "v", client_id: "pk_oauth_1", redirect_uri: "https://camp.example.com/cb" }));
    expect(issuePlayaOSToken).toHaveBeenCalledWith(expect.objectContaining({ ttlSeconds: 900 }));
  });

  it("returns 400 when redirect_uri is not in the client's allowlist", async () => {
    const r = await POST(req({
      code: "abc",
      code_verifier: "v",
      client_id: "pk_oauth_1",
      redirect_uri: "https://attacker.example.com/cb",
    }));
    expect(r.status).toBe(400);
    const body = await r.json();
    expect(body.error).toBe("redirect_uri_not_allowed");
    expect(redeemExchangeCode).not.toHaveBeenCalled();
  });

  it("returns 400 when redirect_uri is missing entirely", async () => {
    const r = await POST(req({ code: "abc", code_verifier: "v", client_id: "pk_oauth_1" }));
    expect(r.status).toBe(400);
  });
});
```

- [ ] **Step 3: Implementation**

```ts
// apps/auth/src/app/api/auth/v1/exchange/route.ts
import type { NextRequest } from "next/server";
import { z } from "zod";
import { lookupClient } from "@/lib/oauth-client";
import { redeemExchangeCode } from "@/lib/exchange";
import { issuePlayaOSToken } from "@/lib/jwt";
import { getProfileRole } from "@/lib/profiles";
import { issueRefreshToken } from "@/lib/refresh";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  code: z.string().min(1),
  code_verifier: z.string().min(1),
  client_id: z.string().min(1),
  redirect_uri: z.string().url(),    // must match an entry in oauth_clients.redirect_uris
  client_secret: z.string().optional(),
});

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(request: NextRequest) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400, headers: CORS });
  }

  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid body" }, { status: 400, headers: CORS });
  }

  const client = await lookupClient(parsed.data.client_id, parsed.data.client_secret);
  if (!client.ok) {
    const status = client.reason === "not_found" || client.reason === "revoked" ? 404 : 401;
    return Response.json({ error: client.reason }, { status, headers: CORS });
  }

  // Trust-boundary check: the redirect_uri the SDK is exchanging against MUST be one of the
  // values the integrator pre-registered. Without this, an attacker who phished a valid code
  // could redirect to their own origin and complete the exchange.
  if (!client.redirectUris.includes(parsed.data.redirect_uri)) {
    return Response.json({ error: "redirect_uri_not_allowed" }, { status: 400, headers: CORS });
  }

  const redeem = await redeemExchangeCode({
    code: parsed.data.code,
    codeVerifier: parsed.data.code_verifier,
    clientId: parsed.data.client_id,
  });
  if (!redeem.ok) return Response.json({ error: redeem.code }, { status: 400, headers: CORS });

  const role = await getProfileRole(redeem.value.profileId, redeem.value.orgId);
  const ttlSeconds = client.requiresShortSession ? 300 : 900;
  const idToken = await issuePlayaOSToken({
    profileId: redeem.value.profileId,
    orgId: redeem.value.orgId,
    role,
    ttlSeconds,
  });
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

  const refreshToken =
    client.type === "confidential"
      ? await issueRefreshToken({
          orgId: redeem.value.orgId,
          profileId: redeem.value.profileId,
          clientId: parsed.data.client_id,
        })
      : undefined;

  return Response.json(
    refreshToken ? { idToken, expiresAt, refreshToken } : { idToken, expiresAt },
    { status: 200, headers: CORS },
  );
}
```

- [ ] **Step 4: Test + commit.**

---

## Task 18: `apps/auth/lib/refresh.ts` — rotation + reuse detection (TDD)

**Files:**
- Create: `apps/auth/src/lib/refresh.test.ts`
- Create: `apps/auth/src/lib/refresh.ts`

**Dependencies:** Tasks 9, 14

**Verification:** Tests cover: issue, redeem-once ok, redeem-twice triggers chain invalidation + security event, expired refresh rejected.

**Approval Gate:** **Security review** — the chain-invalidation cascade and reuse-detection logic are the heart of ADR-014 §6.

**Linear Sync:** Note that reuse detection is wired and logged.

Implementation outline (follows the same `db.transaction` + `vi.mock` pattern as Task 14):

- `issueRefreshToken({ orgId, profileId, clientId, parentId? })` → generate a high-entropy token, insert a row with `token_hash = sha256(raw)`, return the raw token.
- `redeemRefreshToken({ rawToken, clientId })` →
  1. `SELECT … FROM refresh_tokens WHERE token_hash = sha256(rawToken) FOR UPDATE`
  2. If 0 rows → `{ ok: false, code: "not_found" }`
  3. If `used_at IS NOT NULL` → cascade-invalidate the chain via a recursive CTE walking `parent_id`/`children`, INSERT `security_events` row, return `{ ok: false, code: "reuse_detected" }`
  4. If `expires_at <= now()` → `{ ok: false, code: "expired" }`
  5. If `client_id != clientId` → `{ ok: false, code: "client_mismatch" }`
  6. Otherwise: `UPDATE … SET used_at = now() WHERE id = ?`, return `{ ok: true, value: { orgId, profileId } }`. The route layer then calls `issueRefreshToken` with `parentId = thisRow.id` to extend the chain.

Six test cases. Test + commit.

---

## Task 19: `/api/auth/v1/refresh` route

**Files:**
- Create: `apps/auth/src/app/api/auth/v1/refresh/route.test.ts`
- Create: `apps/auth/src/app/api/auth/v1/refresh/route.ts`

**Dependencies:** Task 18

**Verification:** Test covers: refresh rotation ok, reuse triggers chain kill + 401, confidential client_secret required, public client rejected (no refresh tokens for public).

**Approval Gate:** Security review.

**Linear Sync:** Note refresh endpoint live.

Body schema: `{ refresh_token, client_id, client_secret }`. Same CORS + error mapping as `/exchange`. On success: rotate (call `issueRefreshToken` with `parentId` from the redeemed row; call `issuePlayaOSToken` for the new idToken with same TTL rule), return `{ idToken, expiresAt, refreshToken }`. On `reuse_detected`: return 401 (chain has already been invalidated by `redeemRefreshToken`).

Test + commit.

---

## Task 20: `/api/auth/v1/userinfo` route

**Files:**
- Create: `apps/auth/src/app/api/auth/v1/userinfo/route.test.ts`
- Create: `apps/auth/src/app/api/auth/v1/userinfo/route.ts`

**Dependencies:** Task 10

**Verification:** Test covers Bearer happy path returning `{ id, email, name, role, orgId }`; 401 on missing/invalid Bearer; 401 on expired token.

**Approval Gate:** Security review.

**Linear Sync:** none

Implementation: parse `Authorization: Bearer <jwt>` from headers. Call `verifyPlayaOSToken(jwt, { _unsafe_skip_audience_check: true })` — the discriminated-union form (defined in Task 3's `VerifyOptions` type) skips aud-claim validation while still enforcing signature/iss/exp. This is correct for `/userinfo` because the IdP itself is the verifier and the caller doesn't know which org to expect ahead of time. The signature check is what proves the token wasn't forged; the verified org comes from `claims.org`.

**Do NOT use `_unsafe_skip_audience_check: true` outside of this `/userinfo` route.** Embed-API endpoints always have an expected aud (the configured org). The literal token `_unsafe_skip_audience_check` is grep-auditable; CI should fail if it appears anywhere under `src/app/api/embed/v1/` or `apps/auth/src/app/api/auth/v1/{exchange,refresh}/`. Add a grep guard in `.github/workflows/ci.yml`:

```yaml
- name: Guard audience-bypass usage
  run: |
    if grep -RE '_unsafe_skip_audience_check' src/app/api/embed apps/auth/src/app/api/auth/v1/exchange apps/auth/src/app/api/auth/v1/refresh; then
      echo "::error::_unsafe_skip_audience_check found outside /userinfo route"
      exit 1
    fi
```

After verification, look up the profile by `claims.sub` scoped to `claims.org` and return `{ id, email, name, role, orgId }`. Use the same db-mock pattern as the rest of Phase 1 in tests.

Test + commit.

---

## Task 21: Rate limit on `/api/auth/v1/*`

**Files:**
- Create: `apps/auth/src/lib/rate-limit.ts`
- Create: `apps/auth/src/lib/rate-limit.test.ts`
- Modify: each `route.ts` to call the dual-bucket check

**Dependencies:** Tasks 17, 19, 20

**Verification:** Tests mirror the PLA-481 pattern: 60/min per `client_id`, 20/min per `(client_id, ip)`. Both must have capacity. Rejected requests don't consume either counter.

**Approval Gate:** none (reuses reviewed pattern from PLA-481)

**Linear Sync:** none

Copy `src/lib/embed/rate-limit.ts` from main and adapt the key from `orgId` to `clientId`. Mount in each route handler before any other work.

---

## Task 22: Admin UI — `/admin/settings/integrations` (oauth client registration)

**Files:**
- Create: `src/app/(app)/(portal)/admin/settings/integrations/page.tsx`
- Create: `src/app/(app)/(portal)/admin/settings/integrations/oauth-clients-table.tsx`
- Create: `src/app/(app)/(portal)/admin/settings/integrations/create-client-form.tsx`
- Create: `src/app/(app)/(portal)/admin/settings/integrations/actions.ts`
- Create: `src/app/(app)/(portal)/admin/settings/integrations/actions.test.ts`

**Dependencies:** Task 9

**Verification:** Tests cover: create public client (no secret returned), create confidential (secret returned once, hash stored), list scoped to org, revoke.

**Approval Gate:** none (follows the existing admin server-action pattern)

**Linear Sync:** Update PLA-490 with screenshot of the admin UI.

Server actions use `requireAdminContext()` from `@/lib/auth/clerk`. `client_id` format: `pk_oauth_${randomString}`. `client_secret` format: `sk_oauth_${randomString}` (only returned on creation, never stored unhashed). Use `bcryptjs` for the hash (already present in deps).

---

## Task 23: SDK — `<PlayaOSLogin>` in `@playaos/react` (public client browser flow)

**Files:**
- Create: `packages/react/src/PlayaOSLogin.tsx`
- Create: `packages/react/src/usePlayaOSAuth.ts`
- Create: `packages/react/src/__tests__/PlayaOSLogin.test.tsx`
- Modify: `packages/react/src/index.ts` (export new entries)

**Dependencies:** Tasks 15, 17

**Verification:** RTL test renders `<PlayaOSLogin clientId="pk_oauth_test" slug="brc-pickleball" returnTo="..." />`, asserts a click on the button persists code_verifier+state to localStorage and navigates to `auth.playaos.app/c/brc-pickleball/login?...`.

**Approval Gate:** none (public-client surface only — confidential flow lives in a separate package)

**Linear Sync:** Update PLA-490 with the npm package version (or workspace ref) integrators can use.

```tsx
// packages/react/src/PlayaOSLogin.tsx
"use client";
import { useCallback } from "react";

interface PlayaOSLoginProps {
  clientId: string;
  slug: string;
  returnTo: string;
  authBaseUrl?: string;
  className?: string;
  children?: React.ReactNode;
}

async function createPkce(): Promise<{ verifier: string; challenge: string; state: string }> {
  const verifier = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const state = crypto.randomUUID();
  return { verifier, challenge, state };
}

export function PlayaOSLogin(props: PlayaOSLoginProps) {
  const onClick = useCallback(async () => {
    const { verifier, challenge, state } = await createPkce();
    sessionStorage.setItem("playaos_pkce_verifier", verifier);
    sessionStorage.setItem("playaos_state", state);
    sessionStorage.setItem("playaos_redirect_uri", props.returnTo);  // echo back at /exchange
    const base = props.authBaseUrl ?? "https://auth.playaos.app";
    const url = new URL(`${base}/c/${props.slug}/login`);
    url.searchParams.set("return_to", props.returnTo);
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("mode", "exchange");
    url.searchParams.set("client_id", props.clientId);
    window.location.assign(url.toString());
  }, [props.clientId, props.slug, props.returnTo, props.authBaseUrl]);

  return (
    <button type="button" className={props.className} onClick={onClick}>
      {props.children ?? "Sign in"}
    </button>
  );
}
```

```ts
// packages/react/src/usePlayaOSAuth.ts
"use client";
import { useEffect, useState } from "react";

export function usePlayaOSAuth(opts: { authBaseUrl?: string; clientId: string }) {
  const [idToken, setIdToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    if (!code) return;

    const verifier = sessionStorage.getItem("playaos_pkce_verifier");
    const expectedState = sessionStorage.getItem("playaos_state");
    if (!verifier || state !== expectedState) {
      setError("state_mismatch");
      return;
    }

    const base = opts.authBaseUrl ?? "https://auth.playaos.app";
    fetch(`${base}/api/auth/v1/exchange`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code,
        code_verifier: verifier,
        client_id: opts.clientId,
        redirect_uri: sessionStorage.getItem("playaos_redirect_uri") ?? window.location.origin,
      }),
    })
      .then((r) => r.json())
      .then((body: { idToken?: string; error?: string }) => {
        if (body.error) setError(body.error);
        else if (body.idToken) {
          setIdToken(body.idToken);
          sessionStorage.removeItem("playaos_pkce_verifier");
          sessionStorage.removeItem("playaos_state");
          const cleaned = new URL(window.location.href);
          cleaned.searchParams.delete("code");
          cleaned.searchParams.delete("state");
          window.history.replaceState(null, "", cleaned.toString());
        }
      })
      .catch(() => setError("exchange_failed"));
  }, [opts.authBaseUrl, opts.clientId]);

  return { idToken, error };
}
```

Test + commit.

---

## Task 24: SDK — confidential client helper in `@playaos/api-client`

**Files:**
- Create: `packages/api-client/src/exchange.ts`
- Create: `packages/api-client/src/__tests__/exchange.test.ts`
- Modify: `packages/api-client/src/index.ts`

**Dependencies:** Task 17

**Verification:** Test mocks `fetch` and verifies the POST body shape + URL.

**Approval Gate:** Security review (this is the confidential-client integration point).

**Linear Sync:** Note that server-side SDK helper exists.

```ts
// packages/api-client/src/exchange.ts
export interface ExchangeParams {
  authBaseUrl?: string;
  code: string;
  codeVerifier: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;          // must match an entry in oauth_clients.redirect_uris
}

export interface ExchangeResult {
  idToken: string;
  expiresAt: string;
  refreshToken: string;
}

export async function exchangeCode(params: ExchangeParams): Promise<ExchangeResult> {
  const base = params.authBaseUrl ?? "https://auth.playaos.app";
  const res = await fetch(`${base}/api/auth/v1/exchange`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      code: params.code,
      code_verifier: params.codeVerifier,
      client_id: params.clientId,
      client_secret: params.clientSecret,
      redirect_uri: params.redirectUri,
    }),
  });
  const body = await res.json();
  if (!res.ok || body.error) {
    throw new Error(`Exchange failed: ${body.error ?? res.status}`);
  }
  return body as ExchangeResult;
}
```

Test (mock fetch, verify happy + 400 throw) + commit.

---

## Task 25: Wire `Authorization: Bearer` into the embed application route (PLA-481 → PLA-490 bridge)

**Files:**
- Modify: `src/app/api/embed/v1/applications/route.ts`
- Modify: `src/lib/embed/auth.ts`

**Dependencies:** Tasks 10, 17

**Verification:** When `Authorization: Bearer <jwt>` is present, the embed route verifies it via `verifyPlayaOSToken` and uses the token's `sub` (profileId) + `org` (orgId) instead of creating a new applicant. When absent, falls back to the anonymous flow shipped in PLA-481.

**Approval Gate:** Security review (changes the trust model on the public endpoint).

**Linear Sync:** Update PLA-481 + PLA-490 with a cross-link.

Implementation: `authenticateAnonymousEmbedRequest` becomes `authenticateEmbedRequest` returning either `{ orgId, profileId: null }` (anonymous) or `{ orgId, profileId }` (authenticated). The applications route uses `profileId` if present, skipping the Clerk-user-create branch in `submitApplicationForOrg`.

---

## Task 26: CI wiring + Vercel project setup

**Files:**
- Modify: `.github/workflows/ci.yml`

**Dependencies:** Task 1

**Verification:** PR opens; `apps/auth` build appears in the checks list and passes.

**Approval Gate:** none

**Linear Sync:** Note CI is wired in PLA-490.

```yaml
# Add to .github/workflows/ci.yml in the build matrix section:
      - name: Build apps/auth
        run: pnpm --filter @playa-os/auth-app run build
```

Vercel project provisioning is an operational task (not a code task) — owner does this in the Vercel dashboard with the new project name `playa-os-auth` pointed at `apps/auth/`.

---

# Phase 2 — Internal apps redirect to auth.playaos.app

This phase is small: change the existing internal login routes to 302 to `auth.playaos.app/c/{slug}/login?return_to={current_url}`. Gate behind `NEXT_PUBLIC_AUTH_APP_ENABLED` so rollback is a single env-flag change.

## Task 27: Add `NEXT_PUBLIC_AUTH_APP_ENABLED` flag

**Files:**
- Modify: `.env.example` (root + portal + platform)
- Create: `src/lib/auth/flags.ts`

**Dependencies:** Phase 1 deployed

**Verification:** Flag readable in server + client contexts.

**Approval Gate:** none

**Linear Sync:** none

```ts
// src/lib/auth/flags.ts
export const isAuthAppEnabled = process.env.NEXT_PUBLIC_AUTH_APP_ENABLED === "true";
```

Commit.

---

## Task 28: Replace `src/app/(app)/(auth)/login/page.tsx` with a flag-gated redirect

**Files:**
- Modify: `src/app/(app)/(auth)/login/page.tsx`
- Create: `src/app/(app)/(auth)/login/legacy-login.tsx` (move existing forms here)

**Dependencies:** Task 27

**Verification:** With flag=true on a `{slug}.playaos.app` host: GET `/login` returns 302 to `https://auth.playaos.app/c/{slug}/login?return_to=https://{slug}.playaos.app/`. With flag=false: existing forms render unchanged.

**Approval Gate:** **User-flow change** — preview deploy mandatory, manual smoke test before merge.

**Linear Sync:** Update PLA-490 with smoke-test results.

```tsx
// src/app/(app)/(auth)/login/page.tsx
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { isAuthAppEnabled } from "@/lib/auth/flags";
import { resolveOrgFromHost } from "@/lib/org-context";
import { LegacyLogin } from "./legacy-login";

export default async function LoginPage() {
  if (!isAuthAppEnabled) return <LegacyLogin />;

  const h = await headers();
  const host = h.get("x-org-host") ?? h.get("host") ?? "";
  const org = await resolveOrgFromHost(host);
  const returnTo = `https://${host}/`;
  // Portal hosts (`{slug}.playaos.app`) get camp branding via /c/{slug}/login.
  // Platform host (`app.playaos.app`) has no org slug — redirect to the neutral
  // PlayaOS surface at auth.playaos.app/login instead. /c/platform/login does NOT
  // exist (no `orgs.slug = "platform"` row); the layout would 404.
  const target = org
    ? `https://auth.playaos.app/c/${org.slug}/login`
    : `https://auth.playaos.app/login`;
  redirect(`${target}?return_to=${encodeURIComponent(returnTo)}`);
}
```

This means `apps/auth` must support `/login` (no slug) as a neutral surface — implemented by the existing `apps/auth/src/app/page.tsx` from Task 1, but expanded in this task to be a real login form (Clerk hosted-style) that 302s back to `return_to` after sign-in. Add to the task: create `apps/auth/src/app/login/page.tsx` that mirrors `/c/[slug]/login/page.tsx` but reads neutral PlayaOS branding instead of a per-camp row.

(`LegacyLogin` is the existing form moved into a sibling component file so the redirect path stays trivial.)

Commit.

---

## Task 29: Same shape for sign-up + sso-callback

**Files:**
- Modify: `src/app/(app)/(auth)/sign-up/page.tsx`
- Modify: `src/app/(app)/(auth)/login/sso-callback/page.tsx`

**Dependencies:** Task 28

**Verification:** Same as Task 28 for each route.

**Approval Gate:** Same.

**Linear Sync:** Note Phase 2 complete.

Commit.

---

## Task 30: Update CLAUDE.md auth section to point at the new flow

**Files:**
- Modify: `CLAUDE.md` (Auth section)

**Dependencies:** Task 29 merged + flag rolled out to production

**Verification:** A reader following CLAUDE.md ends up at `apps/auth/` for new login surface work, not at the deprecated routes.

**Approval Gate:** none

**Linear Sync:** none

Commit.

---

# Phase 3 — Cleanup

Trivial; only when production has been on `NEXT_PUBLIC_AUTH_APP_ENABLED=true` for at least 2 weeks without rollback.

## Task 31: Delete deprecated `(auth)/login/*` source

**Files:**
- Delete: `src/app/(app)/(auth)/login/platform-login-form.tsx`
- Delete: `src/app/(app)/(auth)/login/portal-login-form.tsx`
- Delete: `src/app/(app)/(auth)/login/platform-login-form.test.tsx`
- Delete: `src/app/(app)/(auth)/login/portal-login-form.test.tsx`
- Delete: `src/app/(app)/(auth)/login/[[...rest]]/page.tsx`
- Delete: `src/app/(app)/(auth)/login/legacy-login.tsx`
- Modify: `src/app/(app)/(auth)/login/page.tsx` (remove `LegacyLogin` fallback)

**Dependencies:** Phase 2 stable in prod for 2+ weeks

**Verification:** `pnpm test` + portal build pass after deletion. Manual smoke-test on preview confirms `/login` still 302s correctly.

**Approval Gate:** **Sign-off from operator that Phase 2 has been stable**

**Linear Sync:** Mark PLA-490 done after merge.

Commit.

---

## Task 32: Remove the `NEXT_PUBLIC_AUTH_APP_ENABLED` env flag

**Files:**
- Delete: `src/lib/auth/flags.ts`
- Modify: All `.env.example` files
- Modify: `src/app/(app)/(auth)/login/page.tsx` (remove the flag branch)

**Dependencies:** Task 31

**Verification:** `grep -r NEXT_PUBLIC_AUTH_APP_ENABLED src/` returns no matches.

**Approval Gate:** none

**Linear Sync:** Final comment on PLA-490 — feature complete.

Commit.

---

# Self-review

**Spec coverage:** Every section of the design doc and ADR-014 has at least one task. The threat-model writeup is intentionally not a task here — it's drafted in parallel and posted as a Linear comment per PLA-490's AC. The custom-domains feature is intentionally deferred (Phase 2+ per ADR-014); not in this plan.

**Placeholders:** None. Every code step shows the actual code; every verification step has a concrete command. Tasks 16 (SSO callback), 18 (refresh.ts), 19 (refresh route), 20 (userinfo route), 22 (admin UI), and 25 (Bearer wiring) summarize implementation prose rather than full code; that's a deliberate compression because each follows a pattern already shown in detail elsewhere in the plan (T15 for SSO, T14 for transaction-scoped DB ops, T17 for route shape, the existing admin-actions pattern in the repo). An engineer picking up any of those tasks should follow the referenced pattern.

**Type consistency:** `TokenClaims`, `BrandingProps`, `RedeemResult`, `ClientLookupResult`, `ExchangeResult` are each defined once and used consistently. `scope` is `"embed"` everywhere. `requires_short_session` controls TTL of 300s vs 900s consistently in T11 + T17.

**Cross-task dependencies:** T10 (verifier) blocks T11 (issuer) via the round-trip test. T13 (PKCE) blocks T14 (exchange.ts). T14 + T11 + T10 block T17 (exchange route). T18 blocks T19 (refresh route). T17 blocks T23/T24 (SDKs). Phase 1 as a whole blocks Phase 2. Phase 2 with cooldown blocks Phase 3.

**Operator gates:** Schema-review gates on T4–T8 are pre-existing CLAUDE.md ADR triggers. Security-review gates on T10/T11/T14/T17/T18/T19/T20/T24/T25 are concentrated on the trust-boundary code. T15 (login page) is gated on the threat-model writeup landing per PLA-490 AC. T28–T29 are gated on a successful preview-deploy smoke test.

---

# Execution handoff

Plan complete and saved to `docs/superpowers/plans/2026-05-16-auth-app-clerk-mitm.md`. Two execution options:

**1. Subagent-Driven (recommended)** — dispatches a fresh subagent per task, reviews between tasks, fast iteration, respects task-level approval gates. Best for a plan this large.

**2. Inline Execution** — runs tasks in this session using `executing-plans`. Bounded with approval stops and sync points. Better when an operator wants to drive the cadence in real time.
