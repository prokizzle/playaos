# PR #15 Review Comment Fixes Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Fix all 10 Copilot inline comments on PR #15 — 5 wrong error types, 2 shift conflict-type regressions, 1 un-awaited delete handler, 1 Clerk orphan on invite failure, 1 internal error leakage.

**Architecture:** Three tasks grouped by risk/complexity. Task 1 is surgical single-line fixes. Task 2 restores the structured conflict-type signal for shift force-assign flows by returning soft-conflict data in `Result.data` instead of throwing. Task 3 covers the remaining structural fixes.

**Tech Stack:** TypeScript, Next.js Server Actions, `withErrorHandling` / `Result<T>` pattern, Drizzle ORM, Clerk SDK

---

## Background: Error class hierarchy

```
ActionError(message, code, extra?)
  ├─ AuthError("Not authenticated")         → AUTH_REQUIRED
  ├─ ForbiddenError("Permission denied")    → FORBIDDEN
  ├─ NotFoundError(resource, id?)           → NOT_FOUND   ← message = "${resource} not found[: ${id}]"
  ├─ ConflictError(message)                 → CONFLICT
  └─ ValidationError(message, fields?)      → VALIDATION
```

`withErrorHandling` catches any throw and maps it to `err(e.message, e.code)` for `ActionError` subclasses, or `err(e.message, "UNKNOWN")` for plain `Error`. Callers receive `Result<T> = { success: true, data: T } | { success: false, error: string, code: ErrorCode }`.

---

### Task 1: Fix 5 wrong error types

**Files:**
- Modify: `src/app/(portal)/admin/shifts/actions.ts`
- Modify: `src/app/(portal)/admin/meetings/actions.ts`
- Modify: `src/app/(portal)/admin/payments/actions.ts`
- Modify: `src/app/(portal)/member/profile/actions.ts`

These are all single-line or two-line fixes — no logic changes.

**Step 1: Fix copyShiftDay (shifts/actions.ts ~line 864)**

`NotFoundError` appends "not found" to whatever string you pass, producing "No shifts found on source date not found". This is a "nothing to do" condition, not a missing resource.

Find:
```ts
throw new NotFoundError("No shifts found on source date");
```

Replace with:
```ts
throw new ValidationError("No shifts found on source date");
```

**Step 2: Fix publishShiftAssignments (shifts/actions.ts ~line 919)**

Same double-"not found" issue.

Find:
```ts
throw new NotFoundError("No confirmed shift assignments to notify");
```

Replace with:
```ts
throw new ValidationError("No confirmed shift assignments to notify");
```

**Step 3: Fix createMeeting (meetings/actions.ts ~line 39)**

`NotFoundError("Meeting")` → "Meeting not found". This is an internal create failure, not a missing resource.

Find:
```ts
throw new NotFoundError("Meeting");
```

Replace with:
```ts
throw new Error("Failed to create meeting");
```

`withErrorHandling` will catch this as `UNKNOWN` code — correct for an internal DB anomaly.

**Step 4: Fix recordManualPayment (payments/actions.ts ~line 52)**

`ConflictError` for a DB anomaly sets `code: "CONFLICT"` — misleading. A payment insert returning no row is an internal failure.

Find:
```ts
throw new ConflictError("Failed to record payment");
```

Replace with:
```ts
throw new Error("Failed to record payment");
```

**Step 5: Fix updateAdminNotificationPreferences (member/profile/actions.ts ~line 412)**

The user IS authenticated (we just queried their profile). This is an authorization failure, not an authentication failure.

Find:
```ts
throw new AuthError("Not authorized");
```

Replace with:
```ts
throw new ForbiddenError("Not authorized");
```

You'll also need to add `ForbiddenError` to the import at the top of `member/profile/actions.ts` if it isn't already there.

**Step 6: Run lint and tests**

```bash
npx biome check --write \
  src/app/\(portal\)/admin/shifts/actions.ts \
  src/app/\(portal\)/admin/meetings/actions.ts \
  src/app/\(portal\)/admin/payments/actions.ts \
  src/app/\(portal\)/member/profile/actions.ts
pnpm test --run src/app/\(portal\)/admin/shifts \
  src/app/\(portal\)/admin/meetings \
  src/app/\(portal\)/admin/payments \
  src/app/\(portal\)/member/profile
```

Expected: all tests pass.

**Step 7: Commit**

```bash
git add \
  src/app/\(portal\)/admin/shifts/actions.ts \
  src/app/\(portal\)/admin/meetings/actions.ts \
  src/app/\(portal\)/admin/payments/actions.ts \
  src/app/\(portal\)/member/profile/actions.ts
git commit -m "fix(errors): use correct error types for validation/DB failures and ForbiddenError for authz"
```

---

### Task 2: Restore structured conflict-type signal for shift force-assign flows

**Files:**
- Modify: `src/app/(portal)/admin/shifts/actions.ts`
- Modify: callers — find with `grep -r "assignUserToShift\|assignShelterToShift" src/ --include="*.tsx" --include="*.ts" -l`

**Background:** Before `withErrorHandling`, these two functions returned `{ error, conflictType: "availability" }` / `{ error, conflictType: "shelter_availability", unavailableCount, totalCount }` on soft conflicts, letting the UI show a "force-assign anyway?" dialog. After migration, they `throw new ConflictError(...)`, which collapses all failures to `{ success: false, error: string, code: "CONFLICT" }`. The conflict-type metadata is lost.

**The fix:** Return conflict-type data as `Result.data` (soft conflict pattern) instead of throwing. On conflict, `return` a discriminated object; the UI checks `result.data.conflictType` to decide whether to offer force-assign.

**Step 1: Read the callers**

```bash
grep -r "assignUserToShift\|assignShelterToShift" src/ --include="*.tsx" --include="*.ts" -l
```

Read each caller file to understand what it currently does with the result. You need to know:
- Does it check `result.success`?
- Did it previously check `result.conflictType`?
- Does it have a force-assign retry path?

**Step 2: Update assignUserToShift return type and conflict path**

In `src/app/(portal)/admin/shifts/actions.ts`, find the availability conflict section (~line 259):

**Before:**
```ts
if (!validation.valid) {
  throw new ConflictError(validation.error ?? "Member unavailable for this shift date");
}
```

**After:** Return soft-conflict data instead of throwing.
```ts
if (!validation.valid) {
  return {
    conflictType: "availability" as const,
    error: validation.error ?? "Member unavailable for this shift date",
  };
}
```

The function body is inside `withErrorHandling(async () => { ... })`. When the inner function returns an object, `withErrorHandling` wraps it in `ok(data)`. So callers receive:
- Conflict: `{ success: true, data: { conflictType: "availability", error: string } }`
- Success: `{ success: true, data: undefined }`
- Hard error: `{ success: false, error: string, code: ErrorCode }`

**Step 3: Update assignShelterToShift return type and conflict path**

Find the shelter availability conflict section (~line 556):

**Before:**
```ts
if (unavailable.length > 0) {
  throw new ConflictError(
    `${unavailable.length} of ${activeOccupants.length} shelter members unavailable for this date`,
  );
}
```

**After:**
```ts
if (unavailable.length > 0) {
  return {
    conflictType: "shelter_availability" as const,
    unavailableCount: unavailable.length,
    totalCount: activeOccupants.length,
  };
}
```

**Step 4: Update callers**

For each caller found in Step 1, update its result handling:

```ts
// Old pattern (post-migration):
const result = await assignUserToShift(...);
if (!result.success) {
  setError(result.error);
  return;
}

// New pattern:
const result = await assignUserToShift(...);
if (!result.success) {
  setError(result.error);
  return;
}
if (result.data?.conflictType === "availability") {
  // Show force-assign dialog: result.data.error is the user-facing message
  setConflictError(result.data.error);
  return;
}
```

For `assignShelterToShift` callers:
```ts
if (result.data?.conflictType === "shelter_availability") {
  // Show force-assign with counts: result.data.unavailableCount, result.data.totalCount
  setConflictInfo({ unavailable: result.data.unavailableCount, total: result.data.totalCount });
  return;
}
```

If callers don't currently have a force-assign path, add a minimal one that shows the conflict message and an "Assign anyway?" button that calls the action again with `{ forceAssign: true }`.

**Step 5: Run tests**

```bash
pnpm test --run src/app/\(portal\)/admin/shifts
```

**Step 6: Commit**

```bash
git add src/app/\(portal\)/admin/shifts/actions.ts
# and any modified caller files
git commit -m "fix(shifts): restore conflictType signal for force-assign flows using soft-conflict return"
```

---

### Task 3: Fix chat delete handler, inviteUser Clerk orphan, uploadPhoto error leakage

**Files:**
- Modify: `src/app/(portal)/admin/chat/chat-group-row.tsx`
- Modify: `src/app/(portal)/admin/members/actions.ts`
- Modify: `src/app/(portal)/member/profile/actions.ts`

**Step 1: Fix chat-group-row.tsx delete button (not awaited)**

Find (~line 128-134):
```tsx
<button
  type="button"
  className="btn btn-ghost btn-sm text-error hover:text-error"
  onClick={() => actions.deleteChatGroup(group.id)}
>
```

Replace with an async handler that shows an error if deletion fails. Look at the component to find how other errors are displayed (likely a `useState` for error). If there's no error state already, add a simple one:

```tsx
const [deleteError, setDeleteError] = useState<string | null>(null);

// ...in the button:
<button
  type="button"
  className="btn btn-ghost btn-sm text-error hover:text-error"
  onClick={async () => {
    const result = await actions.deleteChatGroup(group.id);
    if (!result.success) setDeleteError(result.error);
  }}
>
```

If the component already has an error display pattern, follow it. Check the existing `useState` calls at the top of the component to avoid duplicating state.

**Step 2: Fix inviteUser — delete Clerk user on DB failure**

In `src/app/(portal)/admin/members/actions.ts`, the `inviteUser` action creates a Clerk user first, then inserts the DB profile. If the DB insert fails, the Clerk user is orphaned.

Read the file to find where `clerkUserId` is assigned and where the DB insert happens. The fix: wrap the DB insert in a try-catch that deletes the Clerk user before re-throwing.

First, find how to get the Clerk client for deletion — look at other actions in the file or check `src/lib/auth/clerk.ts` for a helper. The typical Clerk Node.js SDK pattern is:

```ts
import { clerkClient } from "@clerk/nextjs/server";

// After creating the Clerk user and getting clerkUserId:
try {
  await db.insert(profiles).values({ ... }).onConflictDoNothing();
} catch (dbError) {
  // Compensate: delete the Clerk user to avoid orphan
  try {
    const client = await clerkClient();
    await client.users.deleteUser(clerkUserId);
  } catch {
    // Log but don't swallow the original error
    logError(dbError, { action: "inviteUser.compensation", extra: { clerkUserId } });
  }
  throw dbError; // re-throw original error for withErrorHandling to catch
}
```

Read how `clerkClient` is imported/used elsewhere in the codebase first (search for `clerkClient` in `src/`) to match the pattern.

**Step 3: Fix uploadPhoto — wrap DB update with user-friendly error**

In `src/app/(portal)/member/profile/actions.ts`, the R2 upload failure already has a friendly message. The DB update (after the upload) could throw a raw Drizzle error.

Find:
```ts
await db
  .update(profiles)
  .set({ profilePhotoPath: publicUrl })
  .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));
```

Replace with:
```ts
try {
  await db
    .update(profiles)
    .set({ profilePhotoPath: publicUrl })
    .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));
} catch {
  throw new Error("Photo saved to storage but profile update failed. Please try again.");
}
```

**Step 4: Run lint and full tests**

```bash
npx biome check --write \
  src/app/\(portal\)/admin/chat/chat-group-row.tsx \
  src/app/\(portal\)/admin/members/actions.ts \
  src/app/\(portal\)/member/profile/actions.ts
pnpm test --run
```

**Step 5: Commit**

```bash
git add \
  src/app/\(portal\)/admin/chat/chat-group-row.tsx \
  src/app/\(portal\)/admin/members/actions.ts \
  src/app/\(portal\)/member/profile/actions.ts
git commit -m "fix(errors): await delete handler, compensate Clerk orphan on invite failure, safe upload errors"
```

---

## Verification Checklist

- [ ] `copyShiftDay` uses `ValidationError` (message won't double-append "not found")
- [ ] `publishShiftAssignments` uses `ValidationError`
- [ ] `createMeeting` throws plain `Error` for insert anomaly
- [ ] `recordManualPayment` throws plain `Error` for insert anomaly
- [ ] `updateAdminNotificationPreferences` throws `ForbiddenError` for authz check
- [ ] `assignUserToShift` returns `{ conflictType: "availability" }` on soft conflict (not throws)
- [ ] `assignShelterToShift` returns `{ conflictType: "shelter_availability", unavailableCount, totalCount }` on soft conflict
- [ ] Shift callers handle `result.data?.conflictType` for force-assign flows
- [ ] Chat delete button is awaited and shows error on failure
- [ ] `inviteUser` deletes Clerk user if DB insert fails
- [ ] `uploadPhoto` wraps DB update with user-friendly error message
- [ ] `pnpm test --run` passes (or only pre-existing failures remain)
- [ ] `npx biome check` clean on modified files
