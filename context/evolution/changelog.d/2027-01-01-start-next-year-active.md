## 2027-01-01 — Starting the next camp year makes it active (ADR-132)

- Closing a year and starting the next one now makes the next year active in the same transaction. It used to stay in planning, and the finance pages need an active year.
- The REST bookkeeping operation follows: `close` then `rollover` ends with the next year active, with no client change. `rollover` into a next year already in planning makes it active instead of answering 409. A client that hides its start button once the next year exists never sends that, so a camp that is already stuck recovers through "Make active" in the portal or the new `activate` action.
- New REST action `activate`, and an optional `startNext` on `close` that does both steps at once. Results add `activationBlocker` and `next`. `@playaos/api-client` 1.1.0 has the types.
- A next year stays in planning when another year is active, a later year is already finalized, its import is not verified, or its event is archived or unresolved. The close still counts, and the result says why.
- An explicit activation now works for a year whose event is archived. It used to be refused, and because archiving is permanent the year could never leave planning.
- Portal: Bookkeeping, year setup and Camp Years offer "Make {year} active" on a planning year. Camp Years no longer offers "Finalize" there, which the service always refused. Missing fee tiers are a reminder on Bookkeeping, not a block. Bookkeeping asks for confirmation, sends the admin to Camp Years when several years are in planning, and links there when every year is finalized.
- The close and begin dialogs say what is copied: vendors, inventory and important dates. They used to claim fee tiers, pricing windows and discount codes.
- "Begin" on Camp Years now needs the finance role, because activating a year can publish its event. Admins without it no longer see the year actions.
- The platform import console tells the operator to finalize a blocking year in Camp Years, because closing it in Bookkeeping starts the next year.
- Unchanged: a year's event is published only when it already has dates and a timezone, and an org has at most one active year. No migration.
