# WAFW-340 88% Branch Coverage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Raise WaffleCamp Web global branch coverage to at least 88% while keeping the coverage ratchet honest and the test suite green.

**Architecture:** Treat 88% branch coverage as a branch-arm harvesting pass across the largest remaining gaps, not as a broad refactor. Add focused tests around existing public functions, API routes, and React components; avoid production edits unless a test exposes a real bug. Commit each green coverage slice with ratchet updates so progress is preserved.

**Tech Stack:** Next.js 16, TypeScript, Vitest 4, V8 coverage, Testing Library, React Email render tests, Supabase mocked query builders, Biome.

---

## Scope Check

This is a test-coverage implementation plan for WAFW-340 only. Do not add exclusions to hide production files. Do not rewrite server actions or route handlers to make branch coverage easier unless the test uncovers a real defect. The work is independent by subsystem and should be shipped as small commits.

Current measured state after the April 28, 2026 inline coverage slices:

```text
Test Files  178 passed
Tests       2847 passed

Statements 86.39%
Branches   75.71% (6327 / 8356)
Functions  87.24%
Lines      88.16%
```

To reach 88% branches with the current denominator, we need `7354 / 8356` covered branch arms, or `1027` more covered branch arms. Expect the denominator to move slightly as tests import more files.

## File Structure

- Modify: `coverage/ratchet.json` — raise branch/statements/functions/lines thresholds after each full green run.
- Modify: `src/lib/webhooks/givebutter.test.ts` or create it if missing — webhook branch coverage for `src/lib/webhooks/givebutter.ts`.
- Modify: `src/app/(portal)/admin/applications/actions.test.ts` — admin application state, conflict, update, email, and error branches.
- Modify: `src/app/(portal)/member/onboarding/actions.test.ts` — onboarding save/submit/upload/account branches.
- Modify: `src/app/(portal)/member/onboarding/shelter-wizard.test.tsx` — wizard UI branches.
- Modify: `src/app/(portal)/admin/email/actions.test.ts` — email list/filter/send/template branches.
- Modify: `src/app/(portal)/member/profile/profile-form.test.tsx` — profile form validation and conditional UI branches.
- Modify: `src/lib/queries/admin-dashboard-feed.test.ts` — feed grouping/error/fallback branches.
- Modify: `src/components/member/directory-profile-card.test.tsx` — conditional profile display branches.
- Modify: focused route/component tests from the top gap report when a slice is smaller than expected.

## Working Rules

- Run a focused test after each test slice:

```bash
pnpm test -- '<test file>' --reporter=verbose
```

- Run Biome on every edited test file:

```bash
npx biome check '<test file>'
```

- Run full coverage before raising ratchet or committing:

```bash
pnpm test:coverage:ratchet
```

- Update the ratchet only after a full green run:

```json
{
  "global": {
    "statements": 86.39,
    "branches": 75.71,
    "functions": 87.24,
    "lines": 88.16
  },
  "updatedAt": "2026-04-28",
  "source": "WAFW-340 branch coverage slice"
}
```

- Stage ratchet forcibly because `coverage/` is usually ignored:

```bash
git add -f coverage/ratchet.json
```

---

### Task 1: Commit Current Green Branch-Coverage Slice

**Files:**
- Modify: `src/app/(portal)/admin/bookkeeping/exports/sheets-unified-export.test.ts`
- Modify: `src/app/api/member/shelter/route.test.ts`
- Modify: `src/lib/email/retry-registry.test.ts`
- Modify: `src/lib/email/templates/templates-smoke.test.tsx`
- Modify: `src/app/(portal)/admin/shifts/actions.test.ts`
- Modify: `src/app/(portal)/admin/members/import-actions.test.ts`
- Modify: `coverage/ratchet.json`

- [ ] **Step 1: Run focused tests for the current dirty slice**

```bash
pnpm test -- 'src/app/(portal)/admin/members/import-actions.test.ts' 'src/app/(portal)/admin/shifts/actions.test.ts' 'src/app/api/member/shelter/route.test.ts' 'src/lib/email/templates/templates-smoke.test.tsx' 'src/lib/email/retry-registry.test.ts' 'src/app/(portal)/admin/bookkeeping/exports/sheets-unified-export.test.ts' --reporter=verbose
```

Expected: all listed test files pass.

- [ ] **Step 2: Run Biome on edited files**

```bash
npx biome check 'src/app/(portal)/admin/members/import-actions.test.ts' 'src/app/(portal)/admin/shifts/actions.test.ts' 'src/app/api/member/shelter/route.test.ts' 'src/lib/email/templates/templates-smoke.test.tsx' 'src/lib/email/retry-registry.test.ts' 'src/app/(portal)/admin/bookkeeping/exports/sheets-unified-export.test.ts'
```

Expected: no diagnostics.

- [ ] **Step 3: Run full coverage**

```bash
pnpm test:coverage:ratchet
```

Expected: `Branches` is at least `75.71%`.

- [ ] **Step 4: Raise the ratchet**

Edit `coverage/ratchet.json` to:

```json
{
  "global": {
    "statements": 86.39,
    "branches": 75.71,
    "functions": 87.24,
    "lines": 88.16
  },
  "updatedAt": "2026-04-28",
  "source": "WAFW-340 branch coverage slice through member import and shifts actions"
}
```

- [ ] **Step 5: Commit**

```bash
git add 'src/app/(portal)/admin/bookkeeping/exports/sheets-unified-export.test.ts' 'src/app/api/member/shelter/route.test.ts' 'src/lib/email/retry-registry.test.ts' 'src/lib/email/templates/templates-smoke.test.tsx' 'src/app/(portal)/admin/shifts/actions.test.ts' 'src/app/(portal)/admin/members/import-actions.test.ts'
git add -f coverage/ratchet.json
git commit -m "test: raise WAFW-340 branch coverage"
```

---

### Task 2: Cover Givebutter Webhook Branches

**Files:**
- Test: `src/lib/webhooks/givebutter.test.ts`
- Source under test: `src/lib/webhooks/givebutter.ts`

- [ ] **Step 1: Generate missing branch line report**

```bash
node - <<'NODE'
const data=require('./coverage/coverage-final.json');
const target='src/lib/webhooks/givebutter.ts';
const key=Object.keys(data).find((k)=>k.endsWith(target));
const c=data[key];
for (const [id, counts] of Object.entries(c.b||{})) {
  const map=c.branchMap[id];
  const loc=map?.locations?.[0] || map?.loc || map?.locations?.find(Boolean);
  const missing=counts.map((n,i)=>n===0?i:null).filter((i)=>i!==null);
  if (missing.length) console.log(`line ${loc?.start?.line} ${map?.type} counts=${JSON.stringify(counts)}`);
}
NODE
```

Expected: confirm the highest missing clusters before editing tests.

- [ ] **Step 2: Add tests for ignored/invalid payload branches**

Add cases shaped like this to `src/lib/webhooks/givebutter.test.ts`, using the existing test helpers in that file:

```ts
it("ignores unsupported Givebutter event types", async () => {
  const result = await handleGivebutterWebhook({
    event: "unknown.event",
    data: { id: "event-1" },
  });

  expect(result).toEqual({ processed: false, reason: "Unsupported event type" });
});

it("returns validation errors for malformed campaign data", async () => {
  const result = await handleGivebutterWebhook({
    event: "transaction.succeeded",
    data: { id: "tx-1", campaign: null },
  });

  expect(result.processed).toBe(false);
  expect(result.reason).toContain("campaign");
});
```

Use the actual exported function names from `givebutter.ts`; if they differ, keep the assertions and payload intent the same.

- [ ] **Step 3: Add tests for transaction matching branches**

Cover: no matching member, matching by email, matching by external ID, duplicate transaction, service-client query failure, and amount/status fallbacks.

```ts
it("matches a transaction to an existing member by donor email", async () => {
  mockProfilesQuery.mockResolvedValueOnce({ data: [{ id: "member-1", email: "donor@example.com" }], error: null });
  mockTransactionsInsert.mockResolvedValueOnce({ data: { id: "payment-1" }, error: null });

  const result = await handleGivebutterWebhook(makeTransactionEvent({ email: "donor@example.com", amount: 12345 }));

  expect(result.processed).toBe(true);
  expect(mockTransactionsInsert).toHaveBeenCalledWith(expect.objectContaining({
    member_id: "member-1",
    amount_cents: 12345,
  }));
});
```

- [ ] **Step 4: Verify and commit**

```bash
pnpm test -- 'src/lib/webhooks/givebutter.test.ts' --reporter=verbose
npx biome check 'src/lib/webhooks/givebutter.test.ts'
pnpm test:coverage:ratchet
git add 'src/lib/webhooks/givebutter.test.ts'
git add -f coverage/ratchet.json
git commit -m "test: cover Givebutter webhook branches"
```

Expected branch gain: 50-90 branch arms.

---

### Task 3: Cover Admin Applications Server Actions

**Files:**
- Test: `src/app/(portal)/admin/applications/actions.test.ts`
- Source under test: `src/app/(portal)/admin/applications/actions.ts`

- [ ] **Step 1: Add action error branch tests**

Add tests for missing application, non-admin caller, duplicate membership conflicts, Supabase update failure, email send failure, and nullable applicant fields.

```ts
it("returns not found when approving a missing application", async () => {
  mockApplicationLookup.mockResolvedValueOnce({ data: null, error: { code: "PGRST116", message: "No rows" } });

  const result = await approveApplication("application-404");

  expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
});

it("rolls back approval state when welcome email send fails", async () => {
  mockApplicationLookup.mockResolvedValueOnce({ data: makeApplication({ email: "new@example.com" }), error: null });
  mockProfileUpdate.mockResolvedValueOnce({ error: null });
  mockSendEmail.mockResolvedValueOnce({ success: false, error: "email failed" });
  mockRollbackUpdate.mockResolvedValueOnce({ error: null });

  const result = await approveApplication("application-1");

  expect(result).toMatchObject({ success: false });
  expect(mockRollbackUpdate).toHaveBeenCalled();
});
```

- [ ] **Step 2: Add status transition branch tests**

Cover approve, reject, waitlist, notes-only update, applicant message, and invalid transition conflict branches.

- [ ] **Step 3: Verify and commit**

```bash
pnpm test -- 'src/app/(portal)/admin/applications/actions.test.ts' --reporter=verbose
npx biome check 'src/app/(portal)/admin/applications/actions.test.ts'
pnpm test:coverage:ratchet
git add 'src/app/(portal)/admin/applications/actions.test.ts'
git add -f coverage/ratchet.json
git commit -m "test: cover admin application action branches"
```

Expected branch gain: 35-60 branch arms.

---

### Task 4: Cover Member Onboarding Actions

**Files:**
- Test: `src/app/(portal)/member/onboarding/actions.test.ts`
- Source under test: `src/app/(portal)/member/onboarding/actions.ts`

- [ ] **Step 1: Add save and submit branch tests**

Cover: unauthenticated user, missing profile, existing camp-year row, no existing camp-year row, invalid date payload, null optional fields, emergency contact fallback, and Supabase write failure.

```ts
it("creates a camp-year row when onboarding is saved for the first time", async () => {
  mockCampYearLookup.mockResolvedValueOnce({ data: null, error: { code: "PGRST116", message: "No rows" } });
  mockCampYearInsert.mockResolvedValueOnce({ error: null });

  const result = await saveOnboardingStep({ arrival_date: "2026-08-24", departure_date: "2026-09-02" });

  expect(result.success).toBe(true);
  expect(mockCampYearInsert).toHaveBeenCalledWith(expect.objectContaining({
    arrival_date: "2026-08-24",
    departure_date: "2026-09-02",
  }));
});
```

- [ ] **Step 2: Add upload/document/account branch tests**

Cover: empty file, unsupported file type, storage upload failure, signed URL failure, profile update failure, and success with optional values omitted.

- [ ] **Step 3: Verify and commit**

```bash
pnpm test -- 'src/app/(portal)/member/onboarding/actions.test.ts' --reporter=verbose
npx biome check 'src/app/(portal)/member/onboarding/actions.test.ts'
pnpm test:coverage:ratchet
git add 'src/app/(portal)/member/onboarding/actions.test.ts'
git add -f coverage/ratchet.json
git commit -m "test: cover member onboarding action branches"
```

Expected branch gain: 40-65 branch arms.

---

### Task 5: Cover Admin Email Actions And Reminder Logic

**Files:**
- Test: `src/app/(portal)/admin/email/actions.test.ts`
- Test: `src/lib/email/send-reminders.test.ts`
- Source under test: `src/app/(portal)/admin/email/actions.ts`
- Source under test: `src/lib/email/send-reminders.ts`

- [ ] **Step 1: Add admin email action branch tests**

Cover: empty recipient set, invalid template, missing profile email, send failure, query failure, pagination/filter defaults, and success with attachments omitted.

- [ ] **Step 2: Add reminder branch tests**

Cover: no eligible members, already reminded, due-date windows, missing email, send failure, and database update failure.

```ts
it("skips members without an email while sending reminders", async () => {
  mockEligibleMembers.mockResolvedValueOnce([{ id: "member-1", email: null, first_name: "NoEmail" }]);

  const result = await sendDocumentReminders();

  expect(result.skipped).toBe(1);
  expect(sendEmail).not.toHaveBeenCalled();
});
```

- [ ] **Step 3: Verify and commit**

```bash
pnpm test -- 'src/app/(portal)/admin/email/actions.test.ts' 'src/lib/email/send-reminders.test.ts' --reporter=verbose
npx biome check 'src/app/(portal)/admin/email/actions.test.ts' 'src/lib/email/send-reminders.test.ts'
pnpm test:coverage:ratchet
git add 'src/app/(portal)/admin/email/actions.test.ts' 'src/lib/email/send-reminders.test.ts'
git add -f coverage/ratchet.json
git commit -m "test: cover email action and reminder branches"
```

Expected branch gain: 45-75 branch arms.

---

### Task 6: Cover High-Branch UI Components

**Files:**
- Test: `src/app/(portal)/member/onboarding/shelter-wizard.test.tsx`
- Test: `src/app/(portal)/member/profile/profile-form.test.tsx`
- Test: `src/components/member/directory-profile-card.test.tsx`
- Test: `src/components/documents/sign-dialog.test.tsx`

- [ ] **Step 1: Add shelter wizard conditional rendering tests**

Cover: loading state, no shelters, existing assignment, join request pending, RV/tent copy, capacity full, and validation messages.

- [ ] **Step 2: Add profile form branch tests**

Cover: optional phone/playa fields, invalid date ranges, dirty-state submit enablement, avatar present/absent, and action failure messages.

- [ ] **Step 3: Add directory card and sign dialog branch tests**

Cover: missing avatar, missing playa name, travel dates absent, dietary restrictions absent/present, signature upload failure, typed signature path, checkbox gating, and close/cancel paths.

```ts
it("renders compact fallback details when optional directory fields are absent", () => {
  render(<DirectoryProfileCard profile={{ name: "Taylor", playa_name: null, avatar_url: null, dietary_restrictions: null }} />);

  expect(screen.getByText("Taylor")).toBeInTheDocument();
  expect(screen.queryByText(/Dietary/)).not.toBeInTheDocument();
});
```

- [ ] **Step 4: Verify and commit**

```bash
pnpm test -- 'src/app/(portal)/member/onboarding/shelter-wizard.test.tsx' 'src/app/(portal)/member/profile/profile-form.test.tsx' 'src/components/member/directory-profile-card.test.tsx' 'src/components/documents/sign-dialog.test.tsx' --reporter=verbose
npx biome check 'src/app/(portal)/member/onboarding/shelter-wizard.test.tsx' 'src/app/(portal)/member/profile/profile-form.test.tsx' 'src/components/member/directory-profile-card.test.tsx' 'src/components/documents/sign-dialog.test.tsx'
pnpm test:coverage:ratchet
git add 'src/app/(portal)/member/onboarding/shelter-wizard.test.tsx' 'src/app/(portal)/member/profile/profile-form.test.tsx' 'src/components/member/directory-profile-card.test.tsx' 'src/components/documents/sign-dialog.test.tsx'
git add -f coverage/ratchet.json
git commit -m "test: cover member UI branch states"
```

Expected branch gain: 70-120 branch arms.

---

### Task 7: Cover Remaining Query, Route, And Data Table Gaps

**Files:**
- Test: `src/lib/queries/admin-dashboard-feed.test.ts`
- Test: `src/app/api/admin/bikes/route.test.ts`
- Test: `src/app/api/admin/bikes/[id]/route.test.ts`
- Test: `src/app/api/member/bikes/route.test.ts`
- Test: `src/components/data-table/data-table.test.tsx`
- Test: `src/components/data-table/data-table-column-header.test.tsx`
- Test: `src/components/data-table/data-table-pagination.test.tsx`

- [ ] **Step 1: Add admin dashboard feed branches**

Cover: empty feed sections, each feed item type, missing related rows, query error, unknown event type, and sort tie fallback.

- [ ] **Step 2: Add bike route branches**

Cover: invalid JSON, invalid params, unauthorized member, not found, database read/write errors, and success with optional fields omitted.

- [ ] **Step 3: Add data-table branch tests**

Cover: no rows, pagination disabled/enabled, sorting toggle states, hidden columns, row click absent/present, and drag disabled/enabled.

- [ ] **Step 4: Verify and commit**

```bash
pnpm test -- 'src/lib/queries/admin-dashboard-feed.test.ts' 'src/app/api/admin/bikes/route.test.ts' 'src/app/api/admin/bikes/[id]/route.test.ts' 'src/app/api/member/bikes/route.test.ts' 'src/components/data-table/data-table.test.tsx' 'src/components/data-table/data-table-column-header.test.tsx' 'src/components/data-table/data-table-pagination.test.tsx' --reporter=verbose
npx biome check 'src/lib/queries/admin-dashboard-feed.test.ts' 'src/app/api/admin/bikes/route.test.ts' 'src/app/api/admin/bikes/[id]/route.test.ts' 'src/app/api/member/bikes/route.test.ts' 'src/components/data-table/data-table.test.tsx' 'src/components/data-table/data-table-column-header.test.tsx' 'src/components/data-table/data-table-pagination.test.tsx'
pnpm test:coverage:ratchet
git add 'src/lib/queries/admin-dashboard-feed.test.ts' 'src/app/api/admin/bikes/route.test.ts' 'src/app/api/admin/bikes/[id]/route.test.ts' 'src/app/api/member/bikes/route.test.ts' 'src/components/data-table/data-table.test.tsx' 'src/components/data-table/data-table-column-header.test.tsx' 'src/components/data-table/data-table-pagination.test.tsx'
git add -f coverage/ratchet.json
git commit -m "test: cover query route and table branches"
```

Expected branch gain: 80-130 branch arms.

---

### Task 8: Repeat Coverage Loop Until 88%

**Files:**
- Modify: next highest files from the latest gap report.
- Modify: `coverage/ratchet.json`.

- [ ] **Step 1: Regenerate the branch gap report**

```bash
node - <<'NODE'
const data=require('./coverage/coverage-final.json');
function pct(c,t){return t?Math.floor((c/t)*10000)/100:100}
let covered=0,total=0;
const rows=Object.entries(data).map(([file,c])=>{
  const branches=Object.values(c.b||{}).flat();
  const cov=branches.filter((n)=>n>0).length;
  covered+=cov; total+=branches.length;
  return {file:file.replace(process.cwd()+'/', ''), missing:branches.length-cov, covered:cov, total:branches.length, branches:pct(cov,branches.length)};
}).filter((r)=>r.missing>10).sort((a,b)=>b.missing-a.missing).slice(0,45);
console.log('branch total', pct(covered,total), `${covered}/${total}`, 'needed for 88%', Math.ceil(total*.88)-covered);
console.table(rows);
NODE
```

- [ ] **Step 2: Pick the highest file with stable mocks**

Prefer files that can be exercised by public functions and existing mock patterns. Defer production-hard files such as PDF generation or browser-specific UI if route/server-action tests can gain more branch arms faster.

- [ ] **Step 3: Add 5-12 focused branch tests**

Each test should cover one explicit branch family: empty input, null optional value, non-admin/auth failure, Supabase error, conflict/not-found, success with fallback values, and send/notification failure.

- [ ] **Step 4: Verify and ratchet**

```bash
pnpm test -- '<edited-test-file>' --reporter=verbose
npx biome check '<edited-test-file>'
pnpm test:coverage:ratchet
```

- [ ] **Step 5: Stop only when global branch coverage is at least 88%**

```text
Branches >= 88.00%
```

Then update `coverage/ratchet.json` to the actual final coverage values and commit:

```bash
git add '<edited-test-files>'
git add -f coverage/ratchet.json
git commit -m "test: reach WAFW-340 88 percent branch coverage"
```

## Self-Review

Spec coverage: The plan covers the WAFW-340 branch target, ratchet updates, verification commands, and the current largest uncovered files. The plan intentionally omits E2E because this target is branch coverage in unit/integration tests and E2E will be slower per branch arm.

Placeholder scan: No `TBD`, `TODO`, or unspecified commands are required to execute the plan. Where exact assertions depend on existing function exports, the expected branch and behavior are specified before editing.

Type consistency: File paths match current repository paths. Commands use `pnpm test`, `pnpm test:coverage:ratchet`, and `npx biome check` per project instructions.
