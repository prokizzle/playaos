# 52. Per-camp-key CORS policy for the public embed API

Date: 2026-07-09

## Status

Accepted

## Context

The public embed API (`services/api`, `https://api.playaos.app/api/embed/v1/*`) is called
cross-origin from third-party camp marketing sites by the PlayaOS Embed SDK
(`<playaos-dues>`, `<playaos-directory>`, `<playaos-apply>`). CORS is applied globally by a
single `hono/cors` middleware whose origin decision lives in `resolveCorsOrigin`
(`services/api/src/cors-origin.ts`). That function reflected an `Origin` only when its hostname
was `playaos.app`, `*.playaos.app`, a `-feeling-mindful.vercel.app` preview, or localhost — a
static first-party allowlist that never consulted the camp key.

Consequences of the status quo:

- Real customer origins (e.g. `https://mycamp.org`) were CORS-rejected, so embed widgets could
  not function cross-origin on the sites they are built for — the whole point of the embed SDK.
- The `camp_keys.allowed_embed_origins text[]` column already existed and already gated the auth
  `/embed/authorize` popup (via `isAllowedEmbedOrigin`, boundary-safe per PLA-806), but was
  invisible to the API's CORS layer.
- For a missing `Origin` the function returned `"*"`, which is incompatible with
  `credentials: true` and is a wildcard we never want on this surface.

CORS is a browser Same-Origin gate, not an authorization control: the real authz is server-side
(`resolveCampKey` + `authenticateEmbed*`). This policy is defense-in-depth.

## Decision

Reflect a third-party `Origin` in `Access-Control-Allow-Origin` only when it matches an entry in
the requesting camp key's `allowed_embed_origins`. Specifically:

1. Widen `resolveCorsOrigin` to the Context-aware async form hono/cors supports —
   `(origin, c) => Promise<string | null>`.
2. Keep the existing first-party suffix allowlist (platform/portal/auth/preview/dev) unchanged for
   internal callers, on any route.
3. For any other origin, only on the `/api/embed/v1/*` surface, resolve the camp key from the
   request's `camp_key` **query param** — the only key location present on the CORS `OPTIONS`
   preflight, which never carries custom headers like `X-Camp-Key` — load `allowed_embed_origins`
   through a cached resolver, and match with the **shared** `isAllowedEmbedOrigin` helper. That
   matcher moved to `@playa-os/shared/embed` so the CORS layer and the auth popup gate use one
   implementation and cannot drift.
4. Never reflect `"*"`; the missing-`Origin` branch returns `null`.
5. The Embed SDK carries the camp key as a query param (in addition to `X-Camp-Key`) on the
   cross-origin embed endpoints so the preflight can resolve it.
6. Cache the key → allowlist lookup with the same TTL/bounds as `resolveCampKey` (5 min valid /
   30 s null), accepting ≤5-min propagation lag on origin edits. `maxAge` on the CORS preflight is
   lowered to 300 s to bound how long a browser reuses a positive embed decision.
7. Camp admins manage `allowed_embed_origins` per key in the platform console under
   **Developer → Embed widget origins**; entries are validated + normalized on write.

## Consequences

- Camp sites work cross-origin only after an admin registers their origin(s) for the key.
- No wildcard third-party reflection; `credentials: true` is now spec-correct because ACAO is
  always a concrete echoed origin.
- CORS blocking cannot be used to probe key validity: unknown key, revoked key, unconfigured
  allowlist, and unauthorized origin all yield the same headerless result.
- The CORS decision may lag the uncached `/config` and auth-popup revocation paths by up to one
  cache TTL, and a positive preflight is browser-cached for `maxAge` (300 s); the server-side
  authz gate remains authoritative, so a stale CORS decision never leaks data.
- `/schedule/:token/*` booking routes carry no camp key and are not covered by per-key CORS; they
  remain on the first-party allowlist. Adding external booking-embed support is future work.
- One shared origin matcher (`@playa-os/shared/embed`) removes the drift risk between the two
  enforcement points (CORS + auth popup).
