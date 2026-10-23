# ADR 0002: Extract Burn Sync Diff Helpers

## Status

Accepted

## Context

The `sync-burn-data` Edge Function needs to compare a pre-sync database snapshot
with post-sync Burning Man API IDs before deciding whether to send push
notifications. Keeping this logic inside the served function makes it hard to
unit test without starting the Edge runtime.

## Decision

Keep pure diff and notification-copy helpers in `supabase/functions/sync-burn-data/diff.ts`.
The served function remains responsible for IO, auth, fetching, persistence, and
notification delivery.

## Consequences

The diff logic can be tested directly with Deno unit tests, including duplicate
ID regression cases, while the Edge Function entry point stays focused on
orchestration.
