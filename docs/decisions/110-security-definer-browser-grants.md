# ADR-110: Explicit browser grants for privileged database functions

Date: 2026-10-12
Status: Accepted

## Context

PLA-1374's live catalog audit found browser execution grants on internal identity-transfer,
auth-metadata, inventory-seeding and queue functions. Revoking PUBLIC alone left Supabase's
explicit anon/authenticated grants intact. These functions run as their owner and bypass RLS.

## Decision

Revoke EXECUTE from PUBLIC, anon and authenticated on application-owned public SECURITY
DEFINER functions except four reviewed RLS predicates. Preserve all other existing role grants
and explicitly retain service_role execution. The predicates are current_is_org_admin,
current_profile_ids_in_org, summer_camp_event_in_org and summer_camp_event_open_in_org,
identified by their complete signatures. They resolve caller membership or event/org booleans
for RLS without mutating records or returning other users' identities. Extension-owned
functions remain under extension management.

Run a catalog grant audit in the runtime RLS suite. Reject any new browser-executable
application SECURITY DEFINER function unless its exact signature is reviewed and allowlisted.
Only pgaudit-owned event triggers (which cannot execute as ordinary RPCs) are exempt from the
catalog guard; other extension functions are audited too. Exercise real role denial on identity transfer and preserve authenticated predicate execution.

## Alternatives

An explicit list of only the originally reported functions would leave other internal functions
exposed. Revoking every function would break browser RLS. Changing default privileges for all
functions would also change invoker RPC defaults; PostgreSQL default privileges do not distinguish
SECURITY DEFINER. Keep that broader policy separate and enforce explicit definer grants with the
runtime guard instead.

## Outcomes

Production exposure was confirmed using catalog-only queries. The isolated full runtime suite passed 240 tests. Production deployment and post-deploy catalog verification are tracked on
[PLA-1374](https://linear.app/feelingmindful/issue/PLA-1374); local checks alone do not establish production state. This does not enable
pgaudit or establish pooler health.

## Related

- [Feature: Multi-tenancy](../../context/intent/feature-multi-tenancy.md)
- [Decision index](../../context/decisions/048-security-definer-browser-grants.md)
