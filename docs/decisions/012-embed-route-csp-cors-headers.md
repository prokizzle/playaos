# ADR-012: CSP and CORS Headers for Embed Routes

**Status**: Accepted
**Date**: 2026-05-09
**Context**: PLA-402 — The SDK embeds PlayaOS widgets (payment, dues badge) on third-party sites. Without HTTP security headers, embed routes have no XSS protection and no framing policy.

## Decision

Embed routes (`/checkout`, future `/api/embed/v1/*`) get security headers via the `headers()` function in `next.config.mjs`.

### Content-Security-Policy for embed pages

```text
default-src 'none';
script-src 'self' 'unsafe-inline' https://js.stripe.com https://widgets.givebutter.com;
frame-src https://js.stripe.com https://widgets.givebutter.com;
connect-src 'self' https://api.stripe.com;
style-src 'self' 'unsafe-inline';
img-src 'self' data: https:;
font-src 'self' data:;
form-action 'self' https://js.stripe.com;
frame-ancestors *;
```

- `default-src 'none'` — deny-all baseline
- `script-src` includes `'self'`, `'unsafe-inline'`, and the two payment provider origins; no wildcard, no `'unsafe-eval'`. `'unsafe-inline'` is required for Next.js App Router: it injects inline bootstrap/hydration scripts that cannot be removed without nonce support (tracked as a follow-up in PLA-402)
- `frame-src` matches `script-src` — Stripe and Givebutter both use iframes internally
- `connect-src` restricted to self + `api.stripe.com` only; no wildcard prevents card-timing exfiltration via fetch
- `style-src 'self' 'unsafe-inline'` — `'self'` covers Next.js CSS files; `'unsafe-inline'` is needed because shadow DOM blocks external stylesheets from reaching embed widgets
- `form-action` restricted to prevent a hosted page from redirecting card form submissions to an attacker origin
- `frame-ancestors *` — embed pages are designed to be iframed on any third-party site; `X-Frame-Options: ALLOWALL` is not a valid header value (only `DENY` and `SAMEORIGIN` exist)

### CORS for public embed API routes

`/api/embed/v1/*` gets `Access-Control-Allow-Origin: *` because these are public, unauthenticated endpoints (org config, tiers, form schema) that any third-party site must call. Authenticated embed endpoints validate an embed JWT instead of relying on CORS.

### Known limitation: CSP string is duplicated

`next.config.mjs` is plain ESM and cannot import TypeScript modules at build time. The `EMBED_CSP` constant in `src/lib/embed/security.ts` is therefore duplicated in `next.config.mjs`. A sync-drift test in `security.test.ts` asserts each directive of `EMBED_CSP` appears in `next.config.mjs`. A migration to `next.config.ts` would eliminate the duplication.

## Consequences

**Positive**:
- CSP blocks XSS payloads injected into embed pages at the HTTP layer
- `frame-ancestors *` correctly permits embedding on any third-party site
- CORS `*` on public endpoints lets any site call them without preflight errors

**Negative**:
- `style-src 'unsafe-inline'` weakens inline-style XSS protection; this is an accepted trade-off until the SDK fully migrates to CSS-in-JS or shadow-DOM scoped styles
- CSP duplication is a maintenance risk mitigated by the sync test
- Per-process rate limiter in `src/lib/embed/rate-limit.ts` scales with instance count; a shared backend (Supabase KV or Redis) is needed for strict global limits (tracked in PLA-402 follow-up)
