# Decision: Database audit metadata without query payloads

## Decision

Configure explicit database-specific application login-role defaults, emit write/schema/privilege metadata,
and suppress query and parameter values. Validate persisted settings, fresh sessions and
actual logs independently. External export remains a separately verified delivery gate.

## Rationale and Alternatives

See [ADR-111](../../docs/decisions/111-pgaudit-metadata-without-query-payloads.md).

## Outcomes

Production previously had the extension installed with auditing disabled. Live deployment and
external-delivery evidence are tracked on [PLA-1145](https://linear.app/feelingmindful/issue/PLA-1145).

## Related

- [Anti-pattern: Extension presence is not coverage](../knowledge/anti-patterns/installed-extension-is-not-audit-coverage.md)

- [Feature: Reporting and audit](../intent/feature-reporting-and-audit.md)
- [Runbook](../../docs/runbooks/pgaudit.md)

## Status

- **Created**: 2026-10-12 (Phase: Build)
- **Status**: Accepted
