# Pattern: Server Action Authorization and Result Type

## Description

Server actions resolve identity from the session, wrap their body in `withErrorHandling`, and
return a discriminated `Result<T>` rather than throwing across the server/client boundary.

## When to Use

Every exported server action. Read-only query functions called directly from components may
return raw data instead, when the component handles its own errors.

## Pattern

1. Call `requireOrgContext()` for member/org-scoped actions, or
   `requireAdminContext()` / `requireFullAdminContext()` / `hasAdminRole(...)`
   for admin actions — **inside** the action, before any query. Never accept
   `orgId` or identity from the form. Admin layout and middleware are **not**
   sufficient (ADR-077).
2. Wrap the body in `withErrorHandling(fn, { action: "name" })`.
3. Throw typed errors (`AuthError`, `ForbiddenError`, `NotFoundError`, `ValidationError`,
   `ConflictError`) for expected failures.
4. Revalidate through `invalidate.*` — never `revalidatePath()` directly.

`withErrorHandling` logs the error, categorises it, and **sanitises the message**: only user-safe
codes (`VALIDATION`, `CONFLICT`, `PLAN_LIMIT`, and the auth/not-found codes) surface their real
text. Anything else returns a generic message, so raw exception or database text never reaches a
user.

## Example

```ts
// apps/portal/src/app/admin/settings/auth/actions.ts
export async function updateAuthSignInSettings(
  settings: AuthSignInSettings,
): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      const { role, orgId } = await requireAdminContext();
      if (role !== "super_admin") {
        throw new Error("Only super admins can change sign-in options");
      }
      const setResult = await setAuthSignInSettings(orgId, settings);
      if (setResult.error) throw new Error(setResult.error);
      invalidate.settingsAuth();
    },
    { action: "updateAuthSignInSettings" },
  );
  return { success: result.success, error: result.success ? undefined : result.error };
}
```

The result shape:

```ts
// packages/portal-infra/src/errors/result.ts
export type Success<T> = { success: true; data: T };
export type Failure = { success: false; error: string; code: ErrorCode };
export type Result<T = void> = Success<T> | Failure;
```

Notes: each split action file needs its own `"use server"` — it is not inherited from a barrel.
Fire-and-forget calls need `.catch(pushNoop)` to avoid unhandled rejections.

## Target-bound photo uploads

Bind the resolved profile ID with `.bind(null, profile.id)` when passing photo
actions from a server page to a client control. Each action still verifies full
admin identity and scopes the bound target to that authenticated org. Upload
bytes directly through the existing signed-storage helper; pass only content
type/key metadata through Server Actions so the default request-size limit does
not truncate accepted images. A completed PUT can be retried at the save step
with the same key, without another upload or deletion of a possibly referenced
object. Preserve the latest attempt’s acknowledgment across revalidation to its
committed URL, without accepting an obsolete member, source or attempt. See [ADR-126](../../../docs/decisions/126-portal-admin-member-photo-uploads.md),
[membership intent](../../intent/feature-membership-lifecycle.md) and
[authentication intent](../../intent/feature-authentication.md).

## Files Using This Pattern

- `packages/portal-infra/src/errors/handler.ts` — `withErrorHandling`, sanitisation
- `packages/portal-infra/src/errors/result.ts` — `Result`, `ErrorCode`
- `apps/portal/src/app/**/actions.ts` — throughout

## Related

- [Decision: Authentication Provider](../../decisions/004-authentication.md)
- [Decision: Admin Server Action Authorization](../../decisions/020-admin-server-action-authorization.md)
- [Feature: Authentication and Access Control](../../intent/feature-authentication.md)
- ADR: [001](../../../docs/decisions/001-result-type-error-handling.md)
- ADR: [077](../../../docs/decisions/077-admin-server-action-authorization.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
