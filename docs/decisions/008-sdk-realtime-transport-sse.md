# ADR-008: SDK realtime transport — Server-Sent Events over fetch

**Status**: Accepted
**Date**: 2026-05-06
**Context**: The `@playaos/sdk` needs a way to deliver realtime updates (dues paid, member joined, application submitted) to embedded camp sites. Three transports were viable; we pick one and document why.

## Decision

Realtime events are delivered to the SDK as **Server-Sent Events** over a PlayaOS-side endpoint at `GET /api/v1/realtime/{channel}`. The SDK uses the `fetch` API with `ReadableStream` (not the browser's native `EventSource`) so it can send the `Authorization: Bearer pk_live_*` header — `EventSource` is locked to cookies/query-string auth, neither of which works for our API-key model.

Backend mapping from public channel names (e.g. `dues.updates`) to internal Supabase Realtime channels lives behind the SSE endpoint and is a separate, swappable concern.

## What we considered and rejected

| Option | Bundle cost | Credential exposure | Ops | Fits API-key auth? |
| -- | -- | -- | -- | -- |
| **A.** Direct Supabase Realtime via `supabase-js` | ~200 kB | Camps see Supabase URL + anon key | Free (Supabase handles) | No — needs Supabase JWT, not API key |
| **B.** PlayaOS-side SSE endpoint (chosen) | ~0 kB (fetch + manual parser) | None (uses API key) | New endpoint + connection mgmt | Yes — `Authorization: Bearer` |
| **C.** PlayaOS-side WebSocket | Small (native `WebSocket`) | None | New endpoint, harder to scale than SSE | Yes — pass key as query param or first frame |

## Rationale

### Why not A (direct Supabase)

- `supabase-js` is ~200 kB minified+gzipped; that's prohibitive for a drop-in widget loaded on a marketing-shaped camp site.
- The auth model would force us to surface Supabase credentials (URL + anon key) to camps, exposing implementation choice and creating a long-term migration anchor. The whole point of the PlayaOS API is that camps depend on PlayaOS, not on our internal data store.
- Anon-key + RLS would put tenant-isolation logic in the camp's bundle. We already have that in our backend.

### Why not C (WebSocket)

- WebSocket only beats SSE when the client needs to send messages back over the same connection. The v1 SDK is read-only (the SDK *receives* events; mutations go through normal POST/PATCH endpoints). A bidirectional protocol is overkill.
- WebSocket connections don't play well with HTTP caching, request logging, or middleware that assumes a request/response pair. SSE flows through that stack naturally.
- WebSocket scaling at our size has more failure modes than SSE (sticky sessions, ping/pong management, frame fragmentation).

### Why fetch + ReadableStream (not native EventSource)

The browser's `EventSource` is the textbook SSE client, but it has a hard limitation: **it does not support custom request headers**. Auth would have to ride on cookies (cross-origin-tricky for a drop-in SDK) or as a query parameter (`?apiKey=...`, which leaks the key into URLs, server logs, browser history, and `Referer` headers — CWE-598).

Modern browsers support `fetch()` with `ReadableStream` response bodies. The SDK does the SSE framing parse itself (the format is trivial: `event: <name>\ndata: <json>\n\n` records separated by blank lines). The `useRealtime()` hook filters records with empty `data:` payloads — the backend emits those as keepalives on placeholder channels so they don't overwrite the consumer's last real payload. This buys us:

1. Header-based auth — same `Authorization: Bearer pk_live_*` as every other API call.
2. `AbortController` cleanup — no listener leaks on unmount/channel change.
3. ~0 kB bundle cost (the parser is ~30 LOC).

The cost is one small SSE parser in the SDK, which we'd have to write either way to validate event payloads.

### Reconnection strategy

- Exponential backoff: 1 s → 2 s → 4 s → 8 s → 16 s, capped at 30 s.
- Reconnect on transient errors (network drop, 5xx). Do **not** reconnect on 401/403 — those mean the API key was revoked or lacks scope; reconnecting would just hammer auth.
- Reset the backoff on a successful event after reconnect.

### Channel naming

Public SDK channels are stable, namespaced, and dot-delimited:
- `dues.updates` — dues row inserts/updates for any member of the org
- `members.joined` — new approved member
- `applications.submitted` — new application row

The internal mapping (which Supabase Realtime channels feed which public channels) is a backend concern. If we move off Supabase Realtime later, the public API stays identical.

## Consequences

### Good

- Drop-in widgets stay tiny — SDK bundle adds ~50 LOC for the SSE parser, no transitive deps.
- Auth is uniform with the rest of the API surface: `Authorization: Bearer pk_live_*` everywhere.
- Public channel names (`dues.updates`, `members.joined`, …) are stable. If we move off Supabase Realtime later, the SDK contract doesn't move with it.
- Per-channel scope gating (`dues.updates` requires `dues:read`, etc.) keeps cross-scope reads aligned with the REST endpoints — a key with only `members:read` cannot subscribe to `dues.updates`.
- Long-lived SSE connections flow through normal HTTP middleware (auth, rate limit, error handler) — no special protocol stack.

### Bad

- We own a small SSE parser in the SDK, where most apps would just import `EventSource`. Worth it for header-based auth, but it is code we have to maintain.
- Reconnection logic lives in the SDK (backoff, abort, terminal-on-401). This is consistent with the rest of our hook patterns but is inevitably more code than `new EventSource(url)`.
- SSE has no native bidirectional channel. If a future SDK feature needs the embed to *send* server events (presence, typing indicators), we'd add a separate WebSocket or a normal POST endpoint — the realtime transport is read-only by design.
- Long-lived connections show up as one request against the rate limit but stream events for hours. We accept this for now; if reconnect-storms become a problem, ship a per-connection idle timeout in a follow-up.

## Out of scope (this ADR)

- Specific channel-to-event-source mappings — those are per-channel implementations.
- Per-connection idle timeout / reconnect-storm protection at the API layer (ships as a follow-up if it becomes a problem in practice).
- A dedicated `realtime:subscribe` scope. For now, channel access is gated by the matching read scope of the underlying resource (e.g. `dues:read` for `dues.updates`). A separate scope can ship later if we want finer control.

## Implementation tracking

- This PR: SSE endpoint + heartbeat channel + `useRealtime` hook + ADR + per-channel scope authorization.
- Follow-up: wire the three named channels (`dues.updates`, `members.joined`, `applications.submitted`) to internal Supabase Realtime listeners.
