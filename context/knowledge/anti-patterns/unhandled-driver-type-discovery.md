# Anti-pattern: A caught database error still crashes the process

## What not to do

Assume every database-driver promise belongs to an application query, or disable
automatic type discovery to make an unhandled rejection disappear. Disabling it
can turn array values into strings and break downstream decoding.

## Observed mechanism

The portal incident PLAYA-OS-PORTAL-H reported a raw PostgreSQL `57014` error
through `auto.node.onunhandledrejection`, rather than a caught Drizzle error.
The corresponding server log recorded a `PARSE` timeout without query text.

In postgres.js 3.4.9, connection startup launches `fetchArrayTypes()` from
`ReadyForQuery` without observing its returned promise. If catalog discovery
fails, the application query rejects and can be caught, but the internal promise
also rejects unhandled. The failed connection can then return arrays as strings;
a waiting reservation can even resolve despite startup having failed.

A local PostgreSQL wire fixture reproduces the same error signature without a
real database. This establishes the driver defect and a mechanism consistent
with the production event; the production event itself contains no query text
proving which statement timed out.

## Fix

Backport [upstream PR 1265](https://github.com/porsager/postgres/pull/1265) through
the existing pnpm patch mechanism. Observe the internal rejection, reject any
waiting reservation, and mark the connection synchronously so it is closed
before the pool can reuse it. The next connection reloads its array parsers.
Application callers retain the original error. Remove the patch once an
upstream release includes the fix and the regression tests pass against it.

The patch covers the package's ESM, CommonJS and worker distributions. The
runtime regression tests exercise ESM and CommonJS: timeout propagation,
queued work, reservation failure, reconnect and array parsing, plus successful
startup. Six cases fail against the unpatched release; all eight pass patched.

## Related

- [Feature: Multi-tenancy](../../intent/feature-multi-tenancy.md)
- [Pattern: RLS dual client](../patterns/rls-dual-client.md)
- [Upstream incident and reproduction](https://github.com/porsager/postgres/issues/1205)
- `patches/postgres@3.4.9.patch`
- `packages/db/src/postgres-startup.test.ts`
- Beads: `playa-4bp9x`

## Status

- **Created**: 2026-10-27 (Phase: Learn)
- **Status**: Active
