# Pattern: Theme-aware style factory

## Description
Build reusable styles from the shared ThemeColors palette and memoize them through useStyles.

## When to Use
Styling a reusable component that must adapt to light/dark appearance.

## Pattern
Pass a stable module-level style factory to useStyles. The hook recomputes styles when the palette changes. Use Paper tokens directly where that is clearer; new literals do not become theme-aware merely by being placed in a StyleSheet.

## Example
Excerpt from [hooks/use-styles.ts](../../../hooks/use-styles.ts):

```typescript
import { useMemo } from 'react';
import { type ThemeColors, useThemeColors } from '@/hooks/use-theme-colors';

type StyleFactory<TStyles> = (colors: ThemeColors) => TStyles;

export function useStyles<TStyles>(factory: StyleFactory<TStyles>): TStyles {
  const colors = useThemeColors();

  return useMemo(() => factory(colors), [factory, colors]);
}
```

## Files Using This Pattern
- [hooks/use-styles.ts](../../../hooks/use-styles.ts)
- [components/dues/tier-intro-step.tsx](../../../components/dues/tier-intro-step.tsx)
- [components/member/shift-row.tsx](../../../components/member/shift-row.tsx)
- [components/member/directory/directory-header.tsx](../../../components/member/directory/directory-header.tsx)

## Related
- [Decision: Shared MD3 theme and form components](../../decisions/005-theme-and-components.md)
- [Feature: Camp information and travel planning](../../intent/feature-camp-information.md)
- [Feature: App navigation and appearance](../../intent/feature-appearance-and-navigation.md)

## Status
- **Created:** 2026-10-09 (Phase: Learn)
- **Status:** Active
- **Note:** Examples are verbatim excerpts of the existing source, not new implementations.
