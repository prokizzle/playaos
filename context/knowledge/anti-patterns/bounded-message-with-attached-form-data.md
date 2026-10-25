# Anti-pattern: Bounded message with attached form data

## Problem

A warning deliberately includes only an application ID and bounded outcome
codes, but automatic error instrumentation attaches the HTTP request body.
The resulting event still contains personal answers and a retry key even though
unit spies show a safe `captureMessage` argument.

## Correction

Sanitize automatically attached request data at the final error and transaction
send hooks. Drop form bodies and cookies and remove credential-bearing headers;
disable default PII collection. Keep bounded operational context and stack traces
so diagnostics remain useful without the submitted payload.

Verify actual envelopes with a synthetic local transport. Check every relevant
event for distinctive personal-data markers, retry keys and credentials. A safe
helper invocation is not proof that the final SDK event is safe.

Removing `event.request` alone does not cover outbound HTTP instrumentation.
The SDK can copy URL queries into breadcrumb data, child-span attributes and
root trace attributes. Header/body copies such as `http.request.body.data`
and `http.request.header.*` can survive top-level request removal too. Strip
these known HTTP payload/header attributes, standalone query/fragment fields and credentials,
query and fragment portions of known HTTP URL fields at the same final hooks.
Preserve bounded application context rather than recursively editing arbitrary
business strings. Include raw query attributes in regression fixtures; a known
secret already filtered by the installed SDK does not prove the final boundary.

## Related
- [Receipt decision](../../decisions/059-public-application-receipts.md)
- [BRC public applications](../../../apps/brc-pickleball-club/context/intent/feature-public-applications.md)
- [Consumer isolation](../patterns/camp-consumer-isolation.md)

## Status
- **Created**: 2026-10-25
- **Status**: Active
