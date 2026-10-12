# Anti-pattern: Revoking only PUBLIC on privileged functions

## Problem

Supabase can grant EXECUTE to anon and authenticated explicitly through default privileges.
REVOKE EXECUTE FROM PUBLIC does not remove those grants. A SECURITY DEFINER function
can therefore remain callable over RPC and bypass its caller's RLS protections.

## Correction

Internal functions revoke EXECUTE from PUBLIC, anon and authenticated and explicitly preserve
service callers. Browser-required RLS predicates need reviewed, exact-signature exceptions.
Inspect has_function_privilege in the live catalog, not only migration text. Run the runtime
SECURITY DEFINER catalog guard after introducing a privileged function.

## Related

- [Decision: Privileged function browser grants](../../decisions/048-security-definer-browser-grants.md)
- [Feature: Multi-tenancy](../../intent/feature-multi-tenancy.md)

## Status

- **Created**: 2026-10-12
- **Status**: Active
