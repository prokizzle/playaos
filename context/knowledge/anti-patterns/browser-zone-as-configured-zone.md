# Anti-pattern: Browser time labeled as another timezone

## Problem

`new Date(date + "T" + time)` interprets wall time in the browser's timezone.
Adding a different timezone name to the resulting ISO payload does not change
the instant. During clock changes, implicit conversion can also shift a
nonexistent time or silently select one of two occurrences.

## Use instead

Resolve the local date/time in the selected zone with strict overflow and
disambiguation handling before creating ISO instants. Require correction for
gaps and overlaps, and add elapsed duration after resolving the start. Test with
browser and selected zones deliberately different, including fractional-hour
zones and non-hour transitions. Keep calendar/provider callbacks synthetic.

## Related

- [ADR-124](../../../docs/decisions/124-manual-interview-time-resolution.md)
- [Membership lifecycle](../../intent/feature-membership-lifecycle.md)
- [Three-tier UI](../patterns/ui-kit-three-tier.md)

## Status

- **Created**: 2026-10-25 (Phase: Learn)
- **Status**: Active
