# Anti-pattern: Designing browser filters from mapped stacks

## Wrong

Build a browser `beforeSend` filter from Sentry's displayed, source-mapped frames and assume the browser receives the same filenames.

## Why it breaks

A mapped SDK fetch wrapper can appear as an ordinary hashed `/_next/` app frame in `rawStacktrace`. Ignoring that app frame to suppress vendor noise also risks hiding real application fetch failures. A synthetic fixture containing only the external widget bundle misses the ambiguity.

## Fix

Inspect both raw and mapped stacks before changing browser filters. Preserve ambiguous app frames and test mixed first-party/vendor stacks. For confirmed vendor-only historical groups, inspect all events and use issue-specific archiving with automatic escalation detection rather than weakening the first-party guard. Genuine auth, webhook and database faults remain reportable.

## Related

- [Authentication intent](../../intent/feature-authentication.md)
- [Payments intent](../../intent/feature-dues-and-payments.md)
- [Auth instrumentation](../../../docs/decisions/034-auth-app-sentry-instrumentation.md)
- [Wafflecamp payments decision](../../../apps/wafflecamp/context/decisions/004-dues-payments.md)

## Status

- **Created:** 2026-10-28
- **Status:** Active — verified while investigating PLA-1069.
