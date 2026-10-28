# Theme Token Consolidation — Implementation Plan

> **For agentic workers:** REQUIRED: Use linear-superpowers:linear-cowork to create Linear issues from this plan. Code execution happens from individual Linear issues, not directly from this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate duplicated color/spacing definitions across three files by making `lib/theme.ts` the single source of truth.

**Architecture:** Move all color palettes (brand, light scheme, dark scheme) and spacing scales into `lib/theme.ts` as exported constants. Have `lib/rnui-theme.ts` import and register them with RNUI's imperative APIs. Have `hooks/use-theme-colors.ts` import and return them via the existing hook interface. No consumer code changes needed — all exports remain the same.

**Tech Stack:** TypeScript, react-native-ui-lib (RNUI), React Native `useColorScheme`

---

## File Map

| File | Action | Responsibility |
|------|--------|----------------|
| `lib/theme.ts` | Modify | Add brand colors, light/dark semantic palettes. Keep existing S, R, Shadow exports. |
| `lib/rnui-theme.ts` | Modify | Import colors/spacings from theme.ts instead of inline hex. Keep Typography and ThemeManager. |
| `hooks/use-theme-colors.ts` | Modify | Import palettes from theme.ts. Keep ThemeColors interface and useThemeColors hook. |
| `__tests__/lib/theme.test.ts` | Create | Test that palettes have all required keys and no undefined values. |

**Consumer files (106 importing theme.ts, 84 importing use-theme-colors.ts): NO CHANGES.** All existing exports (`S`, `R`, `Shadow`, `useThemeColors`, `ThemeColors`) remain identical.

---

## Task 1: Add color palettes to theme.ts

**Files:**
- Modify: `lib/theme.ts`
- Create: `__tests__/lib/theme.test.ts`

- [ ] **Step 1: Write tests for the new color exports**

```typescript
// __tests__/lib/theme.test.ts
import { describe, it, expect } from 'vitest';
import { brandColors, lightColors, darkColors, S, R, Shadow } from '@/lib/theme';

describe('brandColors', () => {
  it('has all brand color keys', () => {
    expect(brandColors.wafflePrimary).toBe('rgb(242, 166, 38)');
    expect(brandColors.waffleError).toBe('rgb(239, 68, 68)');
    expect(brandColors.waffleSuccess).toBe('rgb(34, 197, 94)');
  });

  it('has no undefined values', () => {
    for (const [key, value] of Object.entries(brandColors)) {
      expect(value, `brandColors.${key}`).toBeDefined();
      expect(typeof value, `brandColors.${key}`).toBe('string');
    }
  });
});

describe('lightColors', () => {
  it('has all semantic color keys', () => {
    expect(lightColors.background).toBe('#ffffff');
    expect(lightColors.text).toBe('#111827');
    expect(lightColors.textSecondary).toBe('#6b7280');
    expect(lightColors.border).toBe('#e5e7eb');
  });

  it('has all RNUI scheme keys', () => {
    expect(lightColors.$backgroundDefault).toBe('#ffffff');
    expect(lightColors.$textDefault).toBe('#111827');
    expect(lightColors.$outlineDefault).toBe('#e5e7eb');
  });
});

describe('darkColors', () => {
  it('has all semantic color keys', () => {
    expect(darkColors.background).toBe('#111827');
    expect(darkColors.text).toBe('#f9fafb');
  });

  it('has all RNUI scheme keys', () => {
    expect(darkColors.$backgroundDefault).toBe('#111827');
    expect(darkColors.$textDefault).toBe('#f9fafb');
  });

  it('has same keys as lightColors', () => {
    const lightKeys = Object.keys(lightColors).sort();
    const darkKeys = Object.keys(darkColors).sort();
    expect(darkKeys).toEqual(lightKeys);
  });
});

describe('existing exports unchanged', () => {
  it('S spacing scale', () => {
    expect(S.sm).toBe(8);
    expect(S.lg).toBe(16);
  });

  it('R radius scale', () => {
    expect(R.md).toBe(12);
    expect(R.full).toBe(9999);
  });

  it('Shadow presets', () => {
    expect(Shadow.md.elevation).toBe(3);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run __tests__/lib/theme.test.ts`
Expected: FAIL — `brandColors`, `lightColors`, `darkColors` not exported from theme.ts

- [ ] **Step 3: Add color palettes to theme.ts**

Add to `lib/theme.ts` (before existing `S` export):

```typescript
/** Brand colors (not scheme-dependent) */
export const brandColors = {
  wafflePrimary: 'rgb(242, 166, 38)',
  wafflePrimaryVariant: 'rgb(217, 140, 20)',
  wafflePrimaryText: 'rgb(153, 99, 0)',
  waffleOnPrimary: 'rgb(59, 37, 16)',
  waffleSecondary: 'rgb(140, 89, 51)',
  waffleSecondaryVariant: 'rgb(107, 68, 39)',
  waffleOnSecondary: '#fff',
  waffleSuccess: 'rgb(34, 197, 94)',
  waffleWarning: 'rgb(249, 115, 22)',
  waffleError: 'rgb(239, 68, 68)',
  waffleInfo: 'rgb(59, 130, 246)',
  waffleApproved: 'rgb(34, 197, 94)',
  wafflePending: 'rgb(249, 115, 22)',
  waffleRejected: 'rgb(239, 68, 68)',
  waffleWaitlisted: 'rgb(168, 85, 247)',
} as const;

/**
 * Semantic color palette for light and dark mode.
 *
 * Keys prefixed with `$` are consumed by RNUI's `Colors.loadSchemes`.
 * Keys without `$` are consumed by `useThemeColors`.
 * Both live here so every color is defined exactly once.
 */
export const lightColors = {
  // useThemeColors keys
  background: '#ffffff',
  backgroundElevated: '#f9fafb',
  text: '#111827',
  textSecondary: '#6b7280',
  textTertiary: '#9ca3af',
  border: '#e5e7eb',
  borderLight: '#f3f4f6',
  card: '#ffffff',
  warning: '#b45309',
  info: '#60a5fa',
  // RNUI scheme keys
  $backgroundDefault: '#ffffff',
  $backgroundElevated: '#f9fafb',
  $textDefault: '#111827',
  $textNeutral: '#6b7280',
  $textNeutralHeavy: '#374151',
  $textDisabled: '#9ca3af',
  $iconDefault: '#374151',
  $iconNeutral: '#9ca3af',
  $outlineDefault: '#e5e7eb',
  $outlineDisabled: '#f3f4f6',
  $divider: '#e5e7eb',
} as const;

export const darkColors = {
  // useThemeColors keys
  background: '#111827',
  backgroundElevated: '#1f2937',
  text: '#f9fafb',
  textSecondary: '#9ca3af',
  textTertiary: '#6b7280',
  border: '#374151',
  borderLight: '#1f2937',
  card: '#1f2937',
  warning: '#fbbf24',
  info: '#93c5fd',
  // RNUI scheme keys
  $backgroundDefault: '#111827',
  $backgroundElevated: '#1f2937',
  $textDefault: '#f9fafb',
  $textNeutral: '#9ca3af',
  $textNeutralHeavy: '#d1d5db',
  $textDisabled: '#6b7280',
  $iconDefault: '#d1d5db',
  $iconNeutral: '#6b7280',
  $outlineDefault: '#374151',
  $outlineDisabled: '#1f2937',
  $divider: '#374151',
} as const;

export type SemanticColors = typeof lightColors;
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run __tests__/lib/theme.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/theme.ts __tests__/lib/theme.test.ts
git commit -m "feat: add brand and semantic color palettes to theme.ts (WAF-147)"
```

---

## Task 2: Wire rnui-theme.ts to import from theme.ts

**Files:**
- Modify: `lib/rnui-theme.ts`

- [ ] **Step 1: Replace inline colors/spacings with imports**

Replace `lib/rnui-theme.ts` contents with:

```typescript
/**
 * RNUI Theme Configuration
 *
 * Registers waffle design tokens with react-native-ui-lib's imperative
 * theming system. All values imported from the canonical source in theme.ts.
 * Must be imported before any RNUI component renders.
 */
import { Colors, Spacings, ThemeManager, Typography } from 'react-native-ui-lib';
import { brandColors, darkColors, lightColors, S } from './theme';

// ---------------------------------------------------------------------------
// Colors
// ---------------------------------------------------------------------------

Colors.loadColors(brandColors);

// Pick only the $-prefixed keys that RNUI expects
function pickSchemeKeys(palette: typeof lightColors) {
  const scheme: Record<string, string> = {};
  for (const [key, value] of Object.entries(palette)) {
    if (key.startsWith('$')) {
      scheme[key] = value;
    }
  }
  return scheme;
}

Colors.loadSchemes({
  light: pickSchemeKeys(lightColors),
  dark: pickSchemeKeys(darkColors),
});

// ---------------------------------------------------------------------------
// Spacings
// ---------------------------------------------------------------------------

Spacings.loadSpacings(S);

// ---------------------------------------------------------------------------
// Typography
// ---------------------------------------------------------------------------

Typography.loadTypographies({
  waffleDisplay: { fontSize: 34, lineHeight: 41, fontWeight: '700' as const },
  waffleHeadlineLg: { fontSize: 22, lineHeight: 28, fontWeight: '600' as const },
  waffleHeadlineMd: { fontSize: 20, lineHeight: 25, fontWeight: '600' as const },
  waffleHeadlineSm: { fontSize: 17, lineHeight: 22, fontWeight: '600' as const },
  waffleTitle: { fontSize: 17, lineHeight: 22, fontWeight: '500' as const },
  waffleBodyLg: { fontSize: 17, lineHeight: 22 },
  waffleBodyMd: { fontSize: 15, lineHeight: 20 },
  waffleBodySm: { fontSize: 13, lineHeight: 18 },
  waffleLabelLg: { fontSize: 15, lineHeight: 20, fontWeight: '500' as const },
  waffleLabelMd: { fontSize: 13, lineHeight: 18, fontWeight: '500' as const },
  waffleLabelSm: { fontSize: 11, lineHeight: 13, fontWeight: '500' as const },
});

// ---------------------------------------------------------------------------
// Theme Manager defaults
// ---------------------------------------------------------------------------

ThemeManager.setComponentTheme('Button', {
  backgroundColor: Colors.wafflePrimary,
  labelStyle: { fontWeight: '600' },
});

ThemeManager.setComponentTheme('TextField', {
  floatingPlaceholderColor: Colors.$textNeutral,
  floatingPlaceholderStyle: Typography.waffleLabelMd,
});
```

- [ ] **Step 2: Run full test suite**

Run: `npm test`
Expected: All tests pass (no consumer changes needed)

- [ ] **Step 3: Commit**

```bash
git add lib/rnui-theme.ts
git commit -m "refactor: rnui-theme imports colors and spacings from theme.ts (WAF-147)"
```

---

## Task 3: Wire use-theme-colors.ts to import from theme.ts

**Files:**
- Modify: `hooks/use-theme-colors.ts`

- [ ] **Step 1: Replace inline color maps with imports**

Replace `hooks/use-theme-colors.ts` contents with:

```typescript
import { useColorScheme } from 'react-native';
import { darkColors as dark, lightColors as light } from '@/lib/theme';

export interface ThemeColors {
  background: string;
  backgroundElevated: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  border: string;
  borderLight: string;
  card: string;
  warning: string;
  info: string;
}

export function useThemeColors(): ThemeColors {
  const colorScheme = useColorScheme();
  return colorScheme === 'dark' ? dark : light;
}
```

Note: `ThemeColors` interface is now `export`ed (some consumers use `ReturnType<typeof useThemeColors>` but exporting the interface directly is cleaner). The return type is compatible because `lightColors`/`darkColors` have all `ThemeColors` keys plus additional `$`-prefixed RNUI keys — TypeScript structural typing makes this work.

- [ ] **Step 2: Run full test suite**

Run: `npm test`
Expected: All tests pass

- [ ] **Step 3: Run lint**

Run: `npm run lint`
Expected: No new lint errors

- [ ] **Step 4: Commit**

```bash
git add hooks/use-theme-colors.ts
git commit -m "refactor: use-theme-colors imports palettes from theme.ts (WAF-147)"
```

---

## Task 4: Verify and clean up

**Files:**
- Verify: all consumer files still work

- [ ] **Step 1: Verify no duplicate hex literals remain**

Run: `grep -n '#ffffff\|#111827\|#6b7280\|#f9fafb\|#e5e7eb\|#374151\|#9ca3af' lib/rnui-theme.ts hooks/use-theme-colors.ts`
Expected: No output (all hex values now live only in `lib/theme.ts`)

- [ ] **Step 2: Run full test suite one final time**

Run: `npm test`
Expected: All 513+ tests pass

- [ ] **Step 3: Run lint + format**

Run: `npm run lint:fix`
Expected: Clean

- [ ] **Step 4: Final commit**

```bash
git commit -m "chore: verify zero duplicate hex literals after theme consolidation (WAF-147)" --allow-empty
```
