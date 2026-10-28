# ADR 0010: Inbox API reads and selective receipts

Date: 2026-10-10
Status: accepted

## Context
Inbox RPCs and receipt writes cannot reach legacy storage after canonical authentication activation.
The existing notification preference API is unrelated; whole-inbox markSeen loses individual reads.

## Decision
Read `/api/member/inbox?limit=100&offset=0`; keep the existing latest-100-message screen window.
Use one account/API-host-scoped query for rows and the whole-inbox unread count. Normalize nullable
send times to creation time. Both canonical and legacy adapters return a fixed safe message shape.

Acknowledge explicit displayed IDs with `PUT /api/member/inbox`. Include the read's verified profile
and backend expectations, requiring writeVersion 1; never infer identity from the auth subject or
older host responses. The companion verifies expectations against its authenticated actor before
writing. Receipts are immediate API operations, not offline queued edits. Failures propagate with
no direct-storage fallback; bulk success refreshes the actual unread count rather than forcing zero.

Push receipt/tap and foreground transitions invalidate the shared API query. The retained unused
legacy realtime hook also invalidates that query. This is not native auth or realtime activation.

## Alternatives
Whole-inbox seen acknowledges unseen arrivals. Device-local receipts split state. Legacy fallback
crosses backend identity. Unscoped cached rows or acknowledgements cannot be used after migration.

## Verification
Check list/count cache sharing, errors, nullable fields, target expectations, selected IDs, account
and host isolation, badge refresh, foreground/push invalidation, and no writes without fresh context.
Verify full coverage gates, types, lint, mesh links/examples and a local iOS export. Device/provider
acceptance and deployment remain separate: ADR-107 schema/API, companion adapter, then mobile.

## Related
- [Backend boundary](../../context/decisions/002-auth-and-backend-boundaries.md)
- [Migration ledger](../migrations/playaos-mobile.md)
