# Anti-pattern: Collapsing a restored enum in normalize helpers

## What not to do

Keep a deploy-window `normalizeStatus` (or similar) that maps a status value you just
re-legalized back to something else — e.g. restoring `camp_has` in the DB CHECK while
still doing `if (status === "camp_has") return "have"` on read.

The write path accepts the new value; the UI/API silently erases it. Tests that only
assert writes pass. Users and agents see the old behaviour forever.

## How it showed up here

ADR-073 restored `camp_has` on `packing_item_status` and member packing tables. Portal
`normalizeStatus` still collapsed `camp_has → have` from the ADR-036 migration window.
MCP and DB were correct; the member packing page would never show “Camp has.”

## Fix

When expanding an enum:

1. Update CHECKs / Zod / shared constants together.
2. Grep for `normalize`, `legacy`, and the old mapping comments in the same domain.
3. Keep only mappings for values that remain **retired** (e.g. `review → need`).
4. Add a read-path test that returns the restored value unchanged.

## Related

- [Decision: Packing status includes camp_has](../../decisions/016-packing-status-camp-has.md)
- [ADR-073](../../../docs/decisions/073-packing-status-camp-has.md)
