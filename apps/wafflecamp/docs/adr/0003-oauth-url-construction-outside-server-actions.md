# ADR 0003: Keep OAuth URL Construction Outside Server Actions

## Status

Accepted

## Context

`getSignedGoogleAuthUrl` must run server-side because it authenticates the current
user and signs OAuth state with server-only configuration. The URL construction
itself is pure synchronous logic: validate requested scopes, build state, sign it,
and format the Google authorization URL.

Next.js requires every export from a `"use server"` file to be an async function.
Keeping pure synchronous helpers in server-action files either violates that
constraint or forces async wrappers around logic that does not need auth, IO, or
request context.

## Decision

Keep pure OAuth URL construction helpers in files without a `"use server"`
directive. Server actions import those helpers and stay responsible for auth,
error handling, and request-scoped orchestration.

The current pattern is:

- `src/lib/google/oauth-state.ts`: pure `buildSignedGoogleAuthUrl` helper.
- `src/lib/google/actions.ts`: async `getSignedGoogleAuthUrl` server-action
  wrapper.

## Consequences

The helper can be tested directly without auth machinery or async coordination.
Server-action files remain thin wrappers around authentication, result handling,
and orchestration. Future OAuth or signed-state flows should use the same split
when URL/state construction does not require request context.
