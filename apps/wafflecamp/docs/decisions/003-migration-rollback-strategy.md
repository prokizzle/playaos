# ADR-003: Migration Rollback Strategy

**Status**: Accepted
**Date**: 2026-02-08
**Context**: 128 sequential migrations with no documented rollback strategy. Destructive migrations (DROP COLUMN, DROP TABLE) are irreversible once applied to production.

## Decision

### Supabase does not support native rollback

Unlike Rails or Django, Supabase CLI has no `migrate down` command. Migrations are forward-only:
- **Local**: `supabase db reset` replays all migrations from scratch
- **Production**: `supabase db push` applies pending migrations; there is no undo

### Rollback strategy: write a new forward migration

To "rollback" a migration in production, write a new migration that reverses the changes:

```sql
-- 00130_rollback_00129_bad_change.sql
-- Reverses: 00129_add_broken_column.sql

ALTER TABLE profiles DROP COLUMN IF EXISTS broken_column;
```

### Destructive migration guidelines

Migrations that destroy data require extra care:

| Operation | Risk | Mitigation |
|-----------|------|------------|
| `DROP COLUMN` | Data loss, irreversible | Back up column data first; use `IF EXISTS` |
| `DROP TABLE` | Data loss, cascading FK failures | Verify no remaining references; back up table |
| `ALTER TYPE` / `DROP TYPE` | May break views and functions | Recreate dependent objects in same migration |
| `DROP FUNCTION` | Breaks callers silently | Search codebase for function references first |
| `DROP POLICY` | Opens security gap | Always pair with replacement policy |

### Pre-production checklist for destructive migrations

1. **Search for dependencies**: `grep -r "column_name" src/` and check views/functions in Supabase Studio
2. **Back up data**: Export the affected table/column before applying
3. **Test locally**: `supabase db reset` runs all migrations cleanly
4. **Note in PR**: Flag destructive operations in the PR description
5. **Staged rollout**: Apply to staging environment first if available

### Key integration reversibility

| Integration | Can we switch away? | Notes |
|-------------|-------------------|-------|
| **Supabase Auth** | Medium effort | JWT claims hook is custom; would need equivalent in new provider |
| **Supabase Database** | High effort | 128 migrations, RLS policies, 30+ views, stored functions |
| **Supabase Storage** | Medium effort | Profile photos; migrate bucket to S3/R2 |
| **Resend (email)** | Easy | Swap `sendEmail()` implementation; templates are React components |
| **Givebutter (payments)** | Medium effort | Webhook handler + payment schema tied to Givebutter payload format |
| **Documenso (documents)** | Medium effort | Signing flow + webhook; could swap for DocuSign/HelloSign |
| **Sanity CMS** | Easy | Marketing content is isolated in `src/lib/sanity/*`; portal content currently uses in-repo defaults |
| **Vercel (hosting)** | Easy | Standard Next.js app; deploy anywhere that supports Next.js |

## Consequences

**Positive**:
- Clear process for handling migration mistakes
- Destructive migration checklist prevents accidental data loss
- Integration reversibility documented for future architectural decisions

**Negative**:
- No automated rollback — manual process requires writing new SQL
- Production rollbacks may require downtime for complex changes

## Files

- `supabase/migrations/` — 128 sequential migrations (00001_ through 00128_)
- `supabase/config.toml` — local Supabase configuration
- `docs/runbook.md` — "Database" section covers migration troubleshooting
