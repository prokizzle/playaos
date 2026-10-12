# Anti-pattern: Treating extension presence as audit coverage

## Problem

An installed extension and a successful migration can coexist with disabled auditing when
configuration failures were swallowed. Stored defaults do not prove an existing pooled session
adopted them, and emitted events do not prove an external destination received them.

## Correction

Verify persisted defaults, effective settings on fresh login connections, actual safe event
payloads and destination receipt independently. pgAudit defaults belong to login roles;
SET ROLE does not load another role's settings. Configuration failures must remain failures.
Run the weekly/post-upgrade check in the audit runbook and the runtime payload fixture.

## Related

- [Decision: Database audit metadata](../../decisions/049-pgaudit-metadata.md)
- [Feature: Reporting and audit](../../intent/feature-reporting-and-audit.md)
- [Runbook](../../../docs/runbooks/pgaudit.md)

## Status

- **Created**: 2026-10-12
- **Status**: Active
