## 2026-11-13 — BRC event picker degrades when the event list is refused (playa-0i3qp.11.144)

- The member event picker reads the camp's published events with the server API key, and `GET /v1/events` requires `org:read` on that key. A refused or failed list (401, 403, 5xx) no longer reaches the error boundary.
- `loadForEventSelection` logs the failure with its status (`console.error` tagged `[brc][event-picker]` plus Sentry) and answers the pick with `events: "unavailable"`. `/member` and `/member/onboarding` then show a notice with a reload link to `/member`, never an empty picker that reads as "no event is open".
- Nothing is remembered on this path.
