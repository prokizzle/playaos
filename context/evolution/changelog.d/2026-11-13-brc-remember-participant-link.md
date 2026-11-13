## 2026-11-13 — BRC remembers a linked event only for a participant

- The member bootstrap answers 200 for an event the member is not in, with `campYear` null. The BRC member home and camp preparation pages remembered any link whose reads succeeded, so a non-participant's link became their remembered event, and their bare visits then opened it too.
- Both pages now remember a link only when the bootstrap's `campYear` is set. A non-participant's link still shows that event for the visit; their bare visits stay on the default scope. This matches wafflecamp (#2509).
- Request-level tests (`apps/brc-pickleball-club/app/member/remember-participant.test.tsx`) run the real pages and `@playaos/api-client`, with only `fetch` stubbed. They cover the participant, non-participant and remembered-event cases on both pages.
