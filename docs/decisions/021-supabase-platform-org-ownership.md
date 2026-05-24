# ADR-021: Supabase platform organization ownership

**Status**: Accepted
**Date**: 2026-05-24

## Context

PLA-641 moves platform and portal runtime authentication from Clerk to Supabase Auth. Platform organization access was still keyed by `organizations.owner_clerk_user_id`, and `organizations.clerk_org_id` was required even for newly created organizations. That prevents Supabase-only platform org creation because there is no Clerk organization to write.

## Decision

Add `organizations.owner_supabase_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL` and index it for platform owner lookups. Relax `organizations.clerk_org_id` from `NOT NULL` so new Supabase-created organizations do not need a placeholder Clerk org.

Existing Clerk columns stay in place during the cutover so old rows remain readable and rollback can still use Clerk-backed ownership paths if needed.

## Rationale

Supabase Auth user IDs are the new platform identity boundary. Keeping ownership in a dedicated UUID column makes the runtime query deterministic without overloading the old Clerk string column or requiring synthetic Clerk organizations during the cutover.

The migration backfills ownership from the existing owner Clerk user ID when that owner profile has already been linked to a Supabase Auth user. Rows that cannot be linked remain nullable so deployment is not blocked while the remaining account migration completes.

## Consequences

### Good

- Platform code can query organizations by verified Supabase user ID.
- New organizations can be provisioned without creating Clerk organizations.
- During the transition, ownership may exist in either `owner_clerk_user_id` or `owner_supabase_user_id`.

### Bad

- Existing organizations without a linked owner profile still need account-linking follow-up before they appear in Supabase-only owner queries.
- Final cleanup can drop Clerk ownership columns only after runtime cutover stabilizes and any data backfill is complete.

## What we considered and rejected

- **Reuse `owner_clerk_user_id` for Supabase user IDs**: rejected because the column name would encode the wrong identity provider and make final cleanup harder.
- **Write synthetic Clerk org IDs**: rejected because it preserves a fake dependency and keeps `clerk_org_id` semantically misleading.
