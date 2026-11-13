## 2026-11-13 — Portal member API writes ignore the remembered event cookie (playa-0i3qp.11.136)

- `apps/portal/src/middleware.ts` no longer falls back to the `playaos-event-context` cookie for a non-GET, non-HEAD `/api/member/*` request. A write takes an explicit `?eventId=`, else the configured camp year (or 409), as a cookie-less mobile call already did.
- The cookie names the last event any tab selected, not the event the form rendered, so a write could land in another event. GET reads keep the fallback (`join-shelter-form`, `member-search-input`).
- No portal browser code sends a non-GET to `/api/member/*`. Member writes go through server actions bound to the rendered scope. wafflecamp-mobile sends Bearer auth only and never holds the cookie, so its behaviour does not change.
- `getMemberApiEventScope`'s JSDoc now describes the header, the GET-only cookie fallback and the configured-year default.
