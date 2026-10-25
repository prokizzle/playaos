# ADR-123: Honest public application receipts and BRC reconciliation

## Status
- **Created**: 2026-10-25
- **Status**: Accepted — source implementation; production reconciliation and release remain gated.

## Context

The public application schema already accepts custom answers and omitted birthday
and acknowledgements. BRC manufactured these values, flattened its answers into
prose, and reported success after concurrent API, spreadsheet and mail failures.
The API also converted omitted principles consent to true. An email duplicate
conflict is not a receipt proving ownership of the submitted answers.

## Decision

Keep the existing public create surface and strict wizard step schemas. Add an
optional UUID `submission_id` for external callers. The API stores an org-scoped
unique submission key and server-computed canonical payload hash in a server-only
receipt table in the same transaction as profile/application writes. The table
retains the accepted application ID and original year, enables RLS with no browser
policies, and explicitly revokes browser-role access. Existing application-table
grants remain unchanged. The hash
excludes the key and includes validated answer presence and values.

An exact matching retry returns the original accepted application ID and year,
with `replayed: true`, without mutating profiles, annual state or delivery. A key
reused for different answers conflicts. Receipt lookup precedes current profile
eligibility and active-year reads so an already accepted immutable receipt remains
recoverable after year or membership changes. All fresh submissions retain camp
binding, prospective-profile and conditional draft guards and use the configured
active camp year. Missing configuration fails closed. Concurrent unique losers
roll back before attempting receipt recovery.

Do not expose receipt keys/hashes through general member/application projections.
They are server persistence records, not profile identity or consent evidence.
Existing clients without a key retain conflict semantics. Allow an empty public
last name for a mononym; the wizard's collected-name requirements remain strict.
Persist omitted principles and expectations acknowledgements as null, not true
or an invented negative. Preserve explicit acknowledgements unchanged.

BRC stores every collected answer, including the original name, in a typed
versioned `custom_fields.brc` object, alongside truthful native projections.
The existing approval contract genuinely requires principles agreement, so new
BRC submissions collect an explicit unchecked acknowledgement and reject a
missing or declined answer before persistence. Only that collected true value
populates native principles consent. Its optional structured-answer field keeps
older version-one records readable without inventing historical consent.
Uncollected birthday, expectations acknowledgement, ticket, build/strike and
referral-source values remain omitted/unknown. The legacy spreadsheet has no
principles-consent column; reconciliation cannot reconstruct that evidence.
The browser retains one opaque receipt key across retries; changed accepted
answers never overwrite the receipt.
Show the receipt's returned original year in its confirmation. A replay must not
be relabeled with the currently configured season; an older response without a
year cannot justify inventing one.

Canonical acceptance happens before optional organizer/applicant Resend delivery
and SheetDB mirroring. Only a fresh acknowledged create starts those side effects.
Matching receipt replays do not repeat them. A failed or ambiguous create cannot
claim acceptance; a canonical receipt can confirm saved answers even when optional
delivery fails. Delivery outcomes and recovery-needed states are reported using
application IDs, destination names and bounded outcome codes, without applicant
content, addresses or arbitrary upstream response bodies in logs.
Transport exceptions, provider errors and missing provider receipts remain
unknown in destination telemetry. Missing configuration can establish that no
attempt occurred; a resolved `ok: false` alone cannot prove non-acceptance.
Bounded message context alone is insufficient: automatic request instrumentation
can attach the entire multipart form. Final error/transaction send hooks remove
request payloads, cookies and credential headers, with default PII collection
disabled. Validation inspects actual locally captured envelopes, not only calls
to the logging helper.

The final boundary also sanitizes the SDK's known outbound HTTP metadata:
breadcrumb data, child-span data and root trace data. Remove standalone query
and fragment attributes and strip URL credentials, queries and fragments from
HTTP URL fields and HTTP operation labels. Remove copied HTTP request/response
body and header attributes from these same transport locations as well. This is
a transport-field policy,
not recursive rewriting of arbitrary business context. Keep bounded methods,
status codes, route paths, trace IDs, operational context and error stacks.

The earlier local fixture used the real application SDK and captured 26 embed
fetch spans. Installed Sentry 10.76.2 had already replaced the camp-key value
with `[Filtered]`; request removal alone was not responsible for that result.
Do not rely on SDK versions or default sensitive-key lists. Verify raw injected
HTTP query metadata independently, plus actual SDK requests and envelopes.

This preserves best-effort delivery, not an automatic delivery outbox. A crash or
lost create response can leave delivery unknown; receipt recovery must not claim
mail was sent or blindly replay the whole fanout. Organizers reconcile the saved
record and provider evidence before any deliberate resend. Provider idempotency
keys reduce accidental duplicate sends within the provider's supported window;
SheetDB has no assumed exactly-once append guarantee.

Historical reconciliation is read-only and dry-run-first. Preserve all validated
source rows, including duplicates. Historical spreadsheet rows may omit cells or
contain scalar boolean/number values. Record absent/null cells as unknown source
fields; do not compare normalized empty displays as collected answers. Reject
malformed envelopes, nested cell values and rows with no recognized columns
rather than presenting an unavailable source as empty. Exact normalized email is only a candidate
match, never authority to merge people or overwrite current data. Report source
and target ambiguity, unmatched rows, unknown historical year, provenance and
field discrepancies with stable fingerprints. Repeated plans over unchanged
snapshots are stable and make no writes or notifications. The existing profile
import and anonymous create flow are not historical application migration tools.
Keep SheetDB reads and mirroring until reviewed field-fidelity evidence and a
supported provenance-aware historical import contract justify retirement.
Historical birthdays or acknowledgements may have been collected elsewhere after
the old adapter ran. SheetDB cannot establish their provenance, so this report
does not label every existing value fabricated or automatically clear it.

## Alternatives

- Receipt columns on the existing application table would inherit browser table
  grants. Revoking those grants risks breaking existing row readers; a dedicated
  server-only table preserves the established application contract.

- Sending all persistence and delivery requests concurrently cannot establish
  acceptance and makes retries duplicate side effects.
- Treating every email conflict as success can falsely acknowledge different
  answers or another person's existing application.
- A new delivery service/outbox is unnecessary for the existing best-effort BRC
  notification contract; this change makes its uncertainty explicit instead.
- Automatically importing or last-row-wins matching would hide historical
  ambiguity and can modify established camp profiles.

New-lead browser conversions require an explicitly fresh receipt (`replayed: false`).
Recovered receipts and legacy responses without a freshness flag may emit receipt
analytics but must not count as another application conversion after remounting.

## Rollout and rollback

Apply the additive private receipt-table migration before deploying the API and
BRC receipt consumer. It creates no applications, modifies no historical answers
and grants no browser access. Do not run historical import or delivery as a schema
migration side effect. Retain the table and accepted receipts if rolling app code
back; dropping it would discard retry evidence. Credential/provider configuration
and authenticated staged acceptance remain the separate release gate.

## Related
- [BRC public applications](../../apps/brc-pickleball-club/context/intent/feature-public-applications.md)
- [Fabricated answers](../../context/knowledge/anti-patterns/fabricated-application-answers.md)
- [Membership lifecycle](../../context/intent/feature-membership-lifecycle.md)
- [Public API](../../context/intent/feature-public-api-and-embeds.md)
- [Camp websites](../../context/intent/feature-camp-websites.md)
- [Communications](../../context/intent/feature-communications.md)
- [Decision index](../../context/decisions/059-public-application-receipts.md)
- [BRC identity](121-brc-current-oauth-and-member-identity.md)
- [Consumer isolation](../../context/knowledge/patterns/camp-consumer-isolation.md)
