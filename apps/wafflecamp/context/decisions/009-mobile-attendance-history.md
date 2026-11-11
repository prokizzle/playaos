# Mobile personal attendance history

## Decision

The member profile PATCH accepts optional `yearsAttended`. Under PlayaOS the adapter forwards this field with the authenticated actor to the canonical self-profile transaction. SDK 0.56 forwards input JSON unchanged; a local additive type bridge is retained until the next published SDK includes the field.

The retained legacy mobile host marks deselected past/present rows `not_attending` and upserts selected years as attending; it never deletes annual travel/ticket records or touches future rows. Explicit annual attendance fields take precedence over the history selection on both backends. Resubmitting an unchanged legacy null/undecided history selection preserves its response; explicit annual attendance still takes precedence. Legacy REST writes remain non-atomic. Legacy profile reads preserve old null/undecided history entries but exclude explicit non-attendance; canonical reads require confirmed attendance. History failures are reported instead of fabricating an empty selection.

Deploy the canonical API contract before enabling new mobile saves. Installed app authentication, offline year/account reconciliation and production backend activation remain separate gates.

Profile GET additionally exposes `profileYear` and `profileBackend`. Canonical reads resolve the organization active year once and pin the profile read to it, including when no annual row exists. Legacy reads keep their calendar-year default for installed-client compatibility. Optional PATCH `year` pins annual writes on both backends; omitted years retain prior behavior. Mobile must capture this metadata before migrating replay rather than infer it from the device clock.

In a year with several events there is no annual attendance answer (playa-0i3qp.11.4.19). Under PlayaOS, when the annual profile read answers 409 `EVENT_REQUIRED`, GET reads the profile alone (`scope=profile`). It returns `profileYear: null`, `profileScope: "profile"` and the events to choose from as `profileEventCandidates`, with no annual fields. A PATCH with no `year`, no `eventId` and no camp-year field is sent as `scope=profile`: it saves the profile fields and `yearsAttended` only, with no camp-year object. A no-year PATCH with camp-year fields is still sent unscoped, so PlayaOS answers 409 `EVENT_REQUIRED` with its candidates in a year with several events, and the host passes that through. The profile-only save is used in every org, because the host cannot tell at save time how many events the year has. PlayaOS stores the same result as the old unscoped save of such a body. Single-event and annual years return the same responses as before, and GET has no `profileScope` field.

New clients may also send `expectedProfileId` and `expectedBackend`. PATCH checks them against the authenticated profile and resolved members backend before any write, rejecting mismatches with 409. Omission retains installed-client compatibility. This protects account/backend transitions after client preflight.

## Related

- [Auth and access](../intent/feature-auth-access.md)
- [Project intent](../intent/project-intent.md)
- [Member API contract](../../docs/api/README.md)

## Status

- **Created:** 2026-10-09
- **Status:** Accepted
