# ADR-111: Database audit metadata without query payloads

Date: 2026-10-12
Status: Accepted

## Context

PLA-1145's live check found pgAudit installed but pgaudit.log=none. The original migration
caught database-level configuration failures and continued. Supabase supports role defaults;
SET ROLE does not load the target role's pgAudit defaults. The application uses postgres for
privileged server queries, rls_client for RLS transactions, and authenticator for PostgREST.

## Decision

Configure write, ddl and role audit classes on those three login roles, scoped to the current
database. Role-and-database defaults outrank generic role/database defaults; do not leave a
stronger conflicting statement or bind override in effect. Include relation
metadata; suppress audit statement text and keep bind values off. Disable duplicate core
log_statement output for the same roles. Preserve other role settings. If parameter logging
has an unsafe inherited override, correct it or fail; never swallow configuration failures.
Defaults take effect on new logins, not existing pool sessions. Verify persisted defaults,
fresh connection settings and actual emitted records separately.

The health SQL raises on missing roles, incorrect persisted/effective settings and unsafe
parameter inheritance. The runtime fixture uses fresh local connections for all three roles, performs successful
writes with both bind and literal canaries, and checks local Postgres logs for useful audit
metadata and absence of both canaries. This tests pgAudit payload suppression, not universal
log redaction: error statements, RAISE messages and other services have independent policies.
Never put real secrets in SQL literals, including DDL.

Log export is separate from audit generation. Supabase's managed drain costs $60/month plus
usage and requires management access. Existing SQL/log connector access does not provide CLI
or drain administration access. Paid export requires an explicit destination/cost decision;
absence of external delivery is not audit completion. Deployment/delivery evidence is tracked
on [PLA-1145](https://linear.app/feelingmindful/issue/PLA-1145).

## Alternatives

Database-level best-effort settings were silently inert. Logging all statement text or bind
values risks persisting credentials. Full system configuration requires management access and
has a broader role scope. No new background scheduler is needed: the runbook provides a
weekly and post-upgrade/restore check alongside the runtime fixture.

## Related

- [Feature: Reporting and audit](../../context/intent/feature-reporting-and-audit.md)
- [Decision index](../../context/decisions/049-pgaudit-metadata.md)
- [Runbook](../runbooks/pgaudit.md)
- [Supabase pgAudit](https://supabase.com/docs/guides/database/extensions/pgaudit)
- [pgAudit settings](https://github.com/pgaudit/pgaudit/blob/main/README.md)
