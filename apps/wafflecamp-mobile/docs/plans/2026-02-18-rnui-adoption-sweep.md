# RNUI Adoption Sweep

Replace all hand-rolled UI patterns with RNUI components for consistency across the app. Fix Android-breaking ActionSheet calls. Delete dead code. No new Waffle* wrappers — screens import RNUI directly.

## Goal

Every form control, selection UI, and progress indicator uses RNUI primitives styled through the shared theme (`lib/rnui-theme.ts`). Screens never roll their own checkbox, radio button, switch, picker, action sheet, segmented control, or progress bar.

## Batches

### Batch A — Quick Wins

Use components that already exist in the codebase but aren't being used everywhere.

| File | Change |
|------|--------|
| `app/(member)/(tabs)/dashboard.tsx` | Replace `PaymentProgressBar` and `ReadinessBar` (raw `View` track + fill) with RNUI `ProgressBar` |
| `app/(admin)/(tabs)/inventory.tsx` | Replace `StockBar` (raw `View` track + fill) with RNUI `ProgressBar` |
| `app/(admin)/inventory-item/[id].tsx` | Replace inline stock bar with RNUI `ProgressBar`; replace `AuditFormModal` (raw RN `Modal` + manual overlay) with `WaffleBottomSheet` |
| `components/ui/collapsible.tsx` | Delete — no consumers |
| `vitest.config.ts` | Remove collapsible mock alias |

### Batch B — Cross-Platform Fixes (ActionSheet + Picker)

All three `ActionSheetIOS` usages are iOS-only. On Android, packing status changes silently do nothing and inventory pickers crash. RNUI `ActionSheet` is cross-platform.

| File | Change |
|------|--------|
| `app/(member)/(tabs)/packing.tsx` | Replace `ActionSheetIOS.showActionSheetWithOptions` with RNUI `ActionSheet` (controlled via `visible` state) |
| `app/(admin)/(tabs)/inventory.tsx` | Replace `ActionSheetIOS` category picker with RNUI `ActionSheet`; replace fake-dropdown `Pressable` with RNUI `Picker` |
| `app/(admin)/inventory-item/[id].tsx` | Replace `showConditionPicker()` and `showLocationPicker()` ActionSheetIOS calls with RNUI `Picker` |

### Batch C — Application Wizard

The applicant wizard (`application/index.tsx`) has the most hand-rolled form controls. Three replacements:

| Pattern | Current | Replacement | When to use which |
|---------|---------|-------------|-------------------|
| Single-select (long lists) | `OptionButton` Pressable pills | RNUI `RadioGroup` + `RadioButton` | "How did you hear about us", "Shelter type", "Ticket status" |
| Single-select (short/binary) | `OptionButton` Pressable pills | RNUI `Chip` with `selected` prop | "Yes / No" questions (Burning Man, Build Week, Strike) |
| Checkbox | `Pressable` + `View` + text `✓` | RNUI `Checkbox` | "Agrees to Principles" |
| Multi-select chips | Local `Chip` component (Pressable) | RNUI `Chip` with `selected` prop | Build Skills, Strike Skills |

Remove `OptionButton` component and its stylesheet entries (`optionBtn`, `optionBtnSelected`, `optionBtnDefault`, etc.) after migration. Remove local `Chip` component and checkbox styles (`checkboxChecked`, `checkboxUnchecked`, `checkmark`).

### Batch D — Member Screens

| File | Change |
|------|--------|
| `app/(member)/profile/edit.tsx` | Replace RN core `Switch` with RNUI `Switch` (add `onColor={Colors.wafflePrimary}`) in all 7 `ToggleRow` usages. Replace `ChipSelect` / `TransportChipSelect` single-selects with RNUI `RadioGroup` or `Chip` with `selected`. Optionally replace `containerItemCount` `WaffleTextField` with RNUI `NumberInput`. |
| `app/(member)/documents.tsx` | Replace custom 3-tab `Pressable` bar with RNUI `SegmentedControl` |
| `app/(member)/(tabs)/directory.tsx` | Replace raw `TextInput` search with RNUI `TextField` |

## Implementation Details

### Importing RNUI Directly

No new `Waffle*` wrappers. Screens import components straight from `react-native-ui-lib`:

```tsx
import { ActionSheet, Picker, Checkbox, RadioGroup, RadioButton, Switch, SegmentedControl } from 'react-native-ui-lib';
```

Theme colors apply automatically via the theme loaded in `lib/rnui-theme.ts`. Existing `Waffle*` wrappers that add real logic (e.g., `WaffleDatePicker` bridging ISO strings) stay as-is.

### ActionSheet Migration Pattern

ActionSheetIOS is imperative (call a function, get a callback index). RNUI ActionSheet is declarative (render a component with `visible` state).

Before:
```tsx
ActionSheetIOS.showActionSheetWithOptions(
  { options: ['Pack', 'Ship', 'Cancel'], cancelButtonIndex: 2, title: 'Set Status' },
  (index) => { if (index === 0) setPack(); }
);
```

After:
```tsx
const [sheetVisible, setSheetVisible] = useState(false);

<ActionSheet
  visible={sheetVisible}
  onDismiss={() => setSheetVisible(false)}
  title="Set Status"
  options={[
    { label: 'Pack', onPress: () => setPack() },
    { label: 'Ship', onPress: () => setShip() },
  ]}
  showCancelButton
/>
```

### RadioGroup vs Chip Decision Rule

- **2-3 short labels** (Yes/No, Build Week/Strike) → RNUI `Chip` with `selected` prop, laid out in a row
- **4+ options or long labels** (How heard, Shelter type, Ticket status) → RNUI `RadioGroup` + `RadioButton`, vertical list

### Mock Stubs

Add to `__mocks__/react-native-ui-lib.tsx`:

| Component | Mock renders as |
|-----------|-----------------|
| `ActionSheet` | Buttons for each option when `visible` |
| `Picker` | `<div>` with value display |
| `Checkbox` | `<input type="checkbox">` |
| `RadioGroup` | `<div>` wrapper |
| `RadioButton` | `<input type="radio">` with label |
| `Switch` | `<input type="checkbox">` |
| `SegmentedControl` | Buttons for each segment |
| `NumberInput` | `<input type="number">` |

## Testing

- Run `npm test` after each batch
- No new test files — existing 383 tests across 36 files should keep passing
- Deleted stylesheet entries and removed local components will cause build errors if anything still references them (good — catches incomplete migrations)

## Files Changed

| Action | Count | Files |
|--------|-------|-------|
| Edit | 9 | `dashboard.tsx`, `inventory.tsx`, `inventory-item/[id].tsx`, `packing.tsx`, `application/index.tsx`, `profile/edit.tsx`, `documents.tsx`, `directory.tsx`, `__mocks__/react-native-ui-lib.tsx` |
| Edit | 1 | `vitest.config.ts` (remove collapsible alias) |
| Delete | 1 | `components/ui/collapsible.tsx` |
