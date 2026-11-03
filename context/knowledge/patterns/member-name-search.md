# Pattern: Member-name search

Use `memberNameSearch(column, search)` from `@playa-os/db/queries` for member
identity names. Trim the search and omit it when blank. The column is a Drizzle
SQL wrapper, including a profile alias in an application join.

The predicate combines database-normalized literal substring matching with
query-first `public.word_similarity` above 0.3. Both name and query use the same
immutable unaccent normalization. Bind values through Drizzle; never insert raw
query text. The literal name branch uses `strpos` after normalization, so dictionary
conversions cannot introduce LIKE wildcard syntax. Escape patterns only for the
separate unnormalized email/playa-name alternatives.

For existing administrator/contact email searches, combine the name predicate
with an escaped literal email predicate built with `ilike` and
`escapeLikePattern`. Email is not fuzzy
matched. Member-directory queries never include email. Keep other permitted
fields, filters, projections and authorization unchanged. List/count must reuse
the same complete WHERE expression.

Filter application names through the org-scoped profile join before fetching;
do not load an org’s complete list and reproduce matching in JavaScript.
Explicit similarity functions do not promise trigram-index scans. Do not change
session thresholds or add a migration solely to reuse this predicate.

## Related

- [Public API and embeds intent](../../intent/feature-public-api-and-embeds.md)

- [ADR-130](../../../docs/decisions/130-consistent-member-name-search.md)
- [Decision index](../../decisions/063-consistent-member-name-search.md)
- [Directory intent](../../intent/feature-marketplace-and-directory.md)
- [Membership intent](../../intent/feature-membership-lifecycle.md)
- [Org-scoped queries](org-scoped-query.md)
- [Anti-pattern: Full-name-first word similarity](../anti-patterns/full-name-first-word-similarity.md)

## Status

- **Created**: 2026-10-26 (Phase: Build)
- **Status**: Active
