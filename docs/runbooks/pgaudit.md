# Runbook — pgaudit compliance logging (PLA-344)

## What is enabled

| Setting | Value | Meaning |
|---------|-------|---------|
| Extension | `pgaudit` | In `shared_preload_libraries` on Supabase |
| `pgaudit.log` | `write, ddl, role` | All DML + schema + grants |
| `pgaudit.log_parameter` | `on` | Bind params in the log line |
| `pgaudit.log_relation` | `on` | Table names for multi-relation statements |

Migration `20260810070000_pla344_pgaudit.sql` creates the extension and
**best-effort** sets database GUCs. On hosted Supabase the migrator role often
cannot `ALTER DATABASE … SET pgaudit.*` — apply the same settings via:

1. Dashboard → Database → **Custom Postgres Config** (if available), or
2. Supabase support ticket: set `pgaudit.log = 'write, ddl, role'`,
   `pgaudit.log_parameter = on`, `pgaudit.log_relation = on` for the project.

Locally, `supabase_admin` can apply them; the migration logs a NOTICE when it
cannot.

Logs are **Postgres server logs**, not a SQL table. On Supabase Pro, stream them
with **Log Drains** (Dashboard → Project Settings → Log Drains) to Datadog /
Logflare / etc.

## Log line shape

```
AUDIT: SESSION,1,1,WRITE,INSERT,TABLE,public.profiles,...
```

Typical fields:

| Field | Source |
|-------|--------|
| Timestamp | Postgres log timestamp |
| User | DB role (`postgres`, `authenticated`, `service_role`, …) |
| Operation | INSERT / UPDATE / DELETE / CREATE … |
| Table | `public.<table>` when `log_relation=on` |
| Parameters | Present when `log_parameter=on` |

**JWT `org_id`:** pgaudit records the *database* role, not the Supabase JWT claim.
Tenant identity for browser sessions is enforced by RLS (`current_org_id()`). For
forensics that need org + member, join app-level audit tables (`application_audit_logs`,
`profile_edit_logs`) with the time window from the pgaudit line.

## Selective SELECT audit on `profiles`

Global SELECT logging is too noisy. For a time-boxed investigation:

```sql
-- Superuser / dashboard SQL only — reverts after session ends.
SET pgaudit.log = 'read, write';
SET pgaudit.log_relation = on;
-- … run the investigation queries …
RESET pgaudit.log;
```

Or grant a dedicated role with:

```sql
ALTER ROLE rls_client SET pgaudit.log = 'read, write';
```

## Query: "all data access for member X in the last 30 days"

1. **App audit tables** (preferred for member-scoped product events):

```sql
-- Profile field edits
SELECT created_at, actor_user_id, field_name, old_value, new_value
FROM public.profile_edit_logs
WHERE profile_id = $member_id
  AND created_at > now() - interval '30 days'
ORDER BY created_at DESC;

-- Application workflow events
SELECT created_at, actor_user_id, action, metadata
FROM public.application_audit_logs
WHERE application_id IN (
  SELECT id FROM public.applications WHERE user_id = $member_id
)
AND created_at > now() - interval '30 days'
ORDER BY created_at DESC;
```

2. **pgaudit / Log Drain** — filter last 30 days for:

- `WRITE` statements whose SQL or parameters contain the member UUID
- Tables: `profiles`, `shift_signups`, `dues_payments`, `document_signatures`, …

Example Logflare / Datadog query (pseudo):

```
service:postgres AUDIT WRITE (profiles OR shift_signups) $member_uuid
@timestamp:[now-30d TO now]
```

## Verify locally

```sql
SHOW pgaudit.log;          -- expect write, ddl, role
SELECT * FROM pg_extension WHERE extname = 'pgaudit';
```

Insert a row and confirm an `AUDIT: SESSION,…WRITE…` line appears in
`supabase_db` logs (`docker logs supabase_db_playa-os 2>&1 | grep AUDIT`).
