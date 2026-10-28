# Pattern: Reuse the same request for immediate and queued work

## Description
Separate raw API requests from the online/offline decision so replay uses the same server contract.

## When to Use
Changing shift signup/cancellation or bound profile-save behavior.

## Pattern
The service checks connectivity and either enqueues a typed payload or calls the raw executor. Queue replay calls the same executor; hooks handle cache invalidation and pending/success feedback. Do not duplicate endpoint syntax inside a screen.

## Example
Excerpt from [lib/services/shift-requests.ts](../../../lib/services/shift-requests.ts):

```typescript
export async function executeSignUpForShift(shiftId: string): Promise<void> {
  await api.post('/api/member/shifts', { shiftId });
}

export async function executeCancelShift(signupId: string): Promise<void> {
  await api.delete(`/api/member/shifts?signupId=${signupId}`);
}
```

Excerpt from [lib/services/shifts.ts](../../../lib/services/shifts.ts):

```typescript
export async function signUpForShift(shiftId: string): Promise<ShiftMutationResult> {
  const isOnline = await getIsOnline();
  if (!isOnline) {
    enqueueOfflineMutation({ kind: 'shift-signup', payload: { shiftId } });
    return { queued: true };
  }
  await executeSignUpForShift(shiftId);
  return { queued: false };
}
```

Profile saves similarly share `executeProfileApiWrite` between the hook and `profile-api-v1` replay; profile preflight and PATCH expectations enforce the captured target (ADR 0006).

## Packing application

Packing status uses the same online/replay executor with a versioned bound payload. Personal
items remain online-only. The cached list is serializable; derive UI Maps after restoration.

Excerpt from [lib/services/packing.ts](../../../lib/services/packing.ts):

```typescript
  if (!(await getIsOnline())) {
    enqueueOfflineMutation({ kind: 'packing-api-v1', payload: write });
    return { queued: true };
  }
  await executePackingApiWrite(write);
  return { queued: false };
```

## Files Using This Pattern
- [lib/services/packing.ts](../../../lib/services/packing.ts)
- [lib/services/packing-requests.ts](../../../lib/services/packing-requests.ts)
- [lib/services/profile-requests.ts](../../../lib/services/profile-requests.ts)
- [hooks/use-profile.ts](../../../hooks/use-profile.ts)
- [lib/services/shift-requests.ts](../../../lib/services/shift-requests.ts)
- [lib/services/shifts.ts](../../../lib/services/shifts.ts)
- [lib/offline/mutation-queue.ts](../../../lib/offline/mutation-queue.ts)
- [hooks/use-shifts.ts](../../../hooks/use-shifts.ts)

## Related
- [Decision: Remaining member API boundaries](../../decisions/015-remaining-member-api-boundaries.md)
- [Feature: Packing lists](../../intent/feature-packing.md)
- [Decision: Server cache, local state, and offline replay](../../decisions/003-state-cache-and-offline.md)
- [Decision: Runtime authentication and mixed data access](../../decisions/002-auth-and-backend-boundaries.md)
- [Feature: Member profiles and crew directory](../../intent/feature-profiles-and-directory.md)
- [Feature: Camp shifts and planning](../../intent/feature-shifts-and-calendar.md)
- [Feature: Offline camp use](../../intent/feature-offline-use.md)

## Status
- **Created:** 2026-10-09 (Phase: Learn)
- **Status:** Active
- **Note:** Examples are verbatim excerpts of the existing source, not new implementations.
