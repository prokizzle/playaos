# PlayaOS OAuth Client Mode Env Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Represent BRC's two PlayaOS OAuth clients (public/PKCE and confidential) as distinct, clearly-named env vars selected by a mode flag, with one resolver shared by all three OAuth call sites.

**Architecture:** A client+server-safe module (`oauth-client.ts`) resolves the active client id and mode from `NEXT_PUBLIC_*` vars. A server-only module (`oauth-client.server.ts`) adds the confidential secret, returning it only in confidential mode. The `sign-in` page, the exchange route, and `refreshSession` call the resolver instead of reading `process.env` directly. Legacy vars stay as fallbacks for safe rollout.

**Tech Stack:** Next.js 16 App Router, TypeScript. No test framework — verification is `npx tsc --noEmit`, `pnpm lint`, `pnpm build`.

**Spec:** `docs/superpowers/specs/2026-06-03-playaos-client-mode-env-design.md`

**Deviation from spec (decided during planning):** The spec said `import "server-only"` in the server module. That package is not installed, and `refreshSession` (a consumer) is bundled into the edge `middleware.ts`. To avoid adding a dependency and shipping it into the edge bundle, the server module uses the `.server.ts` suffix plus a top-level `typeof window` guard — same isolation intent (throws if imported into a client bundle), no new dep, no edge-build risk.

---

## File Structure

- **Create** `lib/playaos/oauth-client.ts` — `ClientMode` type, `getClientMode()`, `getActiveClientId()`. NEXT_PUBLIC only. Client + server safe.
- **Create** `lib/playaos/oauth-client.server.ts` — `getActiveClientCredentials()`. Adds confidential secret. Server-only (window guard).
- **Modify** `app/sign-in/page.tsx` — use `getActiveClientId()`.
- **Modify** `app/api/auth/session/route.ts` — use `getActiveClientCredentials()` for the exchange.
- **Modify** `lib/playaos/session.ts` — `refreshSession` uses `getActiveClientCredentials()`.
- **Modify** `.env.example` — add new vars, mark legacy deprecated.

---

### Task 1: Client-safe client resolver (mode + active id)

**Files:**
- Create: `lib/playaos/oauth-client.ts`

- [ ] **Step 1: Create the module**

```ts
// lib/playaos/oauth-client.ts
// Resolves the ACTIVE PlayaOS OAuth client id + mode from NEXT_PUBLIC_* env
// vars. NO secret reads here — safe to import from client components. The
// confidential secret lives in oauth-client.server.ts.
//
// authorize (<PlayaOSLogin>) → exchange (/api/auth/session) → refresh
// (lib/playaos/session.ts) must all use the SAME client. This module is the
// single source of truth for which client that is.

export type ClientMode = "public" | "confidential";

// Default to confidential — the mode that issues refresh tokens for persistent
// admin sessions. Any unrecognized value also falls back to confidential.
export function getClientMode(): ClientMode {
  return process.env.NEXT_PUBLIC_PLAYAOS_CLIENT_MODE === "public"
    ? "public"
    : "confidential";
}

export function getActiveClientId(): string | undefined {
  const typed =
    getClientMode() === "confidential"
      ? process.env.NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID
      : process.env.NEXT_PUBLIC_PLAYAOS_PUBLIC_CLIENT_ID;
  // Legacy fallback during migration: the old single-client var.
  return typed || process.env.NEXT_PUBLIC_PLAYAOS_CLIENT_ID || undefined;
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: clean (no errors).

- [ ] **Step 3: Commit**

```bash
git add lib/playaos/oauth-client.ts
git commit -m "feat(auth): add client-safe PlayaOS client-mode resolver"
```

---

### Task 2: Server-only credentials resolver

**Files:**
- Create: `lib/playaos/oauth-client.server.ts`

- [ ] **Step 1: Create the module**

```ts
// lib/playaos/oauth-client.server.ts
// Server-only resolver for the active client's credentials (includes the
// confidential secret). Not using the `server-only` package: refreshSession is
// bundled into edge middleware, so we guard against client bundling at runtime
// (top-level window check) and rely on the .server.ts suffix for intent.
import { getActiveClientId, getClientMode, type ClientMode } from "./oauth-client";

if (typeof window !== "undefined") {
  throw new Error("oauth-client.server.ts must not be imported into client code");
}

export type ActiveClientCredentials = {
  mode: ClientMode;
  clientId: string | undefined;
  // Present only in confidential mode. Never send a secret to a public client —
  // the IdP rejects that with `unexpected_secret` (HTTP 401).
  clientSecret: string | undefined;
};

export function getActiveClientCredentials(): ActiveClientCredentials {
  const mode = getClientMode();
  return {
    mode,
    clientId: getActiveClientId(),
    clientSecret:
      mode === "confidential"
        ? process.env.PLAYAOS_CONFIDENTIAL_CLIENT_SECRET ||
          process.env.PLAYAOS_CLIENT_SECRET || // legacy fallback
          undefined
        : undefined,
  };
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: clean.

- [ ] **Step 3: Commit**

```bash
git add lib/playaos/oauth-client.server.ts
git commit -m "feat(auth): add server-only PlayaOS credentials resolver"
```

---

### Task 3: Wire the sign-in page to the resolver

**Files:**
- Modify: `app/sign-in/page.tsx`

- [ ] **Step 1: Add the import**

At the top with the other imports, add:

```tsx
import { getActiveClientId } from "@/lib/playaos/oauth-client";
```

- [ ] **Step 2: Replace the clientId read**

Find:

```tsx
  const clientId = process.env.NEXT_PUBLIC_PLAYAOS_CLIENT_ID;
  const slug = process.env.NEXT_PUBLIC_PLAYAOS_ORG_SLUG;
```

Replace with:

```tsx
  const clientId = getActiveClientId();
  const slug = process.env.NEXT_PUBLIC_PLAYAOS_ORG_SLUG;
```

(The existing `if (!clientId || !slug)` "not configured" guard is unchanged and now covers a missing active id.)

- [ ] **Step 3: Typecheck + lint**

Run: `npx tsc --noEmit && pnpm lint`
Expected: clean.

- [ ] **Step 4: Commit**

```bash
git add app/sign-in/page.tsx
git commit -m "feat(auth): sign-in uses active-client resolver"
```

---

### Task 4: Wire the token exchange route

**Files:**
- Modify: `app/api/auth/session/route.ts`

- [ ] **Step 1: Replace the module-level client consts with the import**

Find:

```ts
import { verifyIdToken, isBrcAdmin } from "@/lib/playaos/verify";
import { setSessionCookie, clearSessionCookie } from "@/lib/playaos/session";

const CLIENT_ID = process.env.NEXT_PUBLIC_PLAYAOS_CLIENT_ID ?? "";
const CLIENT_SECRET = process.env.PLAYAOS_CLIENT_SECRET || undefined;
const AUTH_BASE =
  process.env.NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL ?? "https://auth.playaos.app";
```

Replace with:

```ts
import { verifyIdToken, isBrcAdmin } from "@/lib/playaos/verify";
import { setSessionCookie, clearSessionCookie } from "@/lib/playaos/session";
import { getActiveClientCredentials } from "@/lib/playaos/oauth-client.server";

const AUTH_BASE =
  process.env.NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL ?? "https://auth.playaos.app";
```

- [ ] **Step 2: Resolve credentials inside POST and update the guard**

Find:

```ts
export async function POST(req: Request) {
  if (!CLIENT_ID) {
    return NextResponse.json(
      { ok: false, reason: "client-not-configured" },
      { status: 500 },
    );
  }
```

Replace with:

```ts
export async function POST(req: Request) {
  const { clientId, clientSecret } = getActiveClientCredentials();
  if (!clientId) {
    return NextResponse.json(
      { ok: false, reason: "client-not-configured" },
      { status: 500 },
    );
  }
```

- [ ] **Step 3: Update the exchangeCode call**

Find:

```ts
      exchangeCode({
        authBaseUrl: AUTH_BASE,
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
        code,
        codeVerifier,
        redirectUri,
      }),
```

Replace with:

```ts
      exchangeCode({
        authBaseUrl: AUTH_BASE,
        clientId,
        clientSecret,
        code,
        codeVerifier,
        redirectUri,
      }),
```

- [ ] **Step 4: Typecheck + lint**

Run: `npx tsc --noEmit && pnpm lint`
Expected: clean. (Confirm no remaining references to `CLIENT_ID`/`CLIENT_SECRET`.)

- [ ] **Step 5: Commit**

```bash
git add app/api/auth/session/route.ts
git commit -m "feat(auth): exchange uses active-client resolver; secret only when confidential"
```

---

### Task 5: Wire refreshSession

**Files:**
- Modify: `lib/playaos/session.ts`

- [ ] **Step 1: Add the import**

At the top with the other imports add:

```ts
import { getActiveClientCredentials } from "./oauth-client.server";
```

- [ ] **Step 2: Replace the env reads in `refreshSession`**

Find:

```ts
  const clientSecret = process.env.PLAYAOS_CLIENT_SECRET;
  const clientId = process.env.NEXT_PUBLIC_PLAYAOS_CLIENT_ID;
  if (!clientSecret || !clientId) {
    Sentry.captureMessage("playaos refresh: missing confidential client env", {
      level: "error",
      tags: { kind: "playaos", op: "refresh-config" },
    });
    return null;
  }
```

Replace with:

```ts
  const { clientId, clientSecret } = getActiveClientCredentials();
  if (!clientSecret || !clientId) {
    Sentry.captureMessage("playaos refresh: missing confidential client env", {
      level: "error",
      tags: { kind: "playaos", op: "refresh-config" },
    });
    return null;
  }
```

(Behavior unchanged in confidential mode. In public mode `clientSecret` is `undefined` → returns null; public clients have no refresh token, and `middleware.ts` only calls `refreshSession` when `payload.refreshToken` exists, so this path isn't reached for public sessions.)

- [ ] **Step 3: Typecheck + lint**

Run: `npx tsc --noEmit && pnpm lint`
Expected: clean.

- [ ] **Step 4: Verify middleware (edge) still builds with the new server import**

Run: `pnpm build`
Expected: build succeeds, including the `/admin/:path*` middleware. If the edge build rejects the `typeof window` guard module, move the secret read inline into `refreshSession` (read `process.env.PLAYAOS_CONFIDENTIAL_CLIENT_SECRET || process.env.PLAYAOS_CLIENT_SECRET`) and keep `getActiveClientId()`/`getClientMode()` from the client-safe module — but the guard runs only at import and `window` is undefined in edge, so this is expected to pass.

- [ ] **Step 5: Commit**

```bash
git add lib/playaos/session.ts
git commit -m "feat(auth): refreshSession uses active-client resolver"
```

---

### Task 6: Document env vars

**Files:**
- Modify: `.env.example`

- [ ] **Step 1: Replace the single client-id line with the new block**

Find (around line 76):

```
NEXT_PUBLIC_PLAYAOS_CLIENT_ID=
NEXT_PUBLIC_PLAYAOS_ORG_SLUG=
NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL=https://auth.playaos.app
```

Replace with:

```
# Which PlayaOS OAuth client the admin flow uses.
#   public       = PKCE-only, no secret, NO refresh tokens (sessions end at idToken TTL)
#   confidential = uses PLAYAOS_CONFIDENTIAL_CLIENT_SECRET, issues refresh tokens
# Default when unset: confidential.
NEXT_PUBLIC_PLAYAOS_CLIENT_MODE=confidential
# Public/PKCE client id.
NEXT_PUBLIC_PLAYAOS_PUBLIC_CLIENT_ID=
# Confidential client id (issues refresh tokens).
NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID=
# Confidential client secret (server-only; required when mode=confidential).
PLAYAOS_CONFIDENTIAL_CLIENT_SECRET=

# DEPRECATED — read only as a migration fallback. Prefer the typed vars above.
# NEXT_PUBLIC_PLAYAOS_CLIENT_ID=
# PLAYAOS_CLIENT_SECRET=

NEXT_PUBLIC_PLAYAOS_ORG_SLUG=
NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL=https://auth.playaos.app
```

- [ ] **Step 2: If `PLAYAOS_CLIENT_SECRET` appears elsewhere in `.env.example`, mark it deprecated**

Check the secrets section (near `PLAYAOS_API_KEY`). If a standalone `PLAYAOS_CLIENT_SECRET=` line exists there, prefix it with a `# DEPRECATED — use PLAYAOS_CONFIDENTIAL_CLIENT_SECRET` comment. If it doesn't exist, skip.

- [ ] **Step 3: Commit**

```bash
git add .env.example
git commit -m "docs(env): document PlayaOS client-mode + typed client vars"
```

---

### Task 7: Final verification + PR

- [ ] **Step 1: Full verification**

Run: `npx tsc --noEmit && pnpm lint && pnpm build`
Expected: tsc clean, lint clean (pre-existing warnings only), build succeeds including middleware.

- [ ] **Step 2: Grep for leftover direct reads**

Run: `grep -rn "NEXT_PUBLIC_PLAYAOS_CLIENT_ID\|process.env.PLAYAOS_CLIENT_SECRET" app lib`
Expected: only the fallback reads inside `lib/playaos/oauth-client.ts` and `lib/playaos/oauth-client.server.ts`. No direct reads remain in `sign-in`, the exchange route, or `refreshSession`.

- [ ] **Step 3: Push + open PR**

```bash
git push -u origin nick/playaos-client-mode-env
gh pr create --title "feat(auth): PlayaOS client-mode env scheme (public vs confidential)" --body "Implements docs/superpowers/specs/2026-06-03-playaos-client-mode-env-design.md. Distinct typed client vars + NEXT_PUBLIC_PLAYAOS_CLIENT_MODE selector (default confidential). Single resolver shared by authorize/exchange/refresh; secret sent only in confidential mode (fixes latent public-client unexpected_secret 401). Legacy vars kept as fallback."
```

---

## Notes for rollout (post-merge, not code)

- Set in Vercel (prod + preview) and local `.env.local`:
  `NEXT_PUBLIC_PLAYAOS_PUBLIC_CLIENT_ID=9722eb74-56a6-49ee-b227-423aebceb57b`,
  `NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID=d8057ff9-27b9-4f28-ac96-826b196c91a7`,
  `NEXT_PUBLIC_PLAYAOS_CLIENT_MODE=confidential`, and `PLAYAOS_CONFIDENTIAL_CLIENT_SECRET` once provisioned.
- Confidential mode requires the `d8057ff9…` secret to actually exist in PlayaOS (its `client_secret_hash` is currently null). Until then, `NEXT_PUBLIC_PLAYAOS_CLIENT_MODE=public` + the public id is a working stopgap (no refresh tokens).
