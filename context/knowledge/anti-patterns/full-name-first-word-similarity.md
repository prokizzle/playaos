# Anti-pattern: Full-name-first word similarity

`word_similarity(name, query)` compares the complete name with an extent of the
short query. A prefix such as “Alex” can fail for a long name even though the
person is an obvious match. It also makes different directory surfaces disagree.

Put the query first and the name second; normalize both in the database. Retain
normalized literal substring matches so short queries and punctuation still
work. Use a literal substring primitive for normalized names and bind parameters. Validate the actual
PostgreSQL behavior rather than implementing a mock trigram algorithm in tests.

## Escaping before normalization

Escaping ASCII `%`, `_` and backslash before calling unaccent is insufficient:
the database dictionary converts full-width `％`, `＿` and `＼` into ASCII symbols
after the escaping step. Use `strpos` on normalized values for literal substring
matching. Keep escaped LIKE only on fields that are not normalized afterward.
Verify those dictionary conversions in PostgreSQL regression fixtures.

## Related

- [Member-name search pattern](../patterns/member-name-search.md)
- [ADR-130](../../../docs/decisions/130-consistent-member-name-search.md)
- [Directory intent](../../intent/feature-marketplace-and-directory.md)

## Status

- **Created**: 2026-10-26 (Phase: Learn)
- **Status**: Active
