# One Component Per File — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Extract every inline sub-component into its own file, deduplicate copy-pasted components, and enforce one-component-per-file across the codebase.

**Architecture:** Mechanical extraction — cut component definitions from screen files, paste into new domain-organized files under `components/`, update imports. No logic or behavior changes. Deduplicated components get a unified interface that all consumers share.

**Tech Stack:** React Native, TypeScript, Expo Router, RNUI

---

## Phase 1: Deduplicate Shared Components

### Task 1: Extract shared `SectionCard` component

Three nearly identical `Section`/`SectionHeader` components exist in `app/(applicant)/application/index.tsx:29`, `app/(member)/profile/edit.tsx:18`, and `app/(member)/(tabs)/profile.tsx:21`. Unify them.

**Files:**
- Create: `components/ui/section-card.tsx`
- Modify: `app/(applicant)/application/index.tsx` — remove local `Section`, import `SectionCard`
- Modify: `app/(member)/profile/edit.tsx` — remove local `Section`, import `SectionCard`
- Modify: `app/(member)/(tabs)/profile.tsx` — remove local `SectionHeader`, import `SectionCard`

**Step 1: Create `components/ui/section-card.tsx`**

Use the version from `edit.tsx:18-51` as the canonical implementation (it has `subtitle` support and wraps children in `WaffleCard`). The `profile.tsx` version (`SectionHeader`) is display-only (no card wrapper, no `children`), so make `children` optional.

```tsx
import { StyleSheet, Text, View } from 'react-native';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { WaffleCard } from '@/components/ui/waffle-card';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { R, S } from '@/lib/theme';

interface SectionCardProps {
  icon: IconSymbolName;
  iconColor: string;
  iconBg: string;
  title: string;
  subtitle?: string;
  children?: React.ReactNode;
  /** When true, renders just the header row without a WaffleCard wrapper */
  headerOnly?: boolean;
}

export default function SectionCard({
  icon,
  iconColor,
  iconBg,
  title,
  subtitle,
  children,
  headerOnly = false,
}: SectionCardProps) {
  const colors = useThemeColors();

  const header = (
    <View style={styles.sectionHeader}>
      <View style={[styles.iconCircle, { backgroundColor: iconBg }]}>
        <IconSymbol size={20} name={icon} color={iconColor} />
      </View>
      <View style={styles.flex1}>
        <Text style={[styles.headlineSm, { color: colors.text }]}>{title}</Text>
        {subtitle && (
          <Text style={[styles.bodySm, { color: colors.textSecondary }]}>{subtitle}</Text>
        )}
      </View>
    </View>
  );

  if (headerOnly) return header;

  return (
    <WaffleCard>
      {header}
      {children && <View style={styles.sectionBody}>{children}</View>}
    </WaffleCard>
  );
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: S.md,
    marginBottom: S.md,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: R.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex1: { flex: 1 },
  sectionBody: { gap: S.md },
  headlineSm: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  bodySm: { fontSize: 13, lineHeight: 18 },
});
```

**Step 2: Update `app/(member)/profile/edit.tsx`**

Remove the local `Section` function (lines 18-51) and its associated styles (`sectionHeader`, `iconCircle`, `sectionBody`, `headlineSm`). Add import:
```tsx
import SectionCard from '@/components/ui/section-card';
```
Replace all `<Section` with `<SectionCard` throughout the file.

**Step 3: Update `app/(applicant)/application/index.tsx`**

Remove the local `Section` function (lines 29-62) and its styles. Add the same import. Replace all `<Section` with `<SectionCard`.

**Step 4: Update `app/(member)/(tabs)/profile.tsx`**

Remove the local `SectionHeader` function (lines 21-48) and its styles (`sectionHeaderRow`, `iconCircle`). Add import. Replace all `<SectionHeader` with `<SectionCard ... headerOnly`.

Note: In `profile.tsx`, `SectionHeader` is used without children (just icon + title in card header position). Pass `headerOnly` prop so it renders without a card wrapper.

**Step 5: Run lint + tests**

```bash
npm run lint:fix && npm test
```

**Step 6: Commit**

```bash
git add components/ui/section-card.tsx app/(applicant)/application/index.tsx app/(member)/profile/edit.tsx app/(member)/(tabs)/profile.tsx
git commit -m "refactor: extract shared SectionCard component, deduplicate 3 copies"
```

---

### Task 2: Extract shared `WaffleChipSelect` component

Three implementations of chip-select: `ChipSelect` in `edit.tsx:94`, `ChipGroup` in `application/index.tsx:64`, and `ChipSelect` in `profile-completion-gate.tsx:51`. They differ slightly:
- `edit.tsx` ChipSelect: string[] options, single-select by string match
- `application/index.tsx` ChipGroup: `{value,label}[]` options, single-select
- `profile-completion-gate.tsx` ChipSelect: string[] options, multi-select via `selected: string[]`

**Files:**
- Create: `components/ui/waffle-chip-select.tsx`
- Modify: `app/(member)/profile/edit.tsx` — remove `ChipSelect`, `TransportChipSelect`, import shared
- Modify: `app/(applicant)/application/index.tsx` — remove `ChipGroup`, import shared
- Modify: `components/onboarding/profile-completion-gate.tsx` — remove `ChipSelect`, import shared

**Step 1: Create `components/ui/waffle-chip-select.tsx`**

Build a unified component that handles both single and multi-select, and both string and `{value,label}` option formats:

```tsx
import { StyleSheet, View } from 'react-native';
import { WaffleButton } from '@/components/ui/waffle-button';
import { WaffleFilterChip } from '@/components/ui/waffle-chip';
import { S } from '@/lib/theme';

type ChipOption = string | { value: string; label: string };

function getOptionValue(opt: ChipOption): string {
  return typeof opt === 'string' ? opt : opt.value;
}

function getOptionLabel(opt: ChipOption): string {
  return typeof opt === 'string' ? opt : opt.label;
}

interface WaffleChipSelectProps {
  options: ChipOption[];
  /** For single-select: the currently selected value */
  value?: string;
  /** For multi-select: array of selected values */
  selected?: string[];
  /** For single-select */
  onSelect?: (value: string) => void;
  /** For multi-select */
  onToggle?: (value: string) => void;
  /** Use WaffleButton style (primary/outlined) instead of WaffleFilterChip */
  variant?: 'chip' | 'button';
}

export default function WaffleChipSelect({
  options,
  value,
  selected,
  onSelect,
  onToggle,
  variant = 'chip',
}: WaffleChipSelectProps) {
  const isMulti = !!onToggle;

  return (
    <View style={styles.chipWrap}>
      {options.map((opt) => {
        const optValue = getOptionValue(opt);
        const optLabel = getOptionLabel(opt);
        const isSelected = isMulti
          ? (selected ?? []).includes(optValue)
          : (value ?? '').toLowerCase() === optValue.toLowerCase();

        if (variant === 'button') {
          return (
            <WaffleButton
              key={optValue}
              label={optLabel}
              onPress={() => (isMulti ? onToggle?.(optValue) : onSelect?.(optValue))}
              variant={isSelected ? 'primary' : 'outlined'}
              size="sm"
            />
          );
        }

        return (
          <WaffleFilterChip
            key={optValue}
            label={optLabel}
            selected={isSelected}
            onPress={() => (isMulti ? onToggle?.(optValue) : onSelect?.(optValue))}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: S.xs,
  },
});
```

**Step 2:** Update `edit.tsx` — remove `ChipSelect` (lines 94-119) and `TransportChipSelect` (lines 121-146). Import `WaffleChipSelect`. Replace usages:
- `<ChipSelect options={TSHIRT_SIZES} ...` → `<WaffleChipSelect options={TSHIRT_SIZES} variant="button" ...`
- `<TransportChipSelect options={TRANSPORT_MODES} ...` → `<WaffleChipSelect options={TRANSPORT_MODES} variant="button" ...`

**Step 3:** Update `application/index.tsx` — remove `ChipGroup` (lines 64-85). Import `WaffleChipSelect`. Replace `<ChipGroup` → `<WaffleChipSelect`.

**Step 4:** Update `profile-completion-gate.tsx` — remove local `ChipSelect` (lines 51-89). Import `WaffleChipSelect`. Replace usages, passing `selected` and `onToggle` for multi-select.

**Step 5: Run lint + tests**

```bash
npm run lint:fix && npm test
```

**Step 6: Commit**

```bash
git add components/ui/waffle-chip-select.tsx app/(member)/profile/edit.tsx app/(applicant)/application/index.tsx components/onboarding/profile-completion-gate.tsx
git commit -m "refactor: extract shared WaffleChipSelect, deduplicate 3 implementations"
```

---

### Task 3: Deduplicate `TaskRow` and `WorkloadRow`

**Files:**
- Create: `components/admin/task-row.tsx`
- Create: `components/admin/workload-row.tsx`
- Modify: `app/(admin)/(tabs)/dashboard.tsx` — remove `TaskRow` (line 333) and `WorkloadRow` (line 383), import shared
- Modify: `app/(admin)/(tabs)/tasks.tsx` — remove `TaskRow` (line 26), import shared
- Modify: `app/(admin)/interviewers.tsx` — remove `WorkloadRow` (line 14), import shared

**Step 1: Create `components/admin/task-row.tsx`**

Use the richer version from `tasks.tsx:26-80` (has status display, action buttons). The dashboard version is simpler (just title + date). Make the dashboard-only props optional.

The `TaskRow` in `dashboard.tsx:333` takes `{ task: UpcomingTask }` while `tasks.tsx:26` takes `{ item: AdminTask; onChangeStatus }`. These are different types with different shapes — the dashboard `TaskRow` is a different component from the tasks `TaskRow`. **Do NOT merge them.** Instead:
- Extract dashboard's `TaskRow` as `components/admin/dashboard/task-row.tsx` (in Task 5)
- Extract tasks' `TaskRow` as `components/admin/task-row.tsx` here

Copy the `TaskRow` from `tasks.tsx:26-80` into `components/admin/task-row.tsx`. Include the `priorityDotColor` map. Export as default.

**Step 2: Create `components/admin/workload-row.tsx`**

Use the version from `interviewers.tsx:14-40` (cleaner styles). Copy it into the new file. Include its styles.

**Step 3:** Update `app/(admin)/(tabs)/tasks.tsx` — remove local `TaskRow` and `priorityDotColor`, import from `@/components/admin/task-row`.

**Step 4:** Update `app/(admin)/interviewers.tsx` — remove local `WorkloadRow` and its styles, import from `@/components/admin/workload-row`.

**Step 5:** In `app/(admin)/(tabs)/dashboard.tsx`, remove `WorkloadRow` (line 383-421) and import the shared one. Keep the dashboard-specific `TaskRow` for now (it will be extracted in Task 5).

**Step 6: Run lint + tests**

```bash
npm run lint:fix && npm test
```

**Step 7: Commit**

```bash
git add components/admin/task-row.tsx components/admin/workload-row.tsx app/(admin)/(tabs)/tasks.tsx app/(admin)/interviewers.tsx app/(admin)/(tabs)/dashboard.tsx
git commit -m "refactor: deduplicate TaskRow and WorkloadRow into shared components"
```

---

### Task 4: Move `getGreeting()` to shared utils

**Files:**
- Modify: `lib/utils.ts` — add `getGreeting()` function
- Modify: `app/(admin)/(tabs)/dashboard.tsx` — remove local `getGreeting`, import from utils
- Modify: `app/(member)/(tabs)/dashboard.tsx` — remove local `getGreeting`, import from utils

**Step 1:** Add to bottom of `lib/utils.ts`:

```tsx
export function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}
```

**Step 2:** In both dashboard files, remove the local `getGreeting` function and add `getGreeting` to the existing `import { ... } from '@/lib/utils'` line.

**Step 3: Commit**

```bash
git add lib/utils.ts app/(admin)/(tabs)/dashboard.tsx app/(member)/(tabs)/dashboard.tsx
git commit -m "refactor: deduplicate getGreeting into lib/utils"
```

---

## Phase 2: Break Up 7 Largest Files

### Task 5: Extract admin dashboard sub-components (15 → 1)

This is the largest extraction. After Task 3 removed `WorkloadRow`, there are still ~13 internal components.

**Files:**
- Create: `components/admin/dashboard/section-header.tsx` — greeting header
- Create: `components/admin/dashboard/hero-stat-card.tsx` — single stat card
- Create: `components/admin/dashboard/hero-stats-row.tsx` — row of stat cards (uses HeroStatCard)
- Create: `components/admin/dashboard/alert-group.tsx` — collapsible alert group
- Create: `components/admin/dashboard/alerts-tray.tsx` — all alerts combined (uses AlertGroup)
- Create: `components/admin/dashboard/pipeline-bar.tsx` — horizontal stacked bar
- Create: `components/admin/dashboard/pipeline-legend.tsx` — color legend
- Create: `components/admin/dashboard/application-pipeline.tsx` — pipeline card (uses PipelineBar + PipelineLegend)
- Create: `components/admin/dashboard/dashboard-task-row.tsx` — dashboard-specific TaskRow (UpcomingTask type)
- Create: `components/admin/dashboard/upcoming-tasks-section.tsx` — tasks card (uses DashboardTaskRow)
- Create: `components/admin/dashboard/interviewer-section.tsx` — interviewer workload card (uses shared WorkloadRow)
- Create: `components/admin/dashboard/inventory-section.tsx` — inventory alerts card
- Create: `components/admin/dashboard/failed-sections-banner.tsx` — error banner
- Create: `components/admin/dashboard/member-view-card.tsx` — admin/member view toggle
- Modify: `app/(admin)/(tabs)/dashboard.tsx` — remove all sub-components, import from new files

**Steps:**

1. Create `components/admin/dashboard/` directory
2. For each component in `dashboard.tsx` (lines 87-532), cut the component + its types into its own file. Each file gets its own `StyleSheet.create()` with only the styles that component uses.
3. Move the helper functions (`sumCounts`, `findCount`, `formatStatus`, `dueDateUrgencyColor`, `urgencyToNoticeColors`) and constants (`pipelineColors`, `priorityDotColors`, `ALERTS_PREVIEW_LIMIT`, `WORKLOAD_PREVIEW_LIMIT`, `INVENTORY_PREVIEW_LIMIT`) into the files that use them. If a helper is used by multiple extracted components, create `components/admin/dashboard/helpers.ts`.
4. Update `app/(admin)/(tabs)/dashboard.tsx` to import all extracted components. The screen file should only contain `AdminDashboardScreen` and the scroll-level layout styles.
5. Run: `npm run lint:fix && npm test`
6. Commit: `git commit -m "refactor: extract admin dashboard into 14 component files"`

---

### Task 6: Extract member edit profile sub-components (5 → 1)

After Tasks 1 and 2 removed `Section` and `ChipSelect`/`TransportChipSelect`, the remaining internal components are:

- `ToggleRow` (lines 53-79)
- `DietaryChips` (lines 158-181)

**Files:**
- Create: `components/ui/waffle-toggle-row.tsx` — `ToggleRow`
- Create: `components/member/profile/dietary-chips.tsx` — `DietaryChips`
- Modify: `app/(member)/profile/edit.tsx`

**Steps:**

1. Extract `ToggleRow` into `components/ui/waffle-toggle-row.tsx` (it's generic enough for `components/ui/`)
2. Extract `DietaryChips` into `components/member/profile/dietary-chips.tsx`
3. Update imports in `edit.tsx`
4. Run: `npm run lint:fix && npm test`
5. Commit: `git commit -m "refactor: extract ToggleRow and DietaryChips from edit profile"`

---

### Task 7: Extract member dashboard sub-components (5 → 1)

**Files:**
- Create: `components/member/dashboard/payment-progress-bar.tsx`
- Create: `components/member/dashboard/readiness-bar.tsx`
- Create: `components/member/dashboard/checklist-item.tsx`
- Create: `components/member/dashboard/peeking-cat.tsx`
- Create: `components/member/dashboard/section-error.tsx`
- Modify: `app/(member)/(tabs)/dashboard.tsx`

**Steps:**

1. Create `components/member/dashboard/` directory
2. Extract each component with its styles. `PeekingCat` (lines 119-207) is the most complex — it has animation refs and `useFocusEffect`. Include all animation logic in its file.
3. `SectionError` (lines 209-217) is simple — just an icon + text row.
4. Update imports in `dashboard.tsx`. Remove `getGreeting` (already done in Task 4).
5. Run: `npm run lint:fix && npm test`
6. Commit: `git commit -m "refactor: extract member dashboard into 5 component files"`

---

### Task 8: Extract application wizard step components (10 → 1)

After Tasks 1 and 2 removed `Section` and `ChipGroup`, the remaining internal components are:

- `YesNoChips` (lines 87-100)
- `YesNoStringChips` (lines 102-109)
- `StepInfo` (lines 111-128)
- `StepBackground` (lines 130-170)
- `StepCamp` (lines 172-218)
- `StepParticipate` (lines 220-323)
- `ReviewSummary` (lines 325-364)
- `StepReview` (lines 366-423)

**Files:**
- Create: `components/ui/yes-no-chips.tsx` — `YesNoChips` and `YesNoStringChips` (these are a tightly related pair, keep together per the variant grouping exception)
- Create: `components/applicant/application/step-info.tsx`
- Create: `components/applicant/application/step-background.tsx`
- Create: `components/applicant/application/step-camp.tsx`
- Create: `components/applicant/application/step-participate.tsx`
- Create: `components/applicant/application/review-summary.tsx`
- Create: `components/applicant/application/step-review.tsx`
- Modify: `app/(applicant)/application/index.tsx`

**Steps:**

1. Create directories
2. Extract each step component with its styles. Steps use `SectionCard` (from Task 1) and `WaffleChipSelect` (from Task 2) — update their imports to use the shared versions.
3. `StepReview` uses `ReviewSummary` — import it from the sibling file.
4. Update `application/index.tsx` to import all steps. Screen should only contain the wizard shell (`ApplicationWizardScreen`).
5. Run: `npm run lint:fix && npm test`
6. Commit: `git commit -m "refactor: extract application wizard steps into separate files"`

---

### Task 9: Extract pay-dues step components (5 → 1)

**Files:**
- Create: `components/dues/overview-step.tsx`
- Create: `components/dues/tier-intro-step.tsx`
- Create: `components/dues/select-tier-step.tsx`
- Create: `components/dues/payment-step.tsx`
- Create: `components/dues/confirmation-step.tsx`
- Modify: `app/(member)/pay-dues.tsx`

**Steps:**

1. Create `components/dues/` directory
2. Extract each step component (lines 240-478) with its styles and constants. Move `DUES_COVER_ITEMS` constant into `overview-step.tsx`.
3. Update `pay-dues.tsx` to import the steps. Keep wizard shell and state machine logic in the screen file.
4. Run: `npm run lint:fix && npm test`
5. Commit: `git commit -m "refactor: extract pay-dues wizard steps into separate files"`

---

### Task 10: Extract inventory-item detail sub-components (3 → 1)

**Files:**
- Create: `components/admin/audit-form-modal.tsx`
- Create: `components/admin/audit-history-card.tsx`
- Modify: `app/(admin)/inventory-item/[id].tsx`

**Steps:**

1. Extract `AuditFormModal` (lines 98-210) with its styles
2. Extract `AuditHistoryCard` (lines 214-270) with its styles
3. Move shared helper functions (`formatCondition`, `formatDate`, `locationLabel`, `categoryLabel`, `stockLevel`) and color constants into a `components/admin/inventory-helpers.ts` file (they're also used in `inventory.tsx`)
4. Update imports
5. Run: `npm run lint:fix && npm test`
6. Commit: `git commit -m "refactor: extract audit modal and history card from inventory detail"`

---

### Task 11: Extract inventory list sub-components (5 → 1)

**Files:**
- Create: `components/admin/inventory-summary-stats.tsx`
- Create: `components/admin/stock-bar.tsx`
- Create: `components/admin/inventory-row.tsx` (uses `StockBar`)
- Create: `components/admin/audit-banner.tsx`
- Create: `components/admin/shopping-banner.tsx`
- Modify: `app/(admin)/(tabs)/inventory.tsx`

**Steps:**

1. Extract each component with its styles. `InventoryRow` depends on `StockBar`, so extract `StockBar` first.
2. Shared helpers/constants (`formatLocation`, `formatCondition`, `stockLevel`, condition color maps, `stockBarColors`) go into `components/admin/inventory-helpers.ts` (created in Task 10, or extend it).
3. Update `inventory.tsx` imports. Screen should only contain `InventoryScreen`.
4. Run: `npm run lint:fix && npm test`
5. Commit: `git commit -m "refactor: extract inventory list sub-components into separate files"`

---

## Phase 3: Extract from Remaining 14 Files

### Task 12: Extract from member profile screen

**Files:**
- Create: `components/member/profile/profile-screen-content.tsx` — the named export `ProfileScreenContent`
- Modify: `app/(member)/(tabs)/profile.tsx` — keep only `ProfileTabScreen` default export
- Modify: `app/(admin)/(tabs)/profile.tsx` — update import path for `ProfileScreenContent`

After Task 1 removed `SectionHeader`, the profile screen's `ProfileScreenContent` (lines 91-403) is the remaining extraction. It's a named export used by the admin profile tab.

**Steps:**

1. Move `ProfileScreenContent` and its helpers (`toTitleCaseFromSnake`, `NOTIFICATION_PREF_LABELS`) to `components/member/profile/profile-screen-content.tsx`
2. Update `app/(member)/(tabs)/profile.tsx` to import and re-export
3. Update `app/(admin)/(tabs)/profile.tsx` if it imports `ProfileScreenContent` directly
4. Run: `npm run lint:fix && npm test`
5. Commit

---

### Task 13: Extract from member directory screen

**Files:**
- Create: `components/member/directory/member-row.tsx`
- Create: `components/member/directory/directory-header.tsx`
- Create: `components/member/directory/search-input.tsx`
- Create: `components/member/directory/directory-filters-bar.tsx`
- Create: `components/member/directory/member-list.tsx`
- Modify: `app/(member)/(tabs)/directory.tsx`

**Steps:**

1. Extract each component with its styles
2. `MemberList` uses `MemoizedMemberRow` — import `MemberRow` from its file and wrap with `memo` locally
3. Update imports in `directory.tsx`
4. Run: `npm run lint:fix && npm test`
5. Commit

---

### Task 14: Extract from remaining small screen files

Extract the 1-2 sub-components from each of these files:

| File | Component | Target |
|---|---|---|
| `app/(admin)/inventory-audit.tsx` | `AuditItemRow`, `LocationSection` | `components/admin/audit-item-row.tsx`, `components/admin/location-section.tsx` |
| `app/(admin)/shopping-list.tsx` | `ShoppingItemRow` | `components/admin/shopping-item-row.tsx` |
| `app/(member)/(tabs)/shifts.tsx` | `ShiftRow` | `components/member/shift-row.tsx` |
| `app/(member)/documents.tsx` | `DocumentRow` | `components/member/document-row.tsx` |
| `app/(admin)/(tabs)/applications.tsx` | `ApplicationRow` | `components/admin/application-row.tsx` |
| `app/(member)/onboarding/index.tsx` | `RequirementCard` | `components/member/requirement-card.tsx` |
| `app/(member)/(tabs)/packing.tsx` | `ProgressSummary` | `components/member/packing-progress-summary.tsx` |

**Steps:**

1. For each file, extract the sub-component into its target file with its styles
2. Update imports in the screen file
3. Run: `npm run lint:fix && npm test`
4. Commit: `git commit -m "refactor: extract sub-components from remaining screen files"`

---

### Task 15: Extract AuthGate from root layout

**Files:**
- Create: `components/auth-gate.tsx`
- Modify: `app/_layout.tsx`

**Steps:**

1. Move `AuthGate` (lines 48-159) and `roleErrorStyles` (lines 204-237) to `components/auth-gate.tsx`
2. It imports from `@/hooks/use-realtime-notifications`, `@/lib/logger`, `@/lib/onesignal`, etc. — keep all those imports.
3. Update `_layout.tsx` to import `AuthGate` from the new location
4. Do NOT touch `app/(member)/_layout.tsx` — `OnboardingGateRouter` and `MemberStack` are layout-specific routing helpers, not reusable components. These are acceptable in a layout file.
5. Run: `npm run lint:fix && npm test`
6. Commit: `git commit -m "refactor: extract AuthGate from root layout"`

---

### Task 16: Final verification

**Step 1:** Run full test suite
```bash
npm test
```

**Step 2:** Run linter
```bash
npm run lint
```

**Step 3:** Verify no remaining violations — grep for multiple component definitions per file:
```bash
# Check for files with multiple 'export function' or 'export default function'
grep -rn "^export \(default \)\?function" app/ components/ --include="*.tsx" | cut -d: -f1 | sort | uniq -c | sort -rn | head -20
```

**Step 4:** Commit any cleanup
```bash
git commit -m "refactor: final cleanup for one-component-per-file"
```
