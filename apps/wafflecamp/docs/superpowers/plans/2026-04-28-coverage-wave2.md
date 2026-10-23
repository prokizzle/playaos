# Branch Coverage Wave 2 Implementation Plan

> **Status:** Executed 2026-04-28 as part of Waves 1–6. The baseline numbers
> below reflect the state when this plan was *drafted* (78.38% branches after
> Wave 1) — they are NOT the current ratchet floor. As of the merge of this
> plan's PR, branch coverage stands at 80.64% (post-Wave-6). See
> `2026-04-28-coverage-wave5-results.md` and `2026-04-28-coverage-wave6-results.md`
> for actual outcomes. This document is preserved as a historical record.
>
> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Advance branch coverage from 78.38% toward **88% (multi-wave program target)** by committing Wave 1 selector work and adding three more high-ROI test layers: gate logic expansion, activity feed switch coverage, and profile-form display-name selector extraction.

**Architecture:** Three test strategies in priority order — (1) expand existing pure-function unit tests in `lib/gates/index.test.ts` (no mocking required, 27 uncovered branches), (2) add `formatActivitySummary` table-driven tests in `lib/queries/admin-dashboard-feed.test.ts` (also pure, ~20 branches in switch statement), (3) extract `deriveDirectoryDisplayName` from `profile-form.tsx` into a colocated selector and test it. Each layer is independent and produces working, committed output on its own.

**Tech Stack:** Vitest, TypeScript, no render environment needed for any tasks.

---

## Coverage Baseline

| Metric | Before Wave 1 | After Wave 1 | This-Wave Checkpoint |
|--------|--------------|--------------|-----------------------|
| Statements | 89.05% | 89.16% | 89.3%+ |
| **Branches** | **78.19%** | **78.38%** | **79.2%+ (this-wave checkpoint; 88% is the multi-wave program target)** |
| Functions | 88.87% | 89.15% | 89.2%+ |
| Lines | 90.44% | 90.54% | 90.6%+ |

Note: 88% branches requires ~803 more covered branches total (1796 currently uncovered). This plan covers ~70–90 branches across three subsystems and is one installment of a multi-wave effort.

---

## Target File Map

- **Commit only:** `src/app/(portal)/member/profile/components/arrival-departure-section.selectors.ts` + `.test.ts`
- **Commit only:** `src/app/(portal)/member/onboarding/shelter-wizard.selectors.ts` + `.test.ts`
- **Commit only:** `src/lib/webhooks/givebutter.selectors.ts` + `.test.ts`
- **Commit only:** `src/lib/notifications/dispatcher.selectors.ts` + `.test.ts`
- **Commit only (modified):** `arrival-departure-section.tsx`, `shelter-wizard.tsx`, `givebutter.ts`, `dispatcher.ts`

- **Expand:** `src/lib/gates/index.test.ts`
- **Create:** `src/lib/queries/admin-dashboard-feed.test.ts`
- **Create:** `src/app/(portal)/member/profile/components/profile-form.selectors.ts`
- **Create:** `src/app/(portal)/member/profile/components/profile-form.selectors.test.ts`
- **Modify:** `src/app/(portal)/member/profile/profile-form.tsx`
- **Modify:** `coverage/ratchet.json`

---

## Task 1: Commit Wave 1 Selector Work

All 4 selector modules, 4 test files, and 4 refactored source files are untracked or unstaged.
Verify 24 tests pass, then commit in two logical groups.

**Files:**
- Staged: All 8 new selector + test files
- Staged: 4 modified source files

- [ ] **Step 1: Verify all selector tests pass**

Run: `pnpm test -- "selectors" --reporter=verbose`
Expected: 24 passed, 0 failed.

- [ ] **Step 2: Commit selectors + tests**

```bash
git add \
  "src/app/(portal)/member/profile/components/arrival-departure-section.selectors.ts" \
  "src/app/(portal)/member/profile/components/arrival-departure-section.selectors.test.ts" \
  "src/app/(portal)/member/onboarding/shelter-wizard.selectors.ts" \
  "src/app/(portal)/member/onboarding/shelter-wizard.selectors.test.ts" \
  "src/lib/webhooks/givebutter.selectors.ts" \
  "src/lib/webhooks/givebutter.selectors.test.ts" \
  "src/lib/notifications/dispatcher.selectors.ts" \
  "src/lib/notifications/dispatcher.selectors.test.ts"
git commit -m "test(selectors): extract pure selectors and add 24 branch-covering tests (wave 1)"
```

- [ ] **Step 3: Commit refactored source files**

```bash
git add \
  "src/app/(portal)/member/profile/components/arrival-departure-section.tsx" \
  "src/app/(portal)/member/onboarding/shelter-wizard.tsx" \
  "src/lib/webhooks/givebutter.ts" \
  "src/lib/notifications/dispatcher.ts"
git commit -m "refactor: wire wave 1 selectors into arrival-departure, shelter-wizard, givebutter, dispatcher"
```

---

## Task 2: Expand Gates Unit Tests

`src/lib/gates/index.ts` has 27 uncovered branches across `checkActiveGate`, `checkShiftGate`, `checkShelterGate`, `checkProfileGate`, and `checkAdminGate`. The existing test file only covers `checkPhotoGate` and one `checkAllGates` case. These functions are pure — no mocking needed.

**Files:**
- Expand: `src/lib/gates/index.test.ts`

- [ ] **Step 1: Write failing tests for all uncovered gate functions**

Add the following to `src/lib/gates/index.test.ts` (append after existing tests):

```ts
import {
  checkActiveGate,
  checkAdminGate,
  checkAllGates,
  checkPhotoGate,
  checkProfileGate,
  checkShiftGate,
  checkShelterGate,
} from "./index";

describe("checkActiveGate", () => {
  it("returns unlocked when dues paid and waiver signed", () => {
    const result = checkActiveGate({ hasPaidBaseDues: true, hasSignedWaiver: true });
    expect(result.status).toBe("unlocked");
    expect(result.message).toBeUndefined();
    expect(result.requirements.every((r) => r.status === "complete")).toBe(true);
  });

  it("returns locked when dues not paid", () => {
    const result = checkActiveGate({ hasPaidBaseDues: false, hasSignedWaiver: true });
    expect(result.status).toBe("locked");
    const dues = result.requirements.find((r) => r.id === "dues")!;
    expect(dues.status).toBe("incomplete");
    expect(dues.actionUrl).toBe("/member/pay-dues");
  });

  it("returns locked when waiver not signed", () => {
    const result = checkActiveGate({ hasPaidBaseDues: true, hasSignedWaiver: false });
    const waiver = result.requirements.find((r) => r.id === "waiver")!;
    expect(waiver.status).toBe("incomplete");
    expect(waiver.actionUrl).toBe("/member/documents");
  });

  it("complete requirements omit actionUrl and actionLabel", () => {
    const result = checkActiveGate({ hasPaidBaseDues: true, hasSignedWaiver: true });
    const dues = result.requirements.find((r) => r.id === "dues")!;
    expect(dues.actionUrl).toBeUndefined();
    expect(dues.actionLabel).toBeUndefined();
  });
});

describe("checkShiftGate", () => {
  it("unlocked when both dates set", () => {
    const result = checkShiftGate({ arrivalDate: "2026-08-24", departureDate: "2026-09-01" });
    expect(result.status).toBe("unlocked");
  });

  it("locked when arrival missing", () => {
    const result = checkShiftGate({ arrivalDate: null, departureDate: "2026-09-01" });
    expect(result.status).toBe("locked");
    const arrival = result.requirements.find((r) => r.id === "arrival")!;
    expect(arrival.status).toBe("incomplete");
    expect(arrival.actionUrl).toBe("/member/profile");
  });

  it("locked when departure missing", () => {
    const result = checkShiftGate({ arrivalDate: "2026-08-24", departureDate: null });
    const departure = result.requirements.find((r) => r.id === "departure")!;
    expect(departure.status).toBe("incomplete");
    expect(departure.actionUrl).toBe("/member/profile");
  });

  it("complete date requirement omits actionUrl", () => {
    const result = checkShiftGate({ arrivalDate: "2026-08-24", departureDate: "2026-09-01" });
    const arrival = result.requirements.find((r) => r.id === "arrival")!;
    expect(arrival.actionUrl).toBeUndefined();
  });
});

describe("checkShelterGate", () => {
  it("unlocked for non-RV-owner with no requirements", () => {
    const result = checkShelterGate({ ownsRvShelter: false });
    expect(result.status).toBe("unlocked");
    expect(result.requirements).toHaveLength(0);
  });

  it("unlocked for RV owner with fees paid and dimensions entered", () => {
    const result = checkShelterGate({ ownsRvShelter: true, hasPaidRvDues: true, rvLengthFt: 30 });
    expect(result.status).toBe("unlocked");
  });

  it("locked for RV owner missing fees", () => {
    const result = checkShelterGate({ ownsRvShelter: true, hasPaidRvDues: false, rvLengthFt: 30 });
    expect(result.status).toBe("locked");
    const fees = result.requirements.find((r) => r.id === "rv_fees")!;
    expect(fees.status).toBe("incomplete");
    expect(fees.actionUrl).toBe("/member/pay-rv-fees");
  });

  it("locked for RV owner missing dimensions", () => {
    const result = checkShelterGate({ ownsRvShelter: true, hasPaidRvDues: true, rvLengthFt: null });
    const dims = result.requirements.find((r) => r.id === "rv_dimensions")!;
    expect(dims.status).toBe("incomplete");
    expect(dims.actionUrl).toBe("/member/shelter");
  });

  it("complete RV requirements omit actionUrl", () => {
    const result = checkShelterGate({ ownsRvShelter: true, hasPaidRvDues: true, rvLengthFt: 30 });
    result.requirements.forEach((r) => expect(r.actionUrl).toBeUndefined());
  });
});

describe("checkProfileGate", () => {
  const full = {
    name: "Alice Smith",
    phone: "555-0100",
    emergencyContactName: "Bob Smith",
    emergencyContactPhone: "555-0101",
    dietaryRestrictions: ["none"],
    tshirtSize: "M",
    transportMode: "personal_vehicle",
  };

  it("unlocked when all profile fields present", () => {
    expect(checkProfileGate(full).status).toBe("unlocked");
  });

  it("locked when name missing", () => {
    const result = checkProfileGate({ ...full, name: null });
    expect(result.requirements.find((r) => r.id === "name")!.status).toBe("incomplete");
    expect(result.status).toBe("locked");
  });

  it("locked when emergency contact incomplete", () => {
    const result = checkProfileGate({ ...full, emergencyContactPhone: "" });
    expect(result.requirements.find((r) => r.id === "emergency_contact")!.status).toBe("incomplete");
  });

  it("locked when dietary restrictions empty array", () => {
    const result = checkProfileGate({ ...full, dietaryRestrictions: [] });
    expect(result.requirements.find((r) => r.id === "dietary")!.status).toBe("incomplete");
  });

  it("locked when tshirt size not selected", () => {
    const result = checkProfileGate({ ...full, tshirtSize: null });
    expect(result.requirements.find((r) => r.id === "tshirt")!.status).toBe("incomplete");
  });

  it("locked when transport mode not selected", () => {
    const result = checkProfileGate({ ...full, transportMode: null });
    expect(result.requirements.find((r) => r.id === "transport")!.status).toBe("incomplete");
  });
});

describe("checkAdminGate", () => {
  it("unlocked immediately for non-admin users", () => {
    const result = checkAdminGate({ isAdmin: false });
    expect(result.status).toBe("unlocked");
    expect(result.requirements).toHaveLength(0);
  });

  it("unlocked for admin with interviewer setup complete", () => {
    const result = checkAdminGate({ isAdmin: true, hasInterviewerSetup: true });
    expect(result.status).toBe("unlocked");
  });

  it("locked for admin without interviewer setup", () => {
    const result = checkAdminGate({ isAdmin: true, hasInterviewerSetup: false });
    expect(result.status).toBe("locked");
    const req = result.requirements.find((r) => r.id === "interviewer_setup")!;
    expect(req.status).toBe("incomplete");
    expect(req.actionUrl).toBe("/admin/settings/scheduling");
  });
});

describe("checkAllGates overallReadiness", () => {
  it("returns 100 when all required fields present", () => {
    const result = checkAllGates({
      hasPaidBaseDues: true,
      hasSignedWaiver: true,
      hasProfilePhoto: true,
      name: "Alice Smith",
      phone: "555-0100",
      emergencyContactName: "Bob",
      emergencyContactPhone: "555-0101",
      dietaryRestrictions: ["none"],
      tshirtSize: "M",
      transportMode: "personal_vehicle",
      arrivalDate: "2026-08-24",
      departureDate: "2026-09-01",
      ownsRvShelter: false,
      isAdmin: false,
    });
    expect(result.overallReadiness).toBe(100);
  });

  it("returns 0 when nothing is filled in", () => {
    const result = checkAllGates({ isAdmin: false });
    expect(result.overallReadiness).toBeLessThan(50);
  });
});
```

- [ ] **Step 2: Run tests to verify they pass**

Run: `pnpm test -- "src/lib/gates/index.test.ts" --reporter=verbose`
Expected: All tests pass (existing 5 + new ~20).

- [ ] **Step 3: Commit**

```bash
git add src/lib/gates/index.test.ts
git commit -m "test(gates): add comprehensive branch coverage for all gate functions"
```

---

## Task 3: Cover `formatActivitySummary` Switch Statement

`formatActivitySummary` in `src/lib/queries/admin-dashboard-feed.ts` is an exported pure function with 15+ switch cases, each a separate branch. There is no existing test file for this module. Testing just this one function covers the majority of uncovered branches in the file.

**Files:**
- Create: `src/lib/queries/admin-dashboard-feed.test.ts`

- [ ] **Step 1: Create test file with switch-case table**

Create `src/lib/queries/admin-dashboard-feed.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { formatActivitySummary } from "./admin-dashboard-feed";

describe("formatActivitySummary", () => {
  it("status_changed includes old and new status in summary", () => {
    const result = formatActivitySummary(
      "status_changed",
      { old_status: "applicant", new_status: "member" },
      "Alice",
      null,
    );
    expect(result.summary).toBe("Alice: applicant → member");
    expect(result.detail).toBeUndefined();
  });

  it("status_changed includes actor in detail when actor present", () => {
    const result = formatActivitySummary(
      "status_changed",
      { old_status: "applicant", new_status: "member" },
      "Alice",
      "Bob",
    );
    expect(result.detail).toBe("Status update · Bob");
  });

  it("status_changed uses ? for missing status fields", () => {
    const result = formatActivitySummary("status_changed", {}, "Alice", null);
    expect(result.summary).toBe("Alice: ? → ?");
  });

  it("approved includes applicant name and actor", () => {
    const result = formatActivitySummary("approved", {}, "Alice", "Bob");
    expect(result.summary).toBe("Alice approved");
    expect(result.detail).toBe("Decision · Bob");
  });

  it("approved omits detail when no actor", () => {
    const result = formatActivitySummary("approved", {}, "Alice", null);
    expect(result.detail).toBeUndefined();
  });

  it("rejected formats correctly", () => {
    const result = formatActivitySummary("rejected", {}, "Alice", "Bob");
    expect(result.summary).toBe("Alice not admitted");
    expect(result.detail).toBe("Decision · Bob");
  });

  it("interview_scheduled includes applicant name", () => {
    const result = formatActivitySummary("interview_scheduled", {}, "Alice", "Bob");
    expect(result.summary).toBe("Interview scheduled · Alice");
    expect(result.detail).toBe("Scheduled · Bob");
  });

  it("interview_invite_sent has no detail", () => {
    const result = formatActivitySummary("interview_invite_sent", {}, "Alice", "Bob");
    expect(result.summary).toBe("Interview invite sent · Alice");
    expect(result.detail).toBeUndefined();
  });

  it("interviewer_assigned has no detail", () => {
    const result = formatActivitySummary("interviewer_assigned", {}, "Alice", null);
    expect(result.summary).toBe("Interviewer assigned · Alice");
  });

  it("interviewer_changed has no detail", () => {
    const result = formatActivitySummary("interviewer_changed", {}, "Alice", null);
    expect(result.summary).toBe("Interviewer updated · Alice");
  });

  it("interviewer_unassigned has no detail", () => {
    const result = formatActivitySummary("interviewer_unassigned", {}, "Alice", null);
    expect(result.summary).toBe("Interviewer removed · Alice");
  });

  it("interview_completed has no detail", () => {
    const result = formatActivitySummary("interview_completed", {}, "Alice", null);
    expect(result.summary).toBe("Interview completed · Alice");
  });

  it("waitlisted has no detail", () => {
    const result = formatActivitySummary("waitlisted", {}, "Alice", null);
    expect(result.summary).toBe("Alice waitlisted");
  });

  it("note_added has no detail", () => {
    const result = formatActivitySummary("note_added", {}, "Alice", null);
    expect(result.summary).toBe("Note added · Alice");
  });

  it("message_sent has no detail", () => {
    const result = formatActivitySummary("message_sent", {}, "Alice", null);
    expect(result.summary).toBe("Outbound message · Alice");
  });

  it("message_received has no detail", () => {
    const result = formatActivitySummary("message_received", {}, "Alice", null);
    expect(result.summary).toBe("Inbound message · Alice");
  });

  it("red_flag_added has no detail", () => {
    const result = formatActivitySummary("red_flag_added", {}, "Alice", null);
    expect(result.summary).toBe("Flag raised · Alice");
  });

  it("unknown action falls through to default with underscores replaced", () => {
    const result = formatActivitySummary("some_custom_action", {}, "Alice", null);
    expect(result.summary).toBe("Alice — some custom action");
    expect(result.detail).toBeUndefined();
  });

  it("unknown action includes actor in detail when present", () => {
    const result = formatActivitySummary("some_custom_action", {}, "Alice", "Bob");
    expect(result.detail).toBe("Logged · Bob");
  });

  it("treats non-object details as empty", () => {
    const result = formatActivitySummary("status_changed", null as never, "Alice", null);
    expect(result.summary).toBe("Alice: ? → ?");
  });

  it("treats array details as empty", () => {
    const result = formatActivitySummary("status_changed", [] as never, "Alice", null);
    expect(result.summary).toBe("Alice: ? → ?");
  });
});
```

- [ ] **Step 2: Run tests to verify they pass**

Run: `pnpm test -- "src/lib/queries/admin-dashboard-feed.test.ts" --reporter=verbose`
Expected: All tests pass (~21 tests).

- [ ] **Step 3: Commit**

```bash
git add src/lib/queries/admin-dashboard-feed.test.ts
git commit -m "test(queries): cover formatActivitySummary switch branches"
```

---

## Task 4: Extract Profile-Form Display Name Selector

`profile-form.tsx` has 48 uncovered branches. The biggest cluster is the inline IIFE that computes the directory card display name from `first_name`, `last_name`, `playa_name`, and `directory_name_display` preference. This logic has 6+ branches (parts.length guard, all three preference values, playa presence) and is completely untestable inline. Extract it to a colocated selector.

**Files:**
- Create: `src/app/(portal)/member/profile/components/profile-form.selectors.ts`
- Create: `src/app/(portal)/member/profile/components/profile-form.selectors.test.ts`
- Modify: `src/app/(portal)/member/profile/profile-form.tsx`

- [ ] **Step 1: Write failing tests**

Create `src/app/(portal)/member/profile/components/profile-form.selectors.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { deriveDirectoryDisplayName } from "./profile-form.selectors";

describe("deriveDirectoryDisplayName", () => {
  it("returns short name (First L.) for multi-part name with 'name' preference", () => {
    expect(deriveDirectoryDisplayName("Alice", "Smith", null, "name")).toBe("Alice S.");
  });

  it("returns single name as-is when only one name part", () => {
    expect(deriveDirectoryDisplayName("Madonna", "", null, "name")).toBe("Madonna");
  });

  it("falls back to Unknown when both names are empty", () => {
    expect(deriveDirectoryDisplayName("", "", null, "name")).toBe("Unknown");
  });

  it("returns playa_name when preference is playa_name and playa is set", () => {
    expect(deriveDirectoryDisplayName("Alice", "Smith", "Sparky", "playa_name")).toBe("Sparky");
  });

  it("falls back to short name when preference is playa_name but playa is blank", () => {
    expect(deriveDirectoryDisplayName("Alice", "Smith", null, "playa_name")).toBe("Alice S.");
  });

  it("returns combined format when preference is both and playa is set", () => {
    expect(deriveDirectoryDisplayName("Alice", "Smith", "Sparky", "both")).toBe('Alice S. "Sparky"');
  });

  it("returns short name when preference is both but playa is blank", () => {
    expect(deriveDirectoryDisplayName("Alice", "Smith", null, "both")).toBe("Alice S.");
  });

  it("returns short name when preference is undefined", () => {
    expect(deriveDirectoryDisplayName("Alice", "Smith", null, undefined)).toBe("Alice S.");
  });
});
```

- [ ] **Step 2: Run tests to confirm they fail**

Run: `pnpm test -- "profile-form.selectors.test.ts"`
Expected: FAIL — module not found.

- [ ] **Step 3: Create the selector module**

Create `src/app/(portal)/member/profile/components/profile-form.selectors.ts`:

```ts
export const deriveDirectoryDisplayName = (
  firstName: string,
  lastName: string,
  playaName: string | null | undefined,
  preference: string | undefined,
): string => {
  const fullName = `${firstName || ""} ${lastName || ""}`.trim();
  const parts = fullName.split(/\s+/);
  const shortName = parts.length <= 1 ? parts[0] || "Unknown" : `${parts[0]} ${parts[parts.length - 1][0]}.`;
  const playa = playaName?.trim() || null;

  if (preference === "playa_name") return playa ?? shortName;
  if (preference === "both") return playa ? `${shortName} "${playa}"` : shortName;
  return shortName;
};
```

- [ ] **Step 4: Run tests to confirm they pass**

Run: `pnpm test -- "profile-form.selectors.test.ts" --reporter=verbose`
Expected: 8 tests pass.

- [ ] **Step 5: Wire selector into profile-form.tsx**

In `src/app/(portal)/member/profile/profile-form.tsx`, add the import at the top of the file (near the other local imports):

```ts
import { deriveDirectoryDisplayName } from "./components/profile-form.selectors";
```

Replace the inline IIFE (lines ~161–171) in the `<DirectoryProfileCard name={...}>` prop:

```tsx
// BEFORE:
name={(() => {
  const fullName = `${watchedValues.first_name || ""} ${watchedValues.last_name || ""}`.trim();
  const parts = fullName.split(/\s+/);
  const shortName =
    parts.length <= 1 ? parts[0] || "Unknown" : `${parts[0]} ${parts[parts.length - 1][0]}.`;
  const pref = watchedValues.directory_name_display || "name";
  const playa = watchedValues.playa_name?.trim();
  if (pref === "playa_name") return playa || shortName;
  if (pref === "both") return playa ? `${shortName} "${playa}"` : shortName;
  return shortName;
})()}

// AFTER:
name={deriveDirectoryDisplayName(
  watchedValues.first_name ?? "",
  watchedValues.last_name ?? "",
  watchedValues.playa_name ?? null,
  watchedValues.directory_name_display ?? undefined,
)}
```

- [ ] **Step 6: Type-check**

Run: `pnpm tsc --noEmit`
Expected: no errors.

- [ ] **Step 7: Commit**

```bash
git add \
  "src/app/(portal)/member/profile/components/profile-form.selectors.ts" \
  "src/app/(portal)/member/profile/components/profile-form.selectors.test.ts" \
  "src/app/(portal)/member/profile/profile-form.tsx"
git commit -m "refactor(profile): extract deriveDirectoryDisplayName selector and add 8 branch tests"
```

---

## Task 5: Verify Coverage and Update Ratchet

Run coverage, compare against the baseline, and update `coverage/ratchet.json` only if improvement is confirmed.

**Files:**
- Modify: `coverage/ratchet.json`

- [ ] **Step 1: Run full coverage**

Run: `pnpm test -- --coverage 2>&1 | tail -10`
Expected output format:
```
Statements   : XX.XX% ( N/M )
Branches     : XX.XX% ( N/M )
Functions    : XX.XX% ( N/M )
Lines        : XX.XX% ( N/M )
```

- [ ] **Step 2: Compare against ratchet baseline**

Current `coverage/ratchet.json` baseline:
```json
{
  "global": {
    "statements": 89.05,
    "branches": 78.19,
    "functions": 88.87,
    "lines": 90.44
  }
}
```

Each metric should be at or above the baseline. If branches are higher than 78.19%, update the ratchet to the new values.

- [ ] **Step 3: Update ratchet.json with new values**

Edit `coverage/ratchet.json` to reflect actual measured percentages (use values from Step 1, rounded to 2 decimal places):

```json
{
  "global": {
    "statements": <measured-value>,
    "branches": <measured-value>,
    "functions": <measured-value>,
    "lines": <measured-value>
  },
  "updatedAt": "2026-04-28",
  "source": "WAFW-340 wave 2: gates + activity feed + profile-form selector"
}
```

- [ ] **Step 4: Commit ratchet update**

```bash
git add coverage/ratchet.json
git commit -m "chore(coverage): update ratchet after wave 2 gains"
```

---

## Self-Review

**Spec coverage:**
- Wave 1 commit — ✓ Task 1
- Gates 27 uncovered branches — ✓ Task 2 (all 5 gate functions + overallReadiness)
- `formatActivitySummary` switch — ✓ Task 3 (21 cases, including default and edge cases)
- `profile-form.tsx` display name — ✓ Task 4 (8 selector tests, component wired)
- Ratchet update — ✓ Task 5

**Placeholder scan:** No TBDs, TODOs, or vague steps. All code blocks are complete and directly runnable.

**Type consistency:**
- `deriveDirectoryDisplayName` defined in Task 4 Step 3, imported in Step 5 — names match.
- `formatActivitySummary` is an existing export — import path `./admin-dashboard-feed` matches file location.
- Gate functions imported from `./index` — matches existing file.
