# ADR-130: Consistent member-name search

**Status**: Accepted
**Date**: 2026-10-26

## Context

Portal directory and administrator searches, shared profile queries and contact
queries disagree on accents, misspellings and substring behavior. Application
listing filters names and email only after fetching all candidate rows. Existing
API predicates put the full name first in `word_similarity`, rejecting useful
short queries against long names.

## Decision

Share a parameterized Drizzle predicate in the database query package. Use
`strpos(normalizedColumn, normalizedQuery) > 0` for normalized literal substrings
OR `public.word_similarity(normalizedQuery, normalizedColumn) > 0.3`. Both values
use `lower(public.immutable_unaccent(...))`.
PostgreSQL searches for an extent of its second argument, so the query goes first.
Trim input and omit blank filters. Retain literal substring matches for short
queries and punctuation; `%`, `_` and backslash are text, not query wildcards.
Use `strpos` rather than escaping a LIKE pattern before normalization: the
database dictionary can convert full-width symbols into ASCII wildcard syntax.

Keep email alternatives separate: case-insensitive literal substring only, on
administrator/contact surfaces that already search email. Member-directory
queries never search private email, and name-only directory surfaces stay
name-only. Existing role, test-account, attendance, projection, ordering and
pagination rules remain authoritative. List and count use the same predicate.
Apply application search in SQL against the org-scoped applicant profile join,
leaving the established result shape and other application filters intact.

Use the existing extensions and immutable normalization function; do not create
schema objects or change session similarity thresholds. Neither explicit substring
nor similarity functions promise trigram-index scans: no GIN acceleration is claimed. Existing tenant restrictions
remain in place. Validate behavior with actual PostgreSQL, including aliases,
short names, diacritics, typos, metacharacters and cross-org exclusion.

## Verification and operations

Use synthetic fixtures and read-only, aggregate-only comparisons for existing
camp data. Runtime RLS tests must run against a dedicated temporary Supabase
project and unused ports, never reset or write fixtures to an existing user
stack. The normal pre-push hook runs from an exact-commit validation checkout
whose uncommitted local config selects only that isolated stack.

## Related

- [Public API and embeds intent](../../context/intent/feature-public-api-and-embeds.md)

- [Member-name search pattern](../../context/knowledge/patterns/member-name-search.md)

- [PostgreSQL pg_trgm](https://www.postgresql.org/docs/18/pgtrgm.html)
- [Directory intent](../../context/intent/feature-marketplace-and-directory.md)
- [Membership intent](../../context/intent/feature-membership-lifecycle.md)
- [Multi-tenancy intent](../../context/intent/feature-multi-tenancy.md)
- [Org-scoped query pattern](../../context/knowledge/patterns/org-scoped-query.md)
- [Decision index](../../context/decisions/063-consistent-member-name-search.md)
- Beads: `playa-lin-pla-1137`
