# Feature: Member onboarding

## What
Members see the next outstanding preparation step and how many steps remain. Completed agreements and saved information are recognized automatically across camp interfaces. Camps can customize the appearance while offering the same preparation experience.

## Why
Members should not repeat completed work or get stuck after signing. Camp teams should preserve their character without maintaining their own preparation rules and forms.

## Acceptance Criteria
- Closing a successful agreement dialog returns keyboard focus to that agreement,
  including when the signing control was replaced or a status reload failed.
- Existing signatures and saved details count toward completion without being submitted again.
- The final successful signature advances to the next outstanding step.
- Failed saves or unavailable status remain visible and do not grant access incorrectly.
- Members see preparation progress for the selected event; attendance, event requirements, documents, camp logistics and shelters never fall back to the calendar year.
- Shared identity and profile details remain organization-level, while festival transport and shelter readiness live on that event's participation.
- Festival-specific transport and shelter gates appear only when the selected event enables camp logistics; general nonprofits do not receive playa-specific questions.
- First-timer requirements apply only when the member has no prior attended event in the organization.
- Members can switch between published events where they participate; event selection does not change org-level identity or authorize event access.
- A later document problem does not prevent earlier attendance or account steps.
- Members can review externally hosted agreements and retrieve signed copies after advancing.
- Members see the same camp and year terms in their preview and signed copy.
- A waiver counts toward an event's readiness only when it belongs to that event; a same-year waiver of another event does not. Waiver placeholders show the document's own event or year, never the active camp year (playa-0i3qp.11.4.8).
- On an event, the documents list and dashboard agree with readiness: a waiver signed before the event existed (legacy) or for another event shows as needing a re-sign for this event. Re-signing records a signature for the event through the member's application. A member with no application to the event sees "Your camp needs to publish a waiver for this event" with no sign action (playa-0i3qp.11.49). The v1 and mobile sign routes and the mobile documents list follow the same rules for the request's event (playa-0i3qp.11.55).
- Past Years lists earlier annual resources and the resources of each published or archived event the member took part in, under that event's year (its legacy camp year, else its start date's year). The current event and a same-year sibling are never past. A draft event, a declined or cancelled participation, and a non-participant add nothing. When a year holds more than one source, each gets a sub-heading: the event's name, or "General" for annual resources. The download check uses the same rule, so a listed resource always downloads. An archived event's documents stay unsignable. The portal page and `GET /api/v1/members/documents/page` (`pastYearGroups[].documents[].eventName`) share one rule (playa-0i3qp.11.2.68).
- The member API's bootstrap, gates, dashboard and mobile dashboard (`/api/v1/members/me/*`) read one event scope: `eventId`, an unambiguous `year`, or the configured camp year when neither is given. They never use the server clock. An ambiguous year answers 409 `EVENT_REQUIRED`; another camp's event is 404; an org with no configured camp year is 400. On an event, attendance, shelter, shifts, documents, signatures, meetings and dates are that event's (playa-0i3qp.11.3.6).
- `GET`/`PATCH /api/v1/members/me/profile` also take `scope=profile`: the member's own profile with no camp scope, so it reads and saves in a year with several events. The read returns `campYear: null`; the write takes profile fields and `yearsAttended` only. With no `year` and no `eventId`, a `PATCH` carrying camp-year fields in a year with several events is 409 `EVENT_REQUIRED`, never an annual write (playa-0i3qp.11.4.19).
- Saved shelters and sharing information survive progress retries without duplicate creation.
- Camp branding can change without changing which steps are required.
- Embedded preparation keeps one main-content landmark in the host page.
- RV lengths are validated against the API-supported 10–50 foot range before submission.
- The member API's profile, directory options, onboarding progress and custom checklist writes, and `GET /api/v1/members` take the same event scope: `eventId`, or a `year` with one event. The profile is the exception: only an explicit `eventId` reads or writes its event participation, and a `year` alone reads and writes the annual row. On an event, the profile's travel state, the directory's shelters and shift types, and attendance are that event's. A profile edit on an event refuses, with 400, what the event cannot hold: attendance history, which is annual, and camp details when the event does not collect them. A write to an archived event answers 403 `EVENT_READ_ONLY` (playa-0i3qp.11.3.6).

## Related
- [Project Intent](project-intent.md)
- [Event operations](feature-event-operations.md) — member event context and event-specific readiness
- [Decision: API-owned onboarding](../decisions/056-api-owned-member-onboarding.md)
- [Pattern: Three-tier UI kit](../knowledge/patterns/ui-kit-three-tier.md)

- [Pattern: API-owned onboarding](../knowledge/patterns/api-owned-onboarding.md)

- [Pattern: Debounced search](../knowledge/patterns/debounced-async-search.md)

## Status
- **Created**: 2026-10-18 (Phase: Intent)
- **Updated**: 2026-11-09 (playa-0i3qp.11.3.6 member bootstrap, gates and dashboards read the request's event scope)
- **Updated**: 2026-11-09 (playa-0i3qp.11.3.6 member profile, onboarding, directory and member list read the request's event scope)
- **Status**: Active
