# ADR-095: waffles-admin's PlayaOS backend facade

**Status**: Accepted
**Date**: 2026-09-24
**Context**: PLA-1188, extending [ADR-085](085-waffles-consumes-the-public-api.md) and [ADR-086](086-api-member-token-alongside-org-key.md). ADR-085 settled that waffles-admin reaches PlayaOS only over REST `/api/v1` through the published `@playaos/api-client`, and ADR-086 settled how a member is carried (a Supabase session JWT in `X-PlayaOS-Member-Token`, alongside the org key). What neither settled is the *shape* of the adapter inside waffles-admin, or how an org-key-only path is kept away from request code. This records that shape so PLA-1189's domain-by-domain swap has one seam to target.

## Decision

waffles-admin adopts its REST backend through a **domain-operation facade** under `src/lib/playaos/`.

- **Domain operations, not a query-builder shim.** Each domain gets a module exposing the operations the app actually needs, with two implementations — `legacy` (the existing Supabase code, moved behind the operation) and `playaos` (`@playaos/api-client`). `src/lib/playaos/` must not emulate `supabase.from().select().eq()` over REST.
- **Member-bound by construction.** Request code (server actions, pages, route handlers) calls `getPlayaos(memberToken)`. It builds the client with `client.withMember(token)` and there is no way to obtain the facade without a token, so an org-key-only client cannot be reached from request code by accident.
- **One org-key-only client, quarantined.** `src/lib/playaos/system.ts` exposes `getSystemClient()` for **cron and webhook routes only** — paths with no acting person. It is not re-exported from the facade barrel, and an import-guard test fails if any file outside `src/app/api/cron/**` and `src/app/api/webhooks/**` imports it — matching `import`/`export … from`, side-effect imports, dynamic `import()` and `require()` specifiers. A barrel that re-exported it is caught; a module path assembled at runtime is not.
- **One global flag.** `PLAYAOS_BACKEND=legacy|playaos` (default `legacy`) is read once when the facade module loads and selects the implementation per domain. Production flips it **once**, at Phase 5 (PLA-1172).
- **Per-domain overrides are local-only.** `PLAYAOS_BACKEND__<DOMAIN>` exists for development and rehearsal — the two databases hold different ids until the Phase 3 migration — and `resolveBackend()` throws if one is set with `NODE_ENV=production`, so a split can never ship.
- **Credentials are server-side.** `PLAYAOS_API_URL` and `PLAYAOS_API_KEY` (the org key) are read from non-`NEXT_PUBLIC_*` env; the accessor refuses to run in the browser.
- **Delete the legacy half** of each domain once its call sites are gone.

The first domain proven through the seam is **session**: `getCurrentMember()` resolves over `GET /members/me` with the bound member token (playaos) or from the existing Supabase profile read (legacy), returning one normalized shape.

## Rationale (or "Why X over Y")

**A query-builder shim would be a second PostgREST.** Emulating `from/select/eq` over REST re-implements query semantics for 98 tables, hides N+1 request storms behind an API that looks local, and leaves nowhere to bind the member token. Domain operations make the request count and the credential visible at the call site.

**The token requirement is a compile-ish guard, not a convention.** ADR-086's whole point is that the person is a credential the member holds. If the facade could be built without one, a single careless call site would silently become an org-level read. Requiring the token in the factory removes that failure mode.

**The system client needs a wall.** Cron and webhooks legitimately have no member, but request code never should. A test that walks `src/` turns "don't import this from a page" from a comment into an enforced boundary, matching how the repo already guards analogous invariants.

**A global flag with local overrides.** Production must not run two databases against two identity spaces; a single switch keeps the cutover atomic. Local per-domain overrides are what make the swap incremental without shipping a split.

## Consequences

### Good

- One seam for PLA-1189's domain swap; each domain can land and be tested independently with the API mocked at the client boundary.
- Member-scoped reads cannot silently degrade to org-level: the facade demands a token and the system client is fenced.
- The cutover is one flag flip, reversible until Phase 6.

### Bad / Risks

- **Two implementations per domain** until the call sites are gone — duplication by design, and a risk that the legacy half is not exercised when the flag is on. Tests must cover both.
- **Chattiness** (ADR-085, consequence 3) is now structural: the shim deliberately does not batch. N+1 shapes must be found per domain as it swaps.
- The import-guard test matches import specifiers, so it catches a barrel re-export of `system` (the barrel is not an allowed importer) but would not catch a runtime string built dynamically.

## Related

- [ADR-085: waffles-admin consumes the public API](085-waffles-consumes-the-public-api.md)
- [ADR-086: Member-scoped API calls carry the member's JWT](086-api-member-token-alongside-org-key.md)
- [ADR-087: Authenticated writes move to /api/v1](087-authenticated-writes-move-to-api-v1.md)
- [ADR-054: REST is canonical, tRPC frozen](054-api-paradigm-rest-canonical-trpc-frozen.md)
- [Feature: Public API and Embeds](../../context/intent/feature-public-api-and-embeds.md)
