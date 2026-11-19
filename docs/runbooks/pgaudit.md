# Runbook — database audit metadata (PLA-1145)

## Verified baseline and intended configuration

On 2026-10-12, production had pgAudit installed but pgaudit.log=none, parameter logging off
and relation logging off. The earlier database-level migration swallowed configuration
failures; extension presence was not proof of audit coverage.

The role-scoped fix is described in [ADR-111](../decisions/111-pgaudit-metadata-without-query-payloads.md).
Production rollout and external-delivery evidence are recorded on
[PLA-1145](https://linear.app/feelingmindful/issue/PLA-1145).

### Production verification — 2026-11-18

The role-scoped settings were still in force after the 2026-11-07 database restart and the
2026-11-15 repository transfer:

- `scripts/audit/pgaudit-health.sql` passed with no drift for `authenticator`, `postgres` and
  `rls_client`. No open connection (backend session in `pg_stat_activity`) for those roles started before the
  2026-10-12 21:55Z rollout, so every live session had loaded the settings.
- `postgres_logs` held 13,807 `AUDIT: SESSION ... WRITE` rows in 24 hours. All 13,812 AUDIT rows
  in the window ended with `<not logged>,<not logged>`: no statement text and no bind values.
- Much of the volume is pg_net deleting rows in `net.http_request_queue` and `net._http_response`.
  Weigh this before paying per event for a drain.

Retention beyond Supabase's built-in log window still needs a Log Drain. That is a paid decision
for the owner, tracked in bead `playa-2c6pt`.

| Setting | Intended value |
|---------|----------------|
| Login roles | postgres, rls_client, authenticator, scoped to the current database |
| pgaudit.log | write, ddl, role |
| pgaudit.log_relation | on |
| pgaudit.log_statement | off |
| pgaudit.log_parameter | off (hosted default; restricted by Supabase) |
| log_statement | none for those roles, avoiding duplicate unredacted core DDL output |

Role defaults apply on fresh login sessions. SET ROLE does not load another role's pgAudit
configuration. Existing pool sessions may retain earlier settings: verify effective settings
on a fresh direct connection and wait for/review pool recycling before claiming full rollout.
Do not terminate shared sessions or restart the database solely to obtain a green check.

## Verify configuration and event generation

Run `scripts/audit/pgaudit-health.sql` weekly and after upgrades, restores, or connection-profile
changes using the existing database connection environment, for example:

```sh
psql --set ON_ERROR_STOP=1 --file scripts/audit/pgaudit-health.sql
```

The SQL raises on drift; ON_ERROR_STOP makes the command fail rather than merely print bad values.
Require all three login profiles to exist and match the intended classes, statement suppression,
relation metadata and core logging policy. An absent parameter override is valid only if the
inherited value is off. Validate the effective-settings query from fresh relevant logins;
metadata for stored role defaults alone is not proof that an existing session adopted them.

Run `pnpm test:rls` before pushing changes. Its pgAudit fixture uses local-only fresh logins for
all three roles and successful writes with non-secret bind/literal canaries. It requires emitted
write metadata and absence of both values in local Postgres logs.

After deployment, use a fresh application login to create a uniquely named temporary table,
insert non-secret bind/literal canaries, and drop the table (or use ON COMMIT DROP). Query
Supabase Postgres logs in the exact probe window for AUDIT events.
Confirm operation/relation metadata, actor scope and payload suppression. Never use real
credentials as a canary. Do not persist probe rows in a camp.

## Query logs and establish delivery

Supabase Logs / Explorer can filter `source = 'postgres_logs'` and audit messages. Select a
specific time window and record event counts without copying unrelated user log records:

```sql
SELECT timestamp, event_message
FROM logs
WHERE source = 'postgres_logs' AND event_message LIKE '%AUDIT:%'
ORDER BY timestamp DESC LIMIT 20;
```

For external delivery, first inspect existing drains and reuse an approved destination where
possible. Native drains cost $60/month plus events and egress, outside the spend cap. Creation
requires management access (`supabase login` / scoped management token), not a project service
key. Configure the approved Axiom dataset/ingest token or other existing destination, verify
arrival of the probe event, record destination/access/retention, and remove temporary credential
files. Do not mark delivery complete from a configured drain without receipt evidence.

## Scope and limits

This stream records database operation/relation/login-role metadata. It does not identify the
human represented by an RLS JWT and does not populate application_audit_logs/profile_edit_logs.
Use those product audit tables for member-level history; correlate operational events by time
and table. With payload suppression, do not promise searches by member UUID in SQL parameters.

pgAudit payload suppression is not a universal redaction policy. Core error statements,
function RAISE output, other database login roles and other services have independent settings.
Do not embed secrets in SQL literals or DDL. Do not enable bind logging or statement text as a
routine troubleshooting shortcut.

## Member investigation for the last 30 days

Use product audit tables for member-level history. Supply the verified camp and profile UUIDs
as psql variables (`org_id` and `profile_id`); keep both sides of tenant joins scoped:

```sql
SELECT created_at, editor_user_id, changes
FROM public.profile_edit_logs
WHERE org_id = :'org_id'::uuid AND profile_id = :'profile_id'::uuid
  AND created_at > now() - interval '30 days'
ORDER BY created_at DESC;

SELECT l.created_at, l.actor_user_id, l.action, l.details
FROM public.application_audit_logs l
JOIN public.applications a ON a.id = l.application_id AND a.org_id = l.org_id
WHERE l.org_id = :'org_id'::uuid AND a.user_id = :'profile_id'::uuid
  AND l.created_at > now() - interval '30 days'
ORDER BY l.created_at DESC;
```

Correlate retained pgAudit events by time, relation and login role. Do not search suppressed
query parameters for member UUIDs or assume the database log destination retains 30 days;
verify its retention independently.

## Rollback

Capture relevant role settings before changes. Restore only the changed role-and-database keys to their previous
values; do not RESET ALL or overwrite unrelated search_path/timeout defaults. Review core logging
and payload suppression before reverting. Fresh sessions are required for rollback defaults too.

## Sources

- [Supabase pgAudit](https://supabase.com/docs/guides/database/extensions/pgaudit)
- [pgAudit settings](https://github.com/pgaudit/pgaudit/blob/main/README.md)
- [Log drain pricing](https://supabase.com/docs/guides/platform/manage-your-usage/log-drains)
