# Decision: Replace next-axiom with the @axiomhq/nextjs SDK

## Context

`next-axiom` is deprecated. The shared portal logger used its `log` singleton, which never flushed, and the portal and platform apps never sent anything to Axiom.

## Decision

`@playa-os/portal-infra/axiom/*` holds one isomorphic logger built on `@axiomhq/logging`, `@axiomhq/js` and `@axiomhq/nextjs/client`.

- The server sends events with a server-only `AXIOM_TOKEN`. The browser sends them through each app's `POST /api/axiom`.
- Without `AXIOM_TOKEN` and `AXIOM_DATASET` the logger is a silent no-op.
- Logging never throws or blocks a request. Credentials are redacted in messages and fields. `onRequestError` logs no headers and no query strings.
- `/api/axiom` is public in every app, rate-limited per IP and capped per batch.
- Root, portal, platform and wafflecamp (a local copy) are wired. `services/api`, `apps/auth` and brc are unchanged.
- Check for a Vercel→Axiom log drain before setting `AXIOM_TOKEN`: with both, `logError` lines are ingested twice.

See [ADR-137](../../docs/decisions/137-axiom-nextjs-sdk.md).

## Related

- [ADR-137](../../docs/decisions/137-axiom-nextjs-sdk.md)

## Status
- **Created**: 2026-12-25 (Phase: Build)
- **Status**: Accepted
