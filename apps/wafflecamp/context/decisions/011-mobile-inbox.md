# Decision: Mobile inbox adapter

## Context
Mobile needs per-message read receipts. Notification preferences and whole-inbox seen timestamps
cannot replace that behavior. The installed SDK 0.56 predates the new canonical inbox methods.

## Decision
Expose authenticated `GET /api/member/inbox` and `PUT /api/member/inbox` with explicit IDs.
Canonical mode uses a small server-only REST bridge to ADR-107 `/notifications/inbox` and
`/notifications/inbox/read`, attaching the verified member token and server org key. Validate
upstream responses, preserve API rejections and never fall back to legacy storage. The bridge can
be replaced with SDK methods after publication; this adapter does not require that release.

Legacy mode uses the existing bearer-bound notification RPCs (latest 100 rows and whole unread
count) and receipt upsert. Validate every supplied ID against that authenticated inbox before any
write; do not use a service client. Legacy pagination is limited to its existing 100-row window.
Both modes return a fixed message allowlist and optional link metadata. Identity comes from auth,
not query/body fields. Individual and bulk writes never use the whole-inbox seen endpoint. Each read returns verified
profile/backend/write-version context; each acknowledgement must match it, closing account and
backend transitions between display and submission.

## Rationale
One mobile contract preserves selective receipts while keeping credentials out of the native app.

## Alternatives Considered
Publishing a new SDK would add a release dependency. Whole-inbox seen would acknowledge unrelated
messages. Client-side receipts and legacy fallback would split read state or cross backend identity.

## Outcomes
Local verification is recorded in the changelog. Deploy ADR-107 schema/API first, then this adapter,
then mobile. Native OAuth and backend activation remain separate gates.

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Auth and access](../intent/feature-auth-access.md)
- [API reference](../../docs/api/README.md)

## Status
- **Created:** 2026-10-10 (Phase: Build)
- **Status:** Accepted
