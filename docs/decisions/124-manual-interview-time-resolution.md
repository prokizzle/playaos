# ADR-124: Resolve manual interview times in their selected timezone

**Status**: Accepted — correction of the existing scheduler contract.
**Date**: 2026-10-25
**Context**: The shared scheduler parsed wall time in the browser's zone while reporting a different configured zone. Native date parsing also silently resolves clock-change gaps and overlaps. Rejected callbacks and unsubscribed pending state left submission feedback unreliable.

## Decision

Interpret the entered date and time in `defaultTimezone`, or the browser zone when
that prop is absent. Use the explicitly imported `@js-temporal/polyfill` in the
published headless UI package, without modifying global objects. Resolve with
`overflow: "reject"` and `disambiguation: "reject"`; nonexistent or repeated local
times require correction before invoking the host callback. Duration remains
elapsed minutes on the resolved instant. Preserve ISO start/end values and the
existing timezone field in the public callback contract.

Show which timezone applies without resolving browser-only state during server
rendering. Failed results and rejected callbacks retain the entered values and
show visible feedback. Subscribe to pending state through the form package's
existing `useStore` export, compatible with the declared `>=1.0.0` peer range.
Read current submission state synchronously at the DOM submit boundary to prevent
duplicate submissions. The portal host also shares its loading state with the
scheduler and sibling actions; cancellation does not cancel an accepted write.

## Rationale and alternatives

- Browser-local `Date` parsing cannot interpret a separately configured zone.
- Existing `date-fns-tz` conversion silently normalizes gaps and chooses one
  overlap occurrence. Round-trip formatting alone does not detect ambiguity.
- Native Temporal is not available in every supported runtime. The polyfill adds
  a runtime dependency, but avoids maintaining an offset-search algorithm and
  its assumptions about historical and non-hour clock changes.
- The newer form `useSelector` export would require increasing the public peer
  minimum. The supported older subscription keeps compatibility and a small diff.

See the [Temporal resolution rules](https://tc39.es/proposal-temporal/docs/zoneddatetime.html)
and [polyfill](https://github.com/js-temporal/temporal-polyfill).

## Scope and verification

Cover browser/configured-zone differences, fractional-hour zones, one-hour and
half-hour gaps/overlaps, elapsed duration across transitions, invalid settings,
rejected callbacks, same-tick duplicate submits, disabled controls and retry.
Use synthetic callbacks and local browser fixtures only. API authorization,
booking capacity, calendar side effects and the separate BRC rollout access gate
remain unchanged.

## Related

- [Membership lifecycle](../../context/intent/feature-membership-lifecycle.md)
- [Decision index](../../context/decisions/060-manual-interview-time-resolution.md)
- [Three-tier UI pattern](../../context/knowledge/patterns/ui-kit-three-tier.md)
- [Browser-zone parsing mistake](../../context/knowledge/anti-patterns/browser-zone-as-configured-zone.md)
- [Shared component contract](122-shared-camp-portal-components.md)
- Beads: `playa-chhay`
