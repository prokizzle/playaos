# Server-component test infrastructure

**Date:** 2026-05-06
**Status:** Design approved (pending spec review)
**Trigger:** PR #328 SonarCloud quality gate at 71.2% on new code (need ≥80%); the gap is in `src/app/(portal)/admin/scholarships/page.tsx` and `src/app/(portal)/member/layout.tsx`. The repo has zero existing tests for any `page.tsx` / `layout.tsx`, so the only way forward without exclusions is to introduce the test pattern.

## Goal

Introduce a sustainable test pattern for Next.js server components — applied to the two files in PR #328, and packaged so the next person touching a server component can adopt it without re-inventing the mocks.

## Non-goals

- Retroactively testing every existing `page.tsx`/`layout.tsx`. (Out of scope: scope creep beyond PR #328.)
- Replacing Playwright integration tests. Server-component unit tests cover *logic* in the component; e2e still covers user flows end-to-end.
- Setting a *project policy* that all server components must be tested. The pattern exists; adoption is per-PR.

## Architecture

Two-layer testing per server component:

```text
*-data.ts         ──unit──>  *-data.test.ts        (data correctness)
    │
    └─ called by ─┐
                  ▼
              *.tsx ─render─> *.test.tsx           (UI behavior, mocked loader)
```

Why two layers:

- **Loader tests** verify what the component *fetches and computes*. Pure async functions with mocked supabase. Cheap to write, fast, deterministic.
- **Render tests** verify what the component *displays given data*. Mock the loader, render the component, assert on DOM. No need to re-mock supabase in every render test.
- When a test fails, you know which layer broke (data correctness vs. UI behavior).

## File layout

```text
src/test/server-component.ts                                   (new, small — just renderServerComponent)
src/app/(portal)/admin/scholarships/
  ├── page-data.ts                                             (new — extracted from page.tsx)
  ├── page-data.test.ts                                        (new)
  ├── page.test.tsx                                            (new)
  └── page.tsx                                                 (modified — calls loadAdminScholarshipsData)
src/app/(portal)/member/
  ├── load-member-context.ts                                   (new — extracted from layout.tsx)
  ├── load-member-context.test.ts                              (new)
  ├── layout.test.tsx                                          (new)
  └── layout.tsx                                               (modified — calls loadMemberContext)
```

## Shared helpers — `src/test/server-component.ts`

A single small utility:

```ts
/**
 * Renders an async server component by awaiting it first. Next.js's RSC
 * runtime does this internally — for tests, we resolve the promise into
 * a JSX element and hand it to @testing-library/react.
 */
export async function renderServerComponent(
  componentPromise: Promise<ReactElement> | ReactElement,
): Promise<RenderResult>;
```

What's *not* in `server-component.ts` (and why):

- **No `setup*` mock helpers for `next/navigation` or `@/lib/errors/logger`.** `vi.mock()` is statically hoisted by Vitest at compile time; calling it from inside a runtime helper would mock too late. Each test file declares its own mocks at module top using the `vi.hoisted()` pattern — see `src/app/(portal)/admin/scholarships/page.test.tsx` for the canonical example.
- **No supabase mock helper.** `src/test/supabase-mock.ts` already provides `createSupabaseMock`, `result`, `failure`, and `createChain`. Loader tests use those directly; queue-based mocks (multiple results per table) live inline in the test file when needed.
- **No `next/headers` (cookies) helper.** Loader tests take an already-built supabase client as input. Render tests mock the loader. Neither needs cookies.
- **No grand abstraction over `vi.mock()`.** Each test file does its own `vi.mock("./page-data", ...)` — clear at the call site beats a wrapper that's only used twice.

## Loader contract

### `loadAdminScholarshipsData`

```ts
export interface AdminScholarshipsData {
  scholarships: ScholarshipWithProfile[];
  availableMembers: { id: string; name: string | null; email: string }[];
  usersWithSucceededPayment: Set<string>;
  paymentLookupErrorMessage: string | null;
  paymentLookupError: unknown;       // for caller to log with action context
  discountsApplied: DiscountRow[] | null;
  discountsError: unknown;           // for caller to log with action context
  stats: ScholarshipStats;
}

export async function loadAdminScholarshipsData(
  typedClient: SupabaseClient<Database>,
  supabase: UntypedScholarshipsClient,
  year: number,
): Promise<AdminScholarshipsData>;
```

Pure async function:

- Takes already-built supabase clients (the page still does `await createClient()` + cast — auth/cookie handling stays in the request lifecycle).
- Returns a single structured object — no side effects beyond the queries themselves.
- Does **not** call `redirect()` or `requireAuth()` or `logError()`. The page calls `logError(data.paymentLookupError, ...)` if non-null after the loader returns. This keeps the loader pure and the side effects testable in the page render layer.
- Wraps `tryUsersWithSucceededPayment` and the discounts query in `Promise.all` (already-decided in PR #328) — so a transient `payments` failure doesn't 500 the page.

### `loadMemberContext`

```ts
export interface MemberContext {
  profile: MemberProfile | null;
  campYear: { transport_mode; attendance_response; shelter_wizard_done } | null;
  shelterAssignmentData: { id: string } | null;
  unsignedDocs: UnsignedDocument[];
  brokenDocCount: number;            // for telemetry/visibility, even though we filter them out
}

export async function loadMemberContext(
  supabase: SupabaseClient<Database>,
  userId: string,
  currentYear: number,
): Promise<MemberContext>;
```

Same shape: takes the supabase client, returns structured data. The `MemberLayout` then computes gate booleans (`needsAttendanceConfirmation`, `isNotAttendingThisYear`, etc.) from this context — the boolean expressions stay in the layout because they're cheap to test via render tests and changing them shouldn't require touching the loader.

## What each test file covers

### `page-data.test.ts` — 5 cases

1. **Happy path** — all queries return data → populated `scholarships`, `members`, `usersWithSucceededPayment`, `discountsApplied`, accurate `stats`.
2. **Empty scholarships** — `scholarships: []` → `assignedUserIds` empty → `usersWithSucceededPayment` is empty Set, no payments query made (short-circuit), no error.
3. **Payment lookup fails** — supabase returns `error` on `payments` SELECT → `paymentLookupErrorMessage` is `PAYMENT_LOOKUP_DEGRADED_MESSAGE`, `users` is empty Set, `paymentLookupError` is the original error.
4. **Discounts query fails** — supabase returns `error` on `dues_payments` SELECT → `discountsApplied` is `null`, `discountsError` is the original error, page-level loader does not throw.
5. **Drift safety** — scholarship with `profile: null` (failed join) but `user_id` set → `assignedUserIds` and `membersWithScholarship` both contain the canonical `user_id`. Confirms Copilot-flagged drift never re-emerges.

### `page.test.tsx` — 4 render cases

Mocks `./page-data` so the page receives canned `AdminScholarshipsData` directly:

1. **`searchParams.error` set** → renders `<div role="alert" class="alert-error">` containing the message.
2. **`paymentLookupErrorMessage` from loader** → renders `<div role="alert" class="alert-warning">` containing the degraded message.
3. **User has succeeded payment** → "Mark Used" button has `disabled={false}`, no hint text rendered.
4. **User lacks succeeded payment** → "Mark Used" button has `disabled={true}`, visible hint text matches `NO_SUCCEEDED_PAYMENT_MESSAGE`, button has `aria-describedby` linking to the hint.

`hasAdminRole` is mocked to return `true` for these tests — the not-finance branch (`redirect("/admin")`) is covered by an existing pattern (`expect(redirect).toHaveBeenCalledWith("/admin")`) in a fifth case if coverage demands it; otherwise omitted.

### `load-member-context.test.ts` — 4 cases

1. **Profile fetch error** → captured in `errors.profile`; profile is null and the page still renders (caller logs the error). Non-blocking by design — the existing layout already used this regime, so changing it is out of scope. *(Blocking errors — required-docs / signatures fetch failures — still throw; tested separately.)*
2. **`not_attending` member** → returns context with `attendance_response: "not_attending"`, no document fetch attempted (the layout's gate check uses this).
3. **Section loader returns `missingSectionDocs`** → broken docs are filtered out of `unsignedDocs`, `brokenDocCount` reflects them.
4. **All clean (attending, has all data)** → returns full context with non-empty `unsignedDocs`.

### `layout.test.tsx` — 3 render cases

Mocks `./load-member-context` so the layout receives canned context:

1. **Needs attendance confirmation** → renders `<AttendanceGate>`.
2. **`not_attending`, no other gates triggered** → renders `children` (skips document and profile gates).
3. **All gates passed** → renders `children`.

Skipping password gate render test — it's pre-existing logic untouched by PR #328.

## Vitest / jsdom setup

No new dependencies. Existing config supports this:

- `vitest.config.ts`: `environment: "jsdom"` ✓
- `@vitejs/plugin-react` ✓
- `@testing-library/react` already used in `src/components/documents/sign-dialog.test.tsx` and `src/app/(portal)/member/onboarding/attendance-gate.test.tsx`

Async server components: `await Component(props)` returns the JSX tree. Pass that to `render()` from `@testing-library/react`. Vitest already handles this via the React plugin.

## Coverage target

After this work, expected SonarCloud "new code" coverage:

- `src/lib/payments/succeeded-payments.ts`: 100% (existing)
- `src/lib/contracts/attendance.ts`: ~100% (existing)
- `src/app/(portal)/admin/scholarships/actions.ts`: 92.3% (existing)
- `src/app/(portal)/admin/scholarships/page-data.ts`: ~95% (new tests)
- `src/app/(portal)/admin/scholarships/page.tsx`: ~80% (new render tests cover banner + button-state branches)
- `src/app/(portal)/member/load-member-context.ts`: ~95% (new tests)
- `src/app/(portal)/member/layout.tsx`: ~80% (new render tests cover gate routing)

Net: SonarCloud "new code" should clear 80% with margin.

## Risks and tradeoffs

- **Page.tsx structural change.** The PR currently has page.tsx as a single file; this design splits it into `page.tsx` + `page-data.ts`. Future code reviewers must understand the boundary. Mitigated by keeping `page-data.ts` co-located (same directory) and giving it an obvious name.
- **Loader contract drift.** When the page changes what data it needs, the loader contract changes. This is fine — both files are owned by the same person/team and the tests catch contract violations immediately. Listed as a risk to make explicit.
- **Render tests test the JSX, not the data.** A bug in `loadAdminScholarshipsData` is invisible to `page.test.tsx`. That's the point — `page-data.test.ts` covers data; the two layers don't replicate each other.
- **`createSupabaseMock` (from `src/test/supabase-mock.ts`) is now a project-wide test primitive.** This is OK — the helper already existed; the loader tests just consume it directly instead of inlining a chainable mock per file.

## Out of scope (explicit)

- Testing the existing pre-PR-328 code paths in `page.tsx` and `layout.tsx`. Only new lines need coverage.
- Adding tests for other server components (`/member/dashboard`, `/admin/dues`, etc.). Future work.
- Component testing for `<DocumentSigningGate>`, `<AttendanceGate>`, etc. — those are already tested via their own `.test.tsx` files.
- Replacing the existing inline `UntypedClient` cast in `page.tsx`. The cast remains; the loader accepts both typed and untyped variants.

## Acceptance criteria

1. SonarCloud "new code" coverage ≥ 80% on PR #328.
2. All existing tests still pass (no regressions).
3. Biome and tsc clean.
4. The `renderServerComponent` helper from `src/test/server-component.ts` is used by both new render test files (`page.test.tsx` and `layout.test.tsx`), proving the helper is reusable and not one-shot.
5. `page.tsx` and `layout.tsx` files are smaller (or at most marginally larger) after refactoring — net effect is "logic moved out, render stays."
