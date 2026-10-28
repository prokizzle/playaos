# Anti-pattern: Rewriting an API photo URL to the legacy storage origin

## Wrong shape
Pass a photo URL returned by the selected member API through the legacy database row mapper/storage-origin normalizer.

## Why it fails
A canonical photo can be redirected to the wrong storage project even though the API supplied its correct origin. A legacy path-normalization convention is not a universal API-response rule.

## Existing safer approach
Profile API reads preserve the returned photo URL. The legacy row mapper remains for legacy DB rows. Tests verify that canonical photo origins are retained and that failed preference reads do not fabricate consent.

## Evidence
- [Profile query](../../../hooks/use-profile.ts)
- [Profile query tests](../../../__tests__/hooks/use-profile.test.ts)
- [Legacy row mapper](../../../lib/row-mappers.ts)

## Related
- [Decision: Authentication/data boundary](../../decisions/002-auth-and-backend-boundaries.md)
- [Pattern: Row mapping](../patterns/row-mapping.md)

## Status
- **Created:** 2026-10-09 (Phase: Learn)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.
