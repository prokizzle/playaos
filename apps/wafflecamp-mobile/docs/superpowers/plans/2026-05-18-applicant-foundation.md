# Applicant Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land the design-system primitives, theme tokens, content files, and hooks that the journey rewrite will consume. **Zero user-visible change** — no screen imports these in this PR.

**Architecture:** Per ADR-0001, this is the Foundation PR. New form primitives under `components/forms/`, MD3 theme extensions in `lib/theme/`, content constants in `lib/content/`, and pure geo helpers in `lib/geo/`. Each primitive ships with vitest unit tests and react-test-renderer snapshots in both light and dark mode. Every screen rewrite happens in the separate Journey plan.

**Tech Stack:** React Native (Expo 55, RN 0.83), React Native Paper (MD3), TanStack Query, Zod, react-native-reanimated v3, vitest + jsdom

**Spec:** `docs/superpowers/specs/2026-05-18-applicant-journey-redesign-design.md`

**ADRs referenced:** 0001 (two-PR shipping), 0003 (Mapbox + MAJOR_METROS), 0004 (MD3 tokens)

**Prerequisites:**
- Mapbox account; public token issued and restricted to the iOS bundle ID + Android SHA-1
- `EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN` available locally and in EAS secrets

---

## Task 1: `lib/geo/haversine.ts`

**Files:**
- Create: `lib/geo/haversine.ts`
- Test: `__tests__/lib/geo/haversine.test.ts`

Pure great-circle-distance helper. Used by `CityAutocompleteField` to find the nearest major metro for a Mapbox result.

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from 'vitest';
import { haversineMiles } from '@/lib/geo/haversine';

describe('haversineMiles', () => {
  it('returns 0 for the same point', () => {
    expect(haversineMiles({ lat: 37.7749, lon: -122.4194 }, { lat: 37.7749, lon: -122.4194 })).toBe(0);
  });

  it('returns ~8 mi for SF ↔ Oakland', () => {
    const d = haversineMiles({ lat: 37.7749, lon: -122.4194 }, { lat: 37.8044, lon: -122.2712 });
    expect(d).toBeGreaterThan(7);
    expect(d).toBeLessThan(10);
  });

  it('returns ~347 mi for SF ↔ LA', () => {
    const d = haversineMiles({ lat: 37.7749, lon: -122.4194 }, { lat: 34.0522, lon: -118.2437 });
    expect(d).toBeGreaterThan(340);
    expect(d).toBeLessThan(360);
  });

  it('returns ~2569 mi for SF ↔ NYC', () => {
    const d = haversineMiles({ lat: 37.7749, lon: -122.4194 }, { lat: 40.7128, lon: -74.006 });
    expect(d).toBeGreaterThan(2550);
    expect(d).toBeLessThan(2590);
  });
});
```

- [ ] **Step 2: Run test, verify it fails**

Run: `npx vitest run __tests__/lib/geo/haversine.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```typescript
export interface LatLon { lat: number; lon: number; }
const EARTH_RADIUS_MILES = 3958.7613;

export function haversineMiles(a: LatLon, b: LatLon): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const aSq =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.sqrt(aSq));
}
```

- [ ] **Step 4: Run test, verify it passes**

- [ ] **Step 5: Commit**

```bash
git add lib/geo/haversine.ts __tests__/lib/geo/haversine.test.ts
git commit -m "feat(geo): add haversine distance helper"
```

---

## Task 2: `lib/geo/fuzzy-match.ts`

**Files:**
- Create: `lib/geo/fuzzy-match.ts`
- Test: `__tests__/lib/geo/fuzzy-match.test.ts`

Case-insensitive name matcher with edit-distance fallback. Used by `CityAutocompleteField` to direct-match Mapbox results to `MAJOR_METROS` by name/alias.

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from 'vitest';
import { fuzzyMatch } from '@/lib/geo/fuzzy-match';

describe('fuzzyMatch', () => {
  it('returns true for exact case-insensitive match', () => {
    expect(fuzzyMatch('San Francisco', 'san francisco')).toBe(true);
    expect(fuzzyMatch('  san francisco  ', 'San Francisco')).toBe(true);
  });
  it('returns true for alias match', () => {
    expect(fuzzyMatch('SF', 'San Francisco', ['SF', 'San Fran'])).toBe(true);
    expect(fuzzyMatch('san fran', 'San Francisco', ['SF', 'San Fran'])).toBe(true);
  });
  it('returns true within edit distance ≤ 2', () => {
    expect(fuzzyMatch('san franciso', 'San Francisco')).toBe(true);
    expect(fuzzyMatch('san fracisco', 'San Francisco')).toBe(true);
  });
  it('returns false beyond edit distance', () => {
    expect(fuzzyMatch('berlin', 'San Francisco')).toBe(false);
    expect(fuzzyMatch('francisco', 'San Francisco')).toBe(false);
  });
  it('handles empty inputs', () => {
    expect(fuzzyMatch('', 'San Francisco')).toBe(false);
    expect(fuzzyMatch('SF', '')).toBe(false);
  });
});
```

- [ ] **Step 2: Run test, verify it fails**

- [ ] **Step 3: Implement**

```typescript
export function fuzzyMatch(input: string, canonical: string, aliases: string[] = []): boolean {
  const normalize = (s: string) => s.trim().toLowerCase();
  const a = normalize(input);
  const b = normalize(canonical);
  if (a.length === 0 || b.length === 0) return false;
  if (a === b) return true;
  for (const alias of aliases) {
    if (a === normalize(alias)) return true;
  }
  return editDistance(a, b) <= 2;
}

function editDistance(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const curr = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr.push(Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost));
    }
    prev = curr;
  }
  return prev[n];
}
```

- [ ] **Step 4: Run test, verify it passes**

- [ ] **Step 5: Commit**

```bash
git add lib/geo/fuzzy-match.ts __tests__/lib/geo/fuzzy-match.test.ts
git commit -m "feat(geo): add fuzzy match helper for city resolution"
```

---

## Task 3: `lib/theme/colors.ts` — MD3 extension

Extends `MD3LightTheme` and `MD3DarkTheme` with `surfaceWarm`, `dangerContainer`, `successContainer` plus camp brand `primary`, `primaryContainer`, `secondary`, `tertiary` overrides.

**Files:**
- Create: `lib/theme/colors.ts`
- Test: `__tests__/lib/theme/colors.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from 'vitest';
import { campLightTheme, campDarkTheme } from '@/lib/theme/colors';

describe('camp theme colors', () => {
  it('exposes new surface tokens in light theme', () => {
    expect(campLightTheme.colors.surfaceWarm).toBe('#fffbeb');
    expect(campLightTheme.colors.dangerContainer).toBe('#fee2e2');
    expect(campLightTheme.colors.successContainer).toBe('#dcfce7');
  });
  it('exposes new surface tokens in dark theme', () => {
    expect(campDarkTheme.colors.surfaceWarm).toBe('#1c1917');
    expect(campDarkTheme.colors.dangerContainer).toBe('#7f1d1d');
    expect(campDarkTheme.colors.successContainer).toBe('#14532d');
  });
  it('overrides MD3 primary with waffle amber in light', () => {
    expect(campLightTheme.colors.primary).toBe('#b45309');
  });
  it('overrides MD3 primary with lighter amber in dark', () => {
    expect(campDarkTheme.colors.primary).toBe('#fcd34d');
  });
});
```

- [ ] **Step 2: Run test, verify it fails**

- [ ] **Step 3: Implement**

```typescript
import { MD3DarkTheme, MD3LightTheme, type MD3Theme } from 'react-native-paper';

export interface CampThemeColors extends MD3Theme['colors'] {
  surfaceWarm: string;
  dangerContainer: string;
  onDangerContainer: string;
  successContainer: string;
  onSuccessContainer: string;
}

export type CampTheme = MD3Theme & { colors: CampThemeColors };

export const campLightTheme: CampTheme = {
  ...MD3LightTheme,
  colors: {
    ...MD3LightTheme.colors,
    primary: '#b45309',
    onPrimary: '#ffffff',
    primaryContainer: '#fef3c7',
    onPrimaryContainer: '#451a03',
    secondary: '#365314',
    onSecondary: '#ffffff',
    secondaryContainer: '#ecfccb',
    onSecondaryContainer: '#1a2e05',
    tertiary: '#1d4ed8',
    onTertiary: '#ffffff',
    tertiaryContainer: '#dbeafe',
    onTertiaryContainer: '#1e3a8a',
    surfaceWarm: '#fffbeb',
    dangerContainer: '#fee2e2',
    onDangerContainer: '#7f1d1d',
    successContainer: '#dcfce7',
    onSuccessContainer: '#14532d',
  },
};

export const campDarkTheme: CampTheme = {
  ...MD3DarkTheme,
  colors: {
    ...MD3DarkTheme.colors,
    primary: '#fcd34d',
    onPrimary: '#451a03',
    primaryContainer: '#451a03',
    onPrimaryContainer: '#fef3c7',
    secondary: '#bef264',
    onSecondary: '#1a2e05',
    secondaryContainer: '#365314',
    onSecondaryContainer: '#ecfccb',
    tertiary: '#93c5fd',
    onTertiary: '#1e3a8a',
    tertiaryContainer: '#1e3a8a',
    onTertiaryContainer: '#dbeafe',
    surfaceWarm: '#1c1917',
    dangerContainer: '#7f1d1d',
    onDangerContainer: '#fee2e2',
    successContainer: '#14532d',
    onSuccessContainer: '#dcfce7',
  },
};
```

- [ ] **Step 4: Run test, verify it passes**

- [ ] **Step 5: Commit**

```bash
git add lib/theme/colors.ts __tests__/lib/theme/colors.test.ts
git commit -m "feat(theme): extend MD3 themes with camp tokens"
```

---

## Task 4: `lib/theme/typography.ts`

**Files:**
- Create: `lib/theme/typography.ts`

- [ ] **Step 1: Implement**

```typescript
import { configureFonts, MD3LightTheme } from 'react-native-paper';

const fontConfig = {
  headlineSmall: { ...MD3LightTheme.fonts.headlineSmall, letterSpacing: -0.4 },
  headlineMedium: { ...MD3LightTheme.fonts.headlineMedium, letterSpacing: -0.4 },
  bodyMedium: { ...MD3LightTheme.fonts.bodyMedium, lineHeight: 22 },
};

export const campFonts = configureFonts({ config: fontConfig, isV3: true });
```

- [ ] **Step 2: Commit**

```bash
git add lib/theme/typography.ts
git commit -m "feat(theme): adjust typography line-height and tracking"
```

---

## Task 5: `lib/theme/motion.ts`

**Files:**
- Create: `lib/theme/motion.ts`

- [ ] **Step 1: Implement**

```typescript
import { AccessibilityInfo } from 'react-native';
import { Easing } from 'react-native-reanimated';

export const motion = {
  stepTransitionMs: 280,
  stepCardMountMs: 240,
  stepCardMountDelayMs: 40,
  disabledBannerMs: 200,
  chipPressMs: 120,
  submitSuccessMs: 600,
  progressBitTweenMs: 200,
  progressBitPulseMs: 600,
  spring: { damping: 18, stiffness: 200, mass: 1 },
  easeOut: Easing.out(Easing.quad),
} as const;

let cachedReduceMotion: boolean | null = null;
export async function isReduceMotionEnabled(): Promise<boolean> {
  if (cachedReduceMotion !== null) return cachedReduceMotion;
  cachedReduceMotion = await AccessibilityInfo.isReduceMotionEnabled();
  return cachedReduceMotion;
}

export function __resetReduceMotionCache(): void {
  cachedReduceMotion = null;
}
```

- [ ] **Step 2: Commit**

```bash
git add lib/theme/motion.ts
git commit -m "feat(theme): add motion timing and spring constants"
```

---

## Task 6: Wire extended theme into `app/_layout.tsx`

**Files:**
- Modify: `app/_layout.tsx`

- [ ] **Step 1: Read current layout**

Run: `grep -n 'MD3LightTheme\|MD3DarkTheme\|PaperProvider' app/_layout.tsx`

- [ ] **Step 2: Swap imports + theme**

Replace `MD3LightTheme` / `MD3DarkTheme` imports with `campLightTheme` / `campDarkTheme` from `@/lib/theme/colors`. Import `campFonts` from `@/lib/theme/typography`. Compose `paperTheme` like:

```typescript
const paperTheme = colorScheme === 'dark'
  ? { ...campDarkTheme, fonts: campFonts }
  : { ...campLightTheme, fonts: campFonts };
```

- [ ] **Step 3: Smoke-test the app launches**

Run: `npm run ios` and verify no theme-related errors.

- [ ] **Step 4: Lint + typecheck**

Run: `npm run lint && npx tsc --noEmit`

- [ ] **Step 5: Commit**

```bash
git add app/_layout.tsx
git commit -m "feat(theme): wire camp themes into PaperProvider"
```

---

## Task 7: `lib/content/major-metros.ts`

**Files:**
- Create: `lib/content/major-metros.ts`
- Test: `__tests__/lib/content/major-metros.test.ts`

Curated metro list. Seeded list below is ~100 entries; **expand to ~150 before merge** by querying `profiles.home_city` distribution in production to identify any large existing member city missing from the seed.

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from 'vitest';
import { MAJOR_METROS } from '@/lib/content/major-metros';

describe('MAJOR_METROS', () => {
  it('contains at least 100 entries', () => {
    expect(MAJOR_METROS.length).toBeGreaterThanOrEqual(100);
  });
  it('each entry has non-empty name and region', () => {
    for (const m of MAJOR_METROS) {
      expect(m.name.length).toBeGreaterThan(0);
      expect(m.region.length).toBeGreaterThan(0);
    }
  });
  it('each entry has valid lat/lon', () => {
    for (const m of MAJOR_METROS) {
      expect(m.lat).toBeGreaterThanOrEqual(-90);
      expect(m.lat).toBeLessThanOrEqual(90);
      expect(m.lon).toBeGreaterThanOrEqual(-180);
      expect(m.lon).toBeLessThanOrEqual(180);
    }
  });
  it('names are unique', () => {
    const names = MAJOR_METROS.map((m) => m.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });
  it('includes San Francisco with SF alias', () => {
    const sf = MAJOR_METROS.find((m) => m.name === 'San Francisco');
    expect(sf?.aliases).toContain('SF');
  });
});
```

- [ ] **Step 2: Run test, verify it fails**

- [ ] **Step 3: Implement** — use the full seeded array from spec § 1.13. The seed entries are:

```typescript
export interface MajorMetro {
  name: string;
  region: string;
  lat: number;
  lon: number;
  aliases?: string[];
}

export const MAJOR_METROS: MajorMetro[] = [
  // US — top 50 metros
  { name: 'New York City', region: 'NY, USA', lat: 40.7128, lon: -74.006, aliases: ['NYC', 'New York'] },
  { name: 'Los Angeles', region: 'CA, USA', lat: 34.0522, lon: -118.2437, aliases: ['LA'] },
  { name: 'Chicago', region: 'IL, USA', lat: 41.8781, lon: -87.6298 },
  { name: 'Houston', region: 'TX, USA', lat: 29.7604, lon: -95.3698 },
  { name: 'Phoenix', region: 'AZ, USA', lat: 33.4484, lon: -112.074 },
  { name: 'Philadelphia', region: 'PA, USA', lat: 39.9526, lon: -75.1652 },
  { name: 'San Antonio', region: 'TX, USA', lat: 29.4241, lon: -98.4936 },
  { name: 'San Diego', region: 'CA, USA', lat: 32.7157, lon: -117.1611 },
  { name: 'Dallas', region: 'TX, USA', lat: 32.7767, lon: -96.797 },
  { name: 'San Jose', region: 'CA, USA', lat: 37.3382, lon: -121.8863, aliases: ['South Bay'] },
  { name: 'Austin', region: 'TX, USA', lat: 30.2672, lon: -97.7431 },
  { name: 'Jacksonville', region: 'FL, USA', lat: 30.3322, lon: -81.6557 },
  { name: 'Fort Worth', region: 'TX, USA', lat: 32.7555, lon: -97.3308 },
  { name: 'Columbus', region: 'OH, USA', lat: 39.9612, lon: -82.9988 },
  { name: 'Charlotte', region: 'NC, USA', lat: 35.2271, lon: -80.8431 },
  { name: 'San Francisco', region: 'CA, USA', lat: 37.7749, lon: -122.4194, aliases: ['SF', 'San Fran', 'Bay Area'] },
  { name: 'Indianapolis', region: 'IN, USA', lat: 39.7684, lon: -86.1581 },
  { name: 'Seattle', region: 'WA, USA', lat: 47.6062, lon: -122.3321 },
  { name: 'Denver', region: 'CO, USA', lat: 39.7392, lon: -104.9903 },
  { name: 'Washington', region: 'DC, USA', lat: 38.9072, lon: -77.0369, aliases: ['DC', 'Washington DC'] },
  { name: 'Boston', region: 'MA, USA', lat: 42.3601, lon: -71.0589 },
  { name: 'El Paso', region: 'TX, USA', lat: 31.7619, lon: -106.485 },
  { name: 'Nashville', region: 'TN, USA', lat: 36.1627, lon: -86.7816 },
  { name: 'Detroit', region: 'MI, USA', lat: 42.3314, lon: -83.0458 },
  { name: 'Oklahoma City', region: 'OK, USA', lat: 35.4676, lon: -97.5164 },
  { name: 'Portland', region: 'OR, USA', lat: 45.5152, lon: -122.6784, aliases: ['PDX'] },
  { name: 'Las Vegas', region: 'NV, USA', lat: 36.1699, lon: -115.1398, aliases: ['Vegas'] },
  { name: 'Memphis', region: 'TN, USA', lat: 35.1495, lon: -90.049 },
  { name: 'Louisville', region: 'KY, USA', lat: 38.2527, lon: -85.7585 },
  { name: 'Baltimore', region: 'MD, USA', lat: 39.2904, lon: -76.6122 },
  { name: 'Milwaukee', region: 'WI, USA', lat: 43.0389, lon: -87.9065 },
  { name: 'Albuquerque', region: 'NM, USA', lat: 35.0844, lon: -106.6504 },
  { name: 'Tucson', region: 'AZ, USA', lat: 32.2226, lon: -110.9747 },
  { name: 'Fresno', region: 'CA, USA', lat: 36.7378, lon: -119.7871 },
  { name: 'Sacramento', region: 'CA, USA', lat: 38.5816, lon: -121.4944 },
  { name: 'Kansas City', region: 'MO, USA', lat: 39.0997, lon: -94.5786 },
  { name: 'Mesa', region: 'AZ, USA', lat: 33.4152, lon: -111.8315 },
  { name: 'Atlanta', region: 'GA, USA', lat: 33.749, lon: -84.388, aliases: ['ATL'] },
  { name: 'Omaha', region: 'NE, USA', lat: 41.2565, lon: -95.9345 },
  { name: 'Colorado Springs', region: 'CO, USA', lat: 38.8339, lon: -104.8214 },
  { name: 'Raleigh', region: 'NC, USA', lat: 35.7796, lon: -78.6382 },
  { name: 'Miami', region: 'FL, USA', lat: 25.7617, lon: -80.1918 },
  { name: 'Oakland', region: 'CA, USA', lat: 37.8044, lon: -122.2712 },
  { name: 'Minneapolis', region: 'MN, USA', lat: 44.9778, lon: -93.265 },
  { name: 'Tulsa', region: 'OK, USA', lat: 36.154, lon: -95.9928 },
  { name: 'Cleveland', region: 'OH, USA', lat: 41.4993, lon: -81.6944 },
  { name: 'Wichita', region: 'KS, USA', lat: 37.6872, lon: -97.3301 },
  { name: 'New Orleans', region: 'LA, USA', lat: 29.9511, lon: -90.0715, aliases: ['NOLA'] },
  { name: 'Arlington', region: 'TX, USA', lat: 32.7357, lon: -97.1081 },
  { name: 'Honolulu', region: 'HI, USA', lat: 21.3099, lon: -157.8581 },
  // Burner-relevant US
  { name: 'Berkeley', region: 'CA, USA', lat: 37.8715, lon: -122.273 },
  { name: 'Reno', region: 'NV, USA', lat: 39.5296, lon: -119.8138 },
  { name: 'Salt Lake City', region: 'UT, USA', lat: 40.7608, lon: -111.891, aliases: ['SLC'] },
  { name: 'Boulder', region: 'CO, USA', lat: 40.015, lon: -105.2705 },
  { name: 'Brooklyn', region: 'NY, USA', lat: 40.6782, lon: -73.9442 },
  // Canada
  { name: 'Toronto', region: 'ON, Canada', lat: 43.6532, lon: -79.3832 },
  { name: 'Vancouver', region: 'BC, Canada', lat: 49.2827, lon: -123.1207 },
  { name: 'Montreal', region: 'QC, Canada', lat: 45.5017, lon: -73.5673 },
  { name: 'Calgary', region: 'AB, Canada', lat: 51.0447, lon: -114.0719 },
  { name: 'Ottawa', region: 'ON, Canada', lat: 45.4215, lon: -75.6972 },
  // Mexico & Latin America
  { name: 'Mexico City', region: 'Mexico', lat: 19.4326, lon: -99.1332, aliases: ['CDMX', 'DF'] },
  { name: 'Tulum', region: 'QR, Mexico', lat: 20.211, lon: -87.4654 },
  { name: 'São Paulo', region: 'Brazil', lat: -23.5505, lon: -46.6333 },
  { name: 'Rio de Janeiro', region: 'Brazil', lat: -22.9068, lon: -43.1729 },
  { name: 'Buenos Aires', region: 'Argentina', lat: -34.6037, lon: -58.3816 },
  // Europe
  { name: 'London', region: 'UK', lat: 51.5074, lon: -0.1278 },
  { name: 'Berlin', region: 'Germany', lat: 52.52, lon: 13.405 },
  { name: 'Paris', region: 'France', lat: 48.8566, lon: 2.3522 },
  { name: 'Amsterdam', region: 'Netherlands', lat: 52.3676, lon: 4.9041 },
  { name: 'Barcelona', region: 'Spain', lat: 41.3851, lon: 2.1734 },
  { name: 'Madrid', region: 'Spain', lat: 40.4168, lon: -3.7038 },
  { name: 'Lisbon', region: 'Portugal', lat: 38.7223, lon: -9.1393 },
  { name: 'Munich', region: 'Germany', lat: 48.1351, lon: 11.582 },
  { name: 'Rome', region: 'Italy', lat: 41.9028, lon: 12.4964 },
  { name: 'Milan', region: 'Italy', lat: 45.4642, lon: 9.19 },
  { name: 'Vienna', region: 'Austria', lat: 48.2082, lon: 16.3738 },
  { name: 'Zurich', region: 'Switzerland', lat: 47.3769, lon: 8.5417 },
  { name: 'Copenhagen', region: 'Denmark', lat: 55.6761, lon: 12.5683 },
  { name: 'Stockholm', region: 'Sweden', lat: 59.3293, lon: 18.0686 },
  { name: 'Oslo', region: 'Norway', lat: 59.9139, lon: 10.7522 },
  { name: 'Helsinki', region: 'Finland', lat: 60.1699, lon: 24.9384 },
  { name: 'Reykjavik', region: 'Iceland', lat: 64.1466, lon: -21.9426 },
  { name: 'Dublin', region: 'Ireland', lat: 53.3498, lon: -6.2603 },
  { name: 'Edinburgh', region: 'UK', lat: 55.9533, lon: -3.1883 },
  { name: 'Manchester', region: 'UK', lat: 53.4808, lon: -2.2426 },
  // Middle East & Africa
  { name: 'Tel Aviv', region: 'Israel', lat: 32.0853, lon: 34.7818 },
  { name: 'Dubai', region: 'UAE', lat: 25.2048, lon: 55.2708 },
  { name: 'Cape Town', region: 'South Africa', lat: -33.9249, lon: 18.4241 },
  { name: 'Johannesburg', region: 'South Africa', lat: -26.2041, lon: 28.0473 },
  // Asia & Oceania
  { name: 'Tokyo', region: 'Japan', lat: 35.6762, lon: 139.6503 },
  { name: 'Osaka', region: 'Japan', lat: 34.6937, lon: 135.5023 },
  { name: 'Seoul', region: 'South Korea', lat: 37.5665, lon: 126.978 },
  { name: 'Bangkok', region: 'Thailand', lat: 13.7563, lon: 100.5018 },
  { name: 'Singapore', region: 'Singapore', lat: 1.3521, lon: 103.8198 },
  { name: 'Hong Kong', region: 'Hong Kong', lat: 22.3193, lon: 114.1694 },
  { name: 'Taipei', region: 'Taiwan', lat: 25.033, lon: 121.5654 },
  { name: 'Mumbai', region: 'India', lat: 19.076, lon: 72.8777 },
  { name: 'Delhi', region: 'India', lat: 28.7041, lon: 77.1025 },
  { name: 'Bangalore', region: 'India', lat: 12.9716, lon: 77.5946 },
  { name: 'Sydney', region: 'Australia', lat: -33.8688, lon: 151.2093 },
  { name: 'Melbourne', region: 'Australia', lat: -37.8136, lon: 144.9631 },
  { name: 'Brisbane', region: 'Australia', lat: -27.4698, lon: 153.0251 },
  { name: 'Auckland', region: 'New Zealand', lat: -36.8485, lon: 174.7633 },
  { name: 'Wellington', region: 'New Zealand', lat: -41.2865, lon: 174.7762 },
];
```

- [ ] **Step 4: Run test, verify it passes**

- [ ] **Step 5: Commit**

```bash
git add lib/content/major-metros.ts __tests__/lib/content/major-metros.test.ts
git commit -m "feat(content): seed MAJOR_METROS list for city autocomplete"
```

---

## Task 8: `lib/content/ten-principles.ts`

**Files:**
- Create: `lib/content/ten-principles.ts`

Verbatim 10 Principles text for the modal. Wording is locked per the brainstorming constraints.

- [ ] **Step 1: Implement** — full `TEN_PRINCIPLES` array with all 10 entries from spec § 2.4. Each entry has `{ title: string; body: string }`. Source: https://burningman.org/about/10-principles/. See spec for verbatim text.

```typescript
export interface Principle { title: string; body: string; }

export const TEN_PRINCIPLES: Principle[] = [
  { title: 'Radical Inclusion', body: "Anyone may be a part of Burning Man. We welcome and respect the stranger. No prerequisites exist for participation in our community." },
  { title: 'Gifting', body: "Burning Man is devoted to acts of gift giving. The value of a gift is unconditional. Gifting does not contemplate a return or an exchange for something of equal value." },
  { title: 'Decommodification', body: "In order to preserve the spirit of gifting, our community seeks to create social environments that are unmediated by commercial sponsorships, transactions, or advertising. We stand ready to protect our culture from such exploitation. We resist the substitution of consumption for participatory experience." },
  { title: 'Radical Self-reliance', body: "Burning Man encourages the individual to discover, exercise and rely on their inner resources." },
  { title: 'Radical Self-expression', body: "Radical self-expression arises from the unique gifts of the individual. No one other than the individual or a collaborating group can determine its content. It is offered as a gift to others. In this spirit, the giver should respect the rights and liberties of the recipient." },
  { title: 'Communal Effort', body: "Our community values creative cooperation and collaboration. We strive to produce, promote and protect social networks, public spaces, works of art, and methods of communication that support such interaction." },
  { title: 'Civic Responsibility', body: "We value civil society. Community members who organize events should assume responsibility for public welfare and endeavor to communicate civic responsibilities to participants. They must also assume responsibility for conducting events in accordance with local, state and federal laws." },
  { title: 'Leaving No Trace', body: "Our community respects the environment. We are committed to leaving no physical trace of our activities wherever we gather. We clean up after ourselves and endeavor, whenever possible, to leave such places in a better state than when we found them." },
  { title: 'Participation', body: "Our community is committed to a radically participatory ethic. We believe that transformative change, whether in the individual or in society, can occur only through the medium of deeply personal participation. We achieve being through doing. Everyone is invited to work. Everyone is invited to play. We make the world real through actions that open the heart." },
  { title: 'Immediacy', body: "Immediate experience is, in many ways, the most important touchstone of value in our culture. We seek to overcome barriers that stand between us and a recognition of our inner selves, the reality of those around us, participation in society, and contact with a natural world exceeding human powers. No idea can substitute for this experience." },
];

export const TEN_PRINCIPLES_SOURCE_URL = 'https://burningman.org/about/10-principles/';
```

- [ ] **Step 2: Commit**

```bash
git add lib/content/ten-principles.ts
git commit -m "feat(content): add verbatim 10 Principles for modal"
```

---

## Task 9: `lib/content/applicant-copy.ts`

**Files:**
- Create: `lib/content/applicant-copy.ts`

Single source for all Friendly-Crafty wizard copy. Use the full content from spec § 4 — headers, subheads, helpers, disabled banners, autosave labels, menu items, error messages, etc.

- [ ] **Step 1: Implement**

```typescript
/** Single source for all wizard copy in Friendly-Crafty tone. */

export const STEP_COPY = {
  basics: {
    icon: 'account-outline',
    title: "Let's start with the basics",
    subtitle: "30 seconds. We use this to reach you.",
    phoneHelper: "We only text you when something matters — interview, decisions, build week.",
    cityHelper: "Optional. Helps us coordinate rides + know where the camp is coming from.",
    emailHelper: "Tied to your sign-in. Can't be changed here.",
  },
  story: {
    icon: 'pencil-outline',
    title: 'Tell us your story',
    subtitle: 'Why do you want to be part of Waffles & House?',
    essayHelper: "No pressure — first thought, best thought. We're looking for fit, not poetry.",
  },
  background: {
    icon: 'compass-outline',
    title: "How'd you find us?",
    subtitle: 'Two quick questions about where you’re coming from.',
  },
  camp: {
    icon: 'tent',
    title: "Where you'll lay your head",
    subtitle: 'Shelter and ticket — we coordinate logistics around these.',
    matesHelper: "Who you're sharing with, if anyone. Optional.",
  },
  contribute: {
    icon: 'hammer',
    title: 'How will you pitch in?',
    subtitle: 'Camps are built and broken down by hand. Most members help with one.',
    buildSkillsHelper: "Pick any that fit. We're flexible — you'll be on a crew either way.",
    strikeSkillsHelper: 'Same here — pick any that fit.',
  },
  review: {
    icon: 'check-circle-outline',
    title: 'Look good?',
    subtitle: 'A quick check before you send it off.',
    submit: 'Send it ✨',
    editLink: '← Edit any answer',
  },
} as const;

export const DISABLED_REASONS = {
  essayTooShort: (chars: number) =>
    `Continue once you've added at least 50 characters. You're at ${chars}.`,
  pickAtLeastOne: 'Pick at least one option to keep going.',
  phoneInvalid: 'Phone needs to look like a phone number.',
  nameRequired: 'We need your name to continue.',
  pickShelterAndTicket: 'Pick your shelter type and ticket status to continue.',
  pickBuildDateAndSkill: 'Pick a build arrival date and at least one skill.',
  pickStrikeDateAndSkill: 'Pick a strike departure date and at least one skill.',
  agreePrinciples: 'Agree to the 10 Principles to send.',
} as const;

export const PROGRESS_LABELS = {
  total: 6,
  timeEstimate: '~5 min total',
  almostDone: "You're almost done",
} as const;

export const HEADER_MENU = {
  saveAndExit: 'Save and finish later',
  signOut: 'Sign out',
  deleteDraft: 'Delete draft',
  deleteDraftConfirm: 'Delete your draft? This can’t be undone.',
} as const;

export const AUTOSAVE_LABELS = {
  idle: '',
  saving: 'Saving…',
  saved: 'Draft saved',
  error: 'Save failed — tap to retry',
} as const;

export const SUBMIT_FAILED_MSG = 'Couldn’t send your application. Tap to try again.';
export const SAVE_FAILED_MSG = 'Couldn’t save your changes.';
export const CITY_NO_METRO_NEARBY =
  'No major metros found near that location. Try a larger city you live near, or leave blank.';
```

- [ ] **Step 2: Commit**

```bash
git add lib/content/applicant-copy.ts
git commit -m "feat(content): centralize Friendly-Crafty wizard copy"
```

---

## Task 10: `lib/content/status-imagery.ts`

**Files:**
- Create: `lib/content/status-imagery.ts`

Re-export the existing `STATUS_IMAGES` literal from `app/(applicant)/status.tsx` as a typed module, plus export `SUBMIT_SUCCESS_IMAGE` for the wizard submit-success state.

- [ ] **Step 1: Implement**

```typescript
import type { ApplicationStatus } from '@/types/auth';

export const STATUS_IMAGES: Record<ApplicationStatus, ReturnType<typeof require>> = {
  none: require('@/assets/images/camp/cat-stuff.png'),
  draft: require('@/assets/images/camp/cat-stuff.png'),
  pending: require('@/assets/images/camp/leggo-my-ego.png'),
  invite_sent: require('@/assets/images/camp/leggo-my-ego.png'),
  interview_scheduled: require('@/assets/images/camp/fancy-cat.png'),
  interviewed: require('@/assets/images/camp/disco-cat.png'),
  approved: require('@/assets/images/camp/waffle-eyes-cat.png'),
  rejected: require('@/assets/images/camp/fire-cat.jpg'),
  waitlisted: require('@/assets/images/camp/laser-cat-green.png'),
};

export const SUBMIT_SUCCESS_IMAGE = require('@/assets/images/camp/waffle-eyes-cat.png');
```

- [ ] **Step 2: Commit**

```bash
git add lib/content/status-imagery.ts
git commit -m "feat(content): extract STATUS_IMAGES to typed module"
```

---

## Task 11: `hooks/use-step-validation.ts`

**Files:**
- Create: `hooks/use-step-validation.ts`
- Test: `__tests__/hooks/use-step-validation.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
import { renderHook } from '@testing-library/react-native';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { useStepValidation } from '@/hooks/use-step-validation';

describe('useStepValidation', () => {
  const schema = z.object({
    name: z.string().min(1, 'Name required'),
    age: z.number().min(18, 'Must be 18'),
  });

  it('returns canAdvance: true when data passes', () => {
    const { result } = renderHook(() => useStepValidation(schema, { name: 'Nick', age: 30 }));
    expect(result.current.canAdvance).toBe(true);
    expect(result.current.errors).toEqual({});
    expect(result.current.firstError).toBeUndefined();
  });
  it('returns errors when data fails', () => {
    const { result } = renderHook(() => useStepValidation(schema, { name: '', age: 17 }));
    expect(result.current.canAdvance).toBe(false);
    expect(result.current.errors).toEqual({ name: 'Name required', age: 'Must be 18' });
  });
  it('firstError matches first failing field in declaration order', () => {
    const { result } = renderHook(() => useStepValidation(schema, { name: '', age: 17 }));
    expect(result.current.firstError).toBe('Name required');
  });
  it('validate() returns current canAdvance', () => {
    const { result } = renderHook(() => useStepValidation(schema, { name: 'Nick', age: 30 }));
    expect(result.current.validate()).toBe(true);
  });
});
```

- [ ] **Step 2: Run test, verify it fails**

- [ ] **Step 3: Implement**

```typescript
import { useCallback, useMemo } from 'react';
import type { z } from 'zod';

export interface StepValidationResult {
  canAdvance: boolean;
  errors: Record<string, string>;
  firstError: string | undefined;
  validate: () => boolean;
}

export function useStepValidation<S extends z.ZodTypeAny>(schema: S, formData: unknown): StepValidationResult {
  const { canAdvance, errors, firstError } = useMemo(() => {
    const parsed = schema.safeParse(formData);
    if (parsed.success) return { canAdvance: true as const, errors: {}, firstError: undefined };
    const errs: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path.join('.') || '_root';
      if (!(path in errs)) errs[path] = issue.message;
    }
    const firstKey = parsed.error.issues[0]?.path.join('.') || '_root';
    return { canAdvance: false as const, errors: errs, firstError: errs[firstKey] };
  }, [schema, formData]);

  const validate = useCallback(() => canAdvance, [canAdvance]);
  return { canAdvance, errors, firstError, validate };
}
```

- [ ] **Step 4: Run test, verify it passes**

- [ ] **Step 5: Commit**

```bash
git add hooks/use-step-validation.ts __tests__/hooks/use-step-validation.test.ts
git commit -m "feat(hooks): add useStepValidation Zod-driven gate"
```

---

## Task 12: `components/forms/FieldLabel.tsx`

**Files:**
- Create: `components/forms/FieldLabel.tsx`
- Test: `__tests__/components/forms/field-label.test.tsx`

- [ ] **Step 1: Test**

```typescript
import { render, screen } from '@testing-library/react-native';
import { describe, expect, it } from 'vitest';
import FieldLabel from '@/components/forms/FieldLabel';

describe('FieldLabel', () => {
  it('renders label', () => {
    render(<FieldLabel label="First name" />);
    expect(screen.getByText('First name')).toBeTruthy();
  });
  it('renders required asterisk', () => {
    render(<FieldLabel label="First name" required />);
    expect(screen.getByText('*')).toBeTruthy();
  });
  it('shows helper text', () => {
    render(<FieldLabel label="Phone" helperText="We only text you when it matters." />);
    expect(screen.getByText(/we only text you/i)).toBeTruthy();
  });
  it('shows error text', () => {
    render(<FieldLabel label="Phone" errorText="Phone needs to look like a phone number." />);
    expect(screen.getByText(/look like a phone number/i)).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run test, verify it fails**

- [ ] **Step 3: Implement**

```tsx
import { StyleSheet, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';

export interface FieldLabelProps {
  label: string;
  required?: boolean;
  helperText?: string;
  errorText?: string;
}

export default function FieldLabel({ label, required, helperText, errorText }: FieldLabelProps) {
  const theme = useTheme();
  return (
    <View>
      <View style={styles.row}>
        <Text variant="labelMedium" style={{ color: theme.colors.onSurface }}>{label}</Text>
        {required && <Text variant="labelMedium" style={{ color: theme.colors.error, marginLeft: 2 }}>*</Text>}
      </View>
      {errorText ? (
        <Text variant="labelSmall" style={{ color: theme.colors.error, marginTop: 2 }}>{errorText}</Text>
      ) : helperText ? (
        <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}>{helperText}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center' } });
```

- [ ] **Step 4: Run test, verify it passes**

- [ ] **Step 5: Commit**

```bash
git add components/forms/FieldLabel.tsx __tests__/components/forms/field-label.test.tsx
git commit -m "feat(forms): add FieldLabel primitive"
```

---

## Task 13: `components/forms/FormTextInput.tsx` (autofill mapping)

**Files:**
- Create: `components/forms/FormTextInput.tsx`
- Test: `__tests__/components/forms/form-text-input.test.tsx`

- [ ] **Step 1: Test**

```typescript
import { render } from '@testing-library/react-native';
import { describe, expect, it } from 'vitest';
import FormTextInput from '@/components/forms/FormTextInput';

describe('FormTextInput autofill mapping', () => {
  it('maps given-name', () => {
    const { getByTestId } = render(<FormTextInput testID="input" label="First name" autofill="given-name" />);
    const input = getByTestId('input');
    expect(input.props.autoComplete).toBe('name-given');
    expect(input.props.textContentType).toBe('givenName');
    expect(input.props.autoCapitalize).toBe('words');
    expect(input.props.autoCorrect).toBe(false);
  });
  it('maps tel', () => {
    const { getByTestId } = render(<FormTextInput testID="input" label="Phone" autofill="tel" />);
    const input = getByTestId('input');
    expect(input.props.autoComplete).toBe('tel');
    expect(input.props.textContentType).toBe('telephoneNumber');
    expect(input.props.keyboardType).toBe('phone-pad');
  });
  it('maps address-city', () => {
    const { getByTestId } = render(<FormTextInput testID="input" label="City" autofill="address-city" />);
    const input = getByTestId('input');
    expect(input.props.autoComplete).toBe('postal-address-locality');
    expect(input.props.textContentType).toBe('addressCity');
  });
  it('maps one-time-code', () => {
    const { getByTestId } = render(<FormTextInput testID="input" label="Code" autofill="one-time-code" />);
    const input = getByTestId('input');
    expect(input.props.autoComplete).toBe('sms-otp');
    expect(input.props.textContentType).toBe('oneTimeCode');
    expect(input.props.keyboardType).toBe('number-pad');
  });
  it('omits autofill props when autofill is not set', () => {
    const { getByTestId } = render(<FormTextInput testID="input" label="Other" />);
    expect(getByTestId('input').props.autoComplete).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test, verify it fails**

- [ ] **Step 3: Implement** — use the full autofill role matrix from spec § 1.3.

```tsx
import { TextInput, type TextInputProps as PaperTextInputProps } from 'react-native-paper';

export type Autofill = 'given-name' | 'family-name' | 'tel' | 'email' | 'name' | 'address-city' | 'one-time-code';

export interface FormTextInputProps extends Omit<PaperTextInputProps, 'autoComplete' | 'textContentType'> {
  autofill?: Autofill;
}

const AUTOFILL_MAP = {
  'given-name':    { autoComplete: 'name-given',     textContentType: 'givenName',       autoCapitalize: 'words', autoCorrect: false, spellCheck: false, importantForAutofill: 'yes' },
  'family-name':   { autoComplete: 'name-family',    textContentType: 'familyName',      autoCapitalize: 'words', autoCorrect: false, spellCheck: false, importantForAutofill: 'yes' },
  'tel':           { autoComplete: 'tel',            textContentType: 'telephoneNumber', keyboardType: 'phone-pad', autoCapitalize: 'none', autoCorrect: false, spellCheck: false, importantForAutofill: 'yes' },
  'email':         { autoComplete: 'email',          textContentType: 'emailAddress',    keyboardType: 'email-address', autoCapitalize: 'none', autoCorrect: false, spellCheck: false, importantForAutofill: 'yes' },
  'name':          { autoComplete: 'name',           textContentType: 'name',            autoCapitalize: 'words', autoCorrect: false, spellCheck: false, importantForAutofill: 'yes' },
  'address-city':  { autoComplete: 'postal-address-locality', textContentType: 'addressCity', autoCapitalize: 'words', autoCorrect: false, spellCheck: false, importantForAutofill: 'yes' },
  'one-time-code': { autoComplete: 'sms-otp',        textContentType: 'oneTimeCode',     keyboardType: 'number-pad', autoCapitalize: 'none', autoCorrect: false, spellCheck: false, importantForAutofill: 'yes' },
} as const;

export default function FormTextInput({ autofill, mode = 'outlined', ...rest }: FormTextInputProps) {
  const autofillProps = autofill ? AUTOFILL_MAP[autofill] : {};
  return <TextInput mode={mode} {...autofillProps} {...rest} />;
}
```

- [ ] **Step 4: Run test, verify it passes**

- [ ] **Step 5: Commit**

```bash
git add components/forms/FormTextInput.tsx __tests__/components/forms/form-text-input.test.tsx
git commit -m "feat(forms): add FormTextInput with autofill role mapping"
```

---

## Task 14: `components/forms/ChipGroup.tsx`

**Files:**
- Create: `components/forms/ChipGroup.tsx`
- Test: `__tests__/components/forms/chip-group.test.tsx`

- [ ] **Step 1: Test**

```typescript
import { fireEvent, render, screen } from '@testing-library/react-native';
import { describe, expect, it, vi } from 'vitest';
import ChipGroup from '@/components/forms/ChipGroup';

describe('ChipGroup', () => {
  const options = [
    { value: 'a', label: 'Option A' },
    { value: 'b', label: 'Option B' },
  ];
  it('renders all options', () => {
    render(<ChipGroup options={options} value="" onChange={() => {}} />);
    expect(screen.getByText('Option A')).toBeTruthy();
    expect(screen.getByText('Option B')).toBeTruthy();
  });
  it('calls onChange with selected value', () => {
    const onChange = vi.fn();
    render(<ChipGroup options={options} value="" onChange={onChange} />);
    fireEvent.press(screen.getByText('Option A'));
    expect(onChange).toHaveBeenCalledWith('a');
  });
});
```

- [ ] **Step 2: Run test, verify it fails**

- [ ] **Step 3: Implement**

```tsx
import { StyleSheet, View } from 'react-native';
import { Chip } from 'react-native-paper';

export interface ChipOption { value: string; label: string; }
export interface ChipGroupProps {
  options: ReadonlyArray<ChipOption>;
  value: string;
  onChange: (value: string) => void;
}

export default function ChipGroup({ options, value, onChange }: ChipGroupProps) {
  return (
    <View style={styles.row}>
      {options.map((opt) => (
        <Chip
          key={opt.value}
          selected={value.toLowerCase() === opt.value.toLowerCase()}
          onPress={() => onChange(opt.value)}
          showSelectedOverlay
        >
          {opt.label}
        </Chip>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } });
```

- [ ] **Step 4: Run test, verify it passes**

- [ ] **Step 5: Commit**

```bash
git add components/forms/ChipGroup.tsx __tests__/components/forms/chip-group.test.tsx
git commit -m "feat(forms): add ChipGroup primitive"
```

---

## Task 15: `components/forms/MultiChipGroup.tsx`

**Files:**
- Create: `components/forms/MultiChipGroup.tsx`
- Test: `__tests__/components/forms/multi-chip-group.test.tsx`

- [ ] **Step 1: Test**

```typescript
import { fireEvent, render } from '@testing-library/react-native';
import { describe, expect, it, vi } from 'vitest';
import MultiChipGroup from '@/components/forms/MultiChipGroup';

describe('MultiChipGroup', () => {
  const skills = ['Carpentry', 'Cooking', 'Welding'];
  it('renders all options', () => {
    const { getByText } = render(<MultiChipGroup options={skills} value={[]} onChange={() => {}} />);
    expect(getByText('Carpentry')).toBeTruthy();
  });
  it('adds selection on tap', () => {
    const onChange = vi.fn();
    const { getByText } = render(<MultiChipGroup options={skills} value={['Carpentry']} onChange={onChange} />);
    fireEvent.press(getByText('Cooking'));
    expect(onChange).toHaveBeenCalledWith(['Carpentry', 'Cooking']);
  });
  it('removes selection on tap when already selected', () => {
    const onChange = vi.fn();
    const { getByText } = render(<MultiChipGroup options={skills} value={['Carpentry', 'Cooking']} onChange={onChange} />);
    fireEvent.press(getByText('Carpentry'));
    expect(onChange).toHaveBeenCalledWith(['Cooking']);
  });
  it('serializes value[] to comma-joined string', () => {
    expect(MultiChipGroup.serialize(['Carpentry', 'Cooking'])).toBe('Carpentry,Cooking');
    expect(MultiChipGroup.serialize([])).toBe('');
  });
  it('parses comma-joined string', () => {
    expect(MultiChipGroup.parse('Carpentry,Cooking')).toEqual(['Carpentry', 'Cooking']);
    expect(MultiChipGroup.parse('')).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test, verify it fails**

- [ ] **Step 3: Implement**

```tsx
import { StyleSheet, View } from 'react-native';
import { Chip } from 'react-native-paper';

export interface MultiChipGroupProps {
  options: ReadonlyArray<string>;
  value: string[];
  onChange: (value: string[]) => void;
}

function MultiChipGroup({ options, value, onChange }: MultiChipGroupProps) {
  return (
    <View style={styles.row}>
      {options.map((opt) => {
        const selected = value.includes(opt);
        return (
          <Chip
            key={opt}
            selected={selected}
            onPress={() => onChange(selected ? value.filter((v) => v !== opt) : [...value, opt])}
            showSelectedOverlay
          >
            {opt}
          </Chip>
        );
      })}
    </View>
  );
}

MultiChipGroup.serialize = (value: string[]): string => value.join(',');
MultiChipGroup.parse = (value: string | undefined): string[] => (value ? value.split(',').filter(Boolean) : []);

export default MultiChipGroup;

const styles = StyleSheet.create({ row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } });
```

- [ ] **Step 4: Run test, verify it passes**

- [ ] **Step 5: Commit**

```bash
git add components/forms/MultiChipGroup.tsx __tests__/components/forms/multi-chip-group.test.tsx
git commit -m "feat(forms): add MultiChipGroup with serialize/parse"
```

---

## Task 16: `components/forms/StepCard.tsx`

**Files:**
- Create: `components/forms/StepCard.tsx`
- Test: `__tests__/components/forms/step-card.test.tsx`

- [ ] **Step 1: Test**

```typescript
import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { describe, expect, it } from 'vitest';
import StepCard from '@/components/forms/StepCard';

describe('StepCard', () => {
  it('renders title, subtitle, children', () => {
    render(<StepCard icon="account-outline" title="Basics" subtitle="30 seconds"><Text>body</Text></StepCard>);
    expect(screen.getByText('Basics')).toBeTruthy();
    expect(screen.getByText('30 seconds')).toBeTruthy();
    expect(screen.getByText('body')).toBeTruthy();
  });
  it('omits subtitle when not provided', () => {
    render(<StepCard icon="account-outline" title="Basics"><Text>body</Text></StepCard>);
    expect(screen.getByText('Basics')).toBeTruthy();
  });
  it('renders footer slot', () => {
    render(<StepCard icon="account-outline" title="Basics" footer={<Text>footer text</Text>}><Text>body</Text></StepCard>);
    expect(screen.getByText('footer text')).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run test, verify it fails**

- [ ] **Step 3: Implement**

```tsx
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Card, Icon, Text, useTheme } from 'react-native-paper';

export interface StepCardProps {
  icon: string;
  title: string;
  subtitle?: string;
  footer?: ReactNode;
  children: ReactNode;
}

export default function StepCard({ icon, title, subtitle, footer, children }: StepCardProps) {
  const theme = useTheme();
  return (
    <Card>
      <Card.Content>
        <View style={styles.header}>
          <View style={[styles.iconChip, { backgroundColor: theme.colors.primaryContainer }]}>
            <Icon source={icon} size={20} color={theme.colors.onPrimaryContainer} />
          </View>
          <View style={styles.headerText}>
            <Text variant="titleMedium" style={{ color: theme.colors.onSurface, fontWeight: '600' }}>{title}</Text>
            {subtitle && <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{subtitle}</Text>}
          </View>
        </View>
        <View style={styles.body}>{children}</View>
        {footer && <View style={styles.footer}>{footer}</View>}
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  iconChip: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1 },
  body: { gap: 12 },
  footer: { marginTop: 12 },
});
```

- [ ] **Step 4: Run test, verify it passes**

- [ ] **Step 5: Commit**

```bash
git add components/forms/StepCard.tsx __tests__/components/forms/step-card.test.tsx
git commit -m "feat(forms): add StepCard primitive"
```

---

## Task 17: `components/forms/NoticeCard.tsx`

**Files:**
- Create: `components/forms/NoticeCard.tsx`
- Test: `__tests__/components/forms/notice-card.test.tsx`

- [ ] **Step 1: Test**

```typescript
import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { describe, expect, it } from 'vitest';
import NoticeCard from '@/components/forms/NoticeCard';

describe('NoticeCard', () => {
  it('renders title and body for each variant', () => {
    for (const variant of ['info', 'success', 'warn', 'danger'] as const) {
      const { unmount } = render(
        <NoticeCard variant={variant} title={`${variant} title`}>
          <Text>{`${variant} body`}</Text>
        </NoticeCard>,
      );
      expect(screen.getByText(`${variant} title`)).toBeTruthy();
      expect(screen.getByText(`${variant} body`)).toBeTruthy();
      unmount();
    }
  });
  it('omits title when not provided', () => {
    render(<NoticeCard variant="info"><Text>just body</Text></NoticeCard>);
    expect(screen.getByText('just body')).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run test, verify it fails**

- [ ] **Step 3: Implement**

```tsx
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import type { CampThemeColors } from '@/lib/theme/colors';

export type NoticeVariant = 'info' | 'success' | 'warn' | 'danger';

export interface NoticeCardProps {
  variant: NoticeVariant;
  title?: string;
  children: ReactNode;
}

const VARIANT_TO_TOKEN: Record<NoticeVariant, { bg: keyof CampThemeColors; fg: keyof CampThemeColors }> = {
  info: { bg: 'tertiaryContainer', fg: 'onTertiaryContainer' },
  success: { bg: 'successContainer', fg: 'onSuccessContainer' },
  warn: { bg: 'primaryContainer', fg: 'onPrimaryContainer' },
  danger: { bg: 'dangerContainer', fg: 'onDangerContainer' },
};

export default function NoticeCard({ variant, title, children }: NoticeCardProps) {
  const theme = useTheme();
  const colors = theme.colors as unknown as CampThemeColors;
  const tokens = VARIANT_TO_TOKEN[variant];
  const bg = colors[tokens.bg] as string;
  const fg = colors[tokens.fg] as string;
  return (
    <View style={[styles.root, { backgroundColor: bg }]}>
      {title && <Text variant="titleSmall" style={{ color: fg, marginBottom: 4 }}>{title}</Text>}
      <View>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({ root: { borderRadius: 12, padding: 12 } });
```

- [ ] **Step 4: Run test, verify it passes**

- [ ] **Step 5: Commit**

```bash
git add components/forms/NoticeCard.tsx __tests__/components/forms/notice-card.test.tsx
git commit -m "feat(forms): add NoticeCard with 4 variants"
```

---

## Task 18: `components/forms/ChecklistRow.tsx`

**Files:**
- Create: `components/forms/ChecklistRow.tsx`
- Test: `__tests__/components/forms/checklist-row.test.tsx`

- [ ] **Step 1: Test**

```typescript
import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { describe, expect, it } from 'vitest';
import ChecklistRow from '@/components/forms/ChecklistRow';

describe('ChecklistRow', () => {
  it('renders children alongside a bullet', () => {
    render(<ChecklistRow><Text>Be there for build week</Text></ChecklistRow>);
    expect(screen.getByText('Be there for build week')).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run test, verify it fails**

- [ ] **Step 3: Implement**

```tsx
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from 'react-native-paper';

export interface ChecklistRowProps { children: ReactNode; }

export default function ChecklistRow({ children }: ChecklistRowProps) {
  const theme = useTheme();
  return (
    <View style={styles.row}>
      <View style={[styles.dot, { backgroundColor: theme.colors.primary }]} />
      <View style={styles.body}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 7 },
  body: { flex: 1 },
});
```

- [ ] **Step 4: Run test, verify it passes**

- [ ] **Step 5: Commit**

```bash
git add components/forms/ChecklistRow.tsx __tests__/components/forms/checklist-row.test.tsx
git commit -m "feat(forms): add ChecklistRow primitive"
```

---

## Task 19: `components/forms/DateGridPicker.tsx`

**Files:**
- Create: `components/forms/DateGridPicker.tsx`
- Test: `__tests__/components/forms/date-grid-picker.test.tsx`

- [ ] **Step 1: Test**

```typescript
import { fireEvent, render } from '@testing-library/react-native';
import { describe, expect, it, vi } from 'vitest';
import DateGridPicker from '@/components/forms/DateGridPicker';

describe('DateGridPicker', () => {
  const options = [
    { value: '2026-08-24', label: 'Monday, August 24' },
    { value: '2026-08-25', label: 'Tuesday, August 25' },
  ];
  it('renders trigger with placeholder', () => {
    const { getByText } = render(<DateGridPicker options={options} value="" onChange={() => {}} placeholder="Pick a date" />);
    expect(getByText('Pick a date')).toBeTruthy();
  });
  it('renders selected label', () => {
    const { getByText } = render(<DateGridPicker options={options} value="2026-08-25" onChange={() => {}} placeholder="Pick" />);
    expect(getByText('Tuesday, August 25')).toBeTruthy();
  });
  it('opens sheet and fires onChange', () => {
    const onChange = vi.fn();
    const { getByText } = render(<DateGridPicker options={options} value="" onChange={onChange} placeholder="Pick a date" />);
    fireEvent.press(getByText('Pick a date'));
    fireEvent.press(getByText('Monday, August 24'));
    expect(onChange).toHaveBeenCalledWith('2026-08-24');
  });
});
```

- [ ] **Step 2: Run test, verify it fails**

- [ ] **Step 3: Implement**

```tsx
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, Modal, Portal, Text, useTheme } from 'react-native-paper';

export interface DateOption { value: string; label: string; }

export interface DateGridPickerProps {
  options: ReadonlyArray<DateOption>;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}

export default function DateGridPicker({ options, value, onChange, placeholder }: DateGridPickerProps) {
  const [open, setOpen] = useState(false);
  const theme = useTheme();
  const selectedLabel = options.find((o) => o.value === value)?.label ?? placeholder;
  return (
    <View>
      <Button mode="outlined" icon="calendar" onPress={() => setOpen(true)} contentStyle={styles.btnContent}>
        {selectedLabel}
      </Button>
      <Portal>
        <Modal visible={open} onDismiss={() => setOpen(false)} contentContainerStyle={[styles.sheet, { backgroundColor: theme.colors.surface }]}>
          <Text variant="titleMedium" style={[styles.sheetTitle, { color: theme.colors.onSurface }]}>{placeholder}</Text>
          {options.map((opt) => (
            <Pressable
              key={opt.value}
              onPress={() => { onChange(opt.value); setOpen(false); }}
              style={({ pressed }) => [styles.dateRow, {
                backgroundColor: pressed || value === opt.value ? theme.colors.primaryContainer : 'transparent',
                borderColor: theme.colors.outlineVariant,
              }]}
            >
              <Text variant="bodyLarge" style={{ color: theme.colors.onSurface }}>{opt.label}</Text>
            </Pressable>
          ))}
        </Modal>
      </Portal>
    </View>
  );
}

const styles = StyleSheet.create({
  btnContent: { justifyContent: 'flex-start' },
  sheet: { margin: 16, borderRadius: 16, padding: 16, gap: 8 },
  sheetTitle: { marginBottom: 8 },
  dateRow: { padding: 14, borderRadius: 12, borderWidth: 1 },
});
```

- [ ] **Step 4: Run test, verify it passes**

- [ ] **Step 5: Commit**

```bash
git add components/forms/DateGridPicker.tsx __tests__/components/forms/date-grid-picker.test.tsx
git commit -m "feat(forms): add DateGridPicker bottom-sheet"
```

---

## Task 20: `components/forms/WizardShell.tsx`

**Files:**
- Create: `components/forms/WizardShell.tsx`
- Test: `__tests__/components/forms/wizard-shell.test.tsx`

The wizard skeleton: sticky header (progress bits, step label, time anchor, autosave pill, kebab menu), keyboard-avoiding body, sticky footer (Back / Continue + disabled banner). Per spec § 1.1.

- [ ] **Step 1: Test**

```typescript
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { describe, expect, it, vi } from 'vitest';
import WizardShell from '@/components/forms/WizardShell';

const steps = [
  { id: 'basics', label: 'Basics', icon: 'account-outline' },
  { id: 'story', label: 'Story', icon: 'pencil-outline' },
];
const baseProps = {
  steps,
  currentStepIndex: 0,
  canAdvance: true,
  autoSaveStatus: 'idle' as const,
  isFirstStep: true,
  isLastStep: false,
  onBack: vi.fn(),
  onContinue: vi.fn(),
  onSubmit: vi.fn(),
  onSaveAndExit: vi.fn(),
  onSignOut: vi.fn(),
  onDeleteDraft: vi.fn(),
};

describe('WizardShell', () => {
  it('renders current step label', () => {
    render(<WizardShell {...baseProps}><Text>step body</Text></WizardShell>);
    expect(screen.getByText(/Step 1 of 2 · Basics/)).toBeTruthy();
  });
  it('hides Back on first step', () => {
    render(<WizardShell {...baseProps}><Text>body</Text></WizardShell>);
    expect(screen.queryByText(/back/i)).toBeNull();
  });
  it('shows Continue when not last step', () => {
    render(<WizardShell {...baseProps}><Text>body</Text></WizardShell>);
    expect(screen.getByText('Continue →')).toBeTruthy();
  });
  it('shows Submit when last step', () => {
    render(<WizardShell {...baseProps} isLastStep currentStepIndex={1}><Text>body</Text></WizardShell>);
    expect(screen.getByText(/Send it/)).toBeTruthy();
  });
  it('shows disabledReason banner when canAdvance is false', () => {
    render(<WizardShell {...baseProps} canAdvance={false} disabledReason="Need 50 chars"><Text>body</Text></WizardShell>);
    expect(screen.getByText('Need 50 chars')).toBeTruthy();
  });
  it('fires onContinue when Continue tapped', () => {
    const onContinue = vi.fn();
    render(<WizardShell {...baseProps} onContinue={onContinue}><Text>body</Text></WizardShell>);
    fireEvent.press(screen.getByText('Continue →'));
    expect(onContinue).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test, verify it fails**

- [ ] **Step 3: Implement** — use the implementation from spec § 1.1.

```tsx
import type { ReactNode } from 'react';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Button, IconButton, Menu, Text, useTheme } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AUTOSAVE_LABELS, HEADER_MENU, PROGRESS_LABELS, STEP_COPY } from '@/lib/content/applicant-copy';

export interface WizardStep { id: string; label: string; icon: string; }
export type AutoSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface WizardShellProps {
  steps: ReadonlyArray<WizardStep>;
  currentStepIndex: number;
  canAdvance: boolean;
  disabledReason?: string;
  autoSaveStatus: AutoSaveStatus;
  isFirstStep: boolean;
  isLastStep: boolean;
  isSubmitting?: boolean;
  onBack: () => void;
  onContinue: () => void;
  onSubmit: () => void;
  onSaveAndExit: () => void;
  onSignOut: () => void;
  onDeleteDraft: () => void;
  children: ReactNode;
}

export default function WizardShell(props: WizardShellProps) {
  const { steps, currentStepIndex, canAdvance, disabledReason, autoSaveStatus, isFirstStep, isLastStep, isSubmitting, onBack, onContinue, onSubmit, onSaveAndExit, onSignOut, onDeleteDraft, children } = props;
  const theme = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const step = steps[currentStepIndex];
  const timeText = currentStepIndex === steps.length - 1 ? PROGRESS_LABELS.almostDone : PROGRESS_LABELS.timeEstimate;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.colors.background }]} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <View style={styles.progressBits}>
          {steps.map((s, i) => (
            <View key={s.id} style={[styles.bit, {
              backgroundColor: i <= currentStepIndex ? theme.colors.primary : theme.colors.outlineVariant,
              opacity: i === currentStepIndex ? 1 : i < currentStepIndex ? 0.9 : 0.6,
            }]} />
          ))}
        </View>
        <View style={styles.headerRow}>
          <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
            Step {currentStepIndex + 1} of {steps.length} · {step.label}
          </Text>
          <View style={styles.headerRight}>
            <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>{timeText}</Text>
            <Menu
              visible={menuOpen}
              onDismiss={() => setMenuOpen(false)}
              anchor={<IconButton icon="dots-vertical" size={20} onPress={() => setMenuOpen(true)} />}
            >
              <Menu.Item onPress={() => { setMenuOpen(false); onSaveAndExit(); }} title={HEADER_MENU.saveAndExit} />
              <Menu.Item onPress={() => { setMenuOpen(false); onSignOut(); }} title={HEADER_MENU.signOut} />
              <Menu.Item onPress={() => { setMenuOpen(false); onDeleteDraft(); }} title={HEADER_MENU.deleteDraft} />
            </Menu>
          </View>
        </View>
        {autoSaveStatus !== 'idle' && (
          <Text variant="labelSmall" style={{ color: autoSaveStatus === 'error' ? theme.colors.error : theme.colors.outline, textAlign: 'right' }}>
            {AUTOSAVE_LABELS[autoSaveStatus]}
          </Text>
        )}
      </View>
      <KeyboardAvoidingView style={styles.flex1} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.flex1} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
      <View style={[styles.footer, { borderTopColor: theme.colors.outlineVariant }]}>
        {!canAdvance && disabledReason && (
          <View style={[styles.disabledBanner, { backgroundColor: theme.colors.primaryContainer, borderColor: theme.colors.primary }]}>
            <Text variant="labelSmall" style={{ color: theme.colors.onPrimaryContainer }}>{disabledReason}</Text>
          </View>
        )}
        <View style={styles.navRow}>
          {isFirstStep ? <View /> : <Button mode="outlined" onPress={onBack}>← Back</Button>}
          {isLastStep ? (
            <Button mode="contained" onPress={onSubmit} disabled={!canAdvance} loading={isSubmitting}>
              {STEP_COPY.review.submit}
            </Button>
          ) : (
            <Button mode="contained" onPress={onContinue} disabled={!canAdvance}>Continue →</Button>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex1: { flex: 1 },
  header: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, gap: 8 },
  progressBits: { flexDirection: 'row', gap: 4 },
  bit: { flex: 1, height: 6, borderRadius: 3 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  scrollContent: { padding: 16, gap: 12, paddingBottom: 96 },
  footer: { borderTopWidth: 1, padding: 16, gap: 10 },
  disabledBanner: { borderRadius: 8, borderWidth: 1, borderStyle: 'dashed', padding: 8 },
  navRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
```

- [ ] **Step 4: Run test, verify it passes**

- [ ] **Step 5: Commit**

```bash
git add components/forms/WizardShell.tsx __tests__/components/forms/wizard-shell.test.tsx
git commit -m "feat(forms): add WizardShell with sticky header/footer + disabled banner"
```

---

## Task 21: Add `EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN` env var

**Files:**
- Modify: `.env.example` (create if missing)
- Modify: `CLAUDE.md`

- [ ] **Step 1: Update `.env.example`**

Append:

```text
# Mapbox public access token, restricted to iOS bundle ID + Android SHA-1 in Mapbox dashboard.
# Used by components/forms/CityAutocompleteField for city autocomplete.
EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN=pk.your_public_token_here
```

- [ ] **Step 2: Update CLAUDE.md Environment section**

In `CLAUDE.md`, under the "### Environment" heading's `Required env vars` list, add:

```text
- `EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN` — Mapbox public access token, used by the applicant wizard's city autocomplete. Restricted to bundle IDs in Mapbox dashboard.
```

- [ ] **Step 3: Add to EAS secrets**

Manually (developer side): `eas secret:create --scope project --name EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN --value pk.<your_token>`

- [ ] **Step 4: Commit**

```bash
git add .env.example CLAUDE.md
git commit -m "chore(env): add EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN to env config + docs"
```

---

## Task 22: `__mocks__/mapbox.ts` + `lib/mapbox.ts` + `CityAutocompleteField`

**Files:**
- Create: `lib/mapbox.ts`
- Create: `__mocks__/mapbox.ts`
- Modify: `vitest.config.ts`
- Create: `components/forms/CityAutocompleteField.tsx`
- Test: `__tests__/components/forms/city-autocomplete.test.tsx`

Largest task — Mapbox client, deterministic mock, alias wiring, then the component.

- [ ] **Step 1: Write failing test**

```typescript
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import CityAutocompleteField from '@/components/forms/CityAutocompleteField';
import { __setMapboxFixture, __resetMapbox } from '@/lib/mapbox';

beforeEach(() => __resetMapbox());

describe('CityAutocompleteField', () => {
  it('shows direct-match suggestion for "SF"', async () => {
    __setMapboxFixture('SF', { features: [{ text: 'San Francisco', place_name: 'San Francisco, California, United States', center: [-122.4194, 37.7749] }] });
    const onChange = vi.fn();
    const { getByLabelText, getByText } = render(<CityAutocompleteField label="Home city" value="" onChange={onChange} />);
    fireEvent.changeText(getByLabelText(/home city/i), 'SF');
    await waitFor(() => expect(getByText('San Francisco · CA, USA')).toBeTruthy());
    fireEvent.press(getByText('San Francisco · CA, USA'));
    expect(onChange).toHaveBeenCalledWith('San Francisco');
  });
  it('proximity-matches "Pleasanton" to "San Francisco"', async () => {
    __setMapboxFixture('Pleasanton', { features: [{ text: 'Pleasanton', place_name: 'Pleasanton, California, United States', center: [-121.8746, 37.6624] }] });
    const onChange = vi.fn();
    const { getByLabelText, findByText } = render(<CityAutocompleteField label="Home city" value="" onChange={onChange} />);
    fireEvent.changeText(getByLabelText(/home city/i), 'Pleasanton');
    expect(await findByText('San Francisco · CA, USA')).toBeTruthy();
    expect(await findByText(/matched from pleasanton/i)).toBeTruthy();
  });
  it('shows empty-state when no metro within 50 mi', async () => {
    __setMapboxFixture('antarctica', { features: [{ text: 'McMurdo Station', place_name: 'McMurdo Station, Antarctica', center: [166.6863, -77.8419] }] });
    const { getByLabelText, findByText } = render(<CityAutocompleteField label="Home city" value="" onChange={() => {}} />);
    fireEvent.changeText(getByLabelText(/home city/i), 'antarctica');
    expect(await findByText(/no major metros found/i)).toBeTruthy();
  });
  it('falls back to free-form on 401', async () => {
    __setMapboxFixture('something', { __status: 401 });
    const { getByLabelText, findByText, queryByText } = render(<CityAutocompleteField label="Home city" value="" onChange={() => {}} />);
    fireEvent.changeText(getByLabelText(/home city/i), 'something');
    expect(await findByText(/type your city/i)).toBeTruthy();
    expect(queryByText(/no major metros/i)).toBeNull();
  });
});
```

- [ ] **Step 2: Run test, verify it fails**

- [ ] **Step 3: Implement `lib/mapbox.ts`**

```typescript
export interface MapboxFeature { text: string; place_name: string; center: [number, number]; }
export interface MapboxResponse { features: MapboxFeature[]; }

export class MapboxAuthError extends Error {}
export class MapboxNetworkError extends Error {}

const ENDPOINT = 'https://api.mapbox.com/geocoding/v5/mapbox.places';

export async function geocodePlaces(query: string): Promise<MapboxResponse> {
  const token = process.env.EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN;
  if (!token) throw new MapboxAuthError('Missing EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN');
  const url = `${ENDPOINT}/${encodeURIComponent(query)}.json?types=place&autocomplete=true&limit=5&access_token=${token}`;
  let res: Response;
  try {
    res = await fetch(url);
  } catch (e) {
    throw new MapboxNetworkError(e instanceof Error ? e.message : 'network error');
  }
  if (res.status === 401) throw new MapboxAuthError('Invalid Mapbox token');
  if (!res.ok) throw new MapboxNetworkError(`HTTP ${res.status}`);
  return (await res.json()) as MapboxResponse;
}
```

- [ ] **Step 4: Implement `__mocks__/mapbox.ts`**

```typescript
import type { MapboxResponse } from '@/lib/mapbox';

interface FixtureValue extends Partial<MapboxResponse> { __status?: number; }
const fixtures = new Map<string, FixtureValue>();

export class MapboxAuthError extends Error {}
export class MapboxNetworkError extends Error {}

export async function geocodePlaces(query: string): Promise<MapboxResponse> {
  const fixture = fixtures.get(query.toLowerCase());
  if (!fixture) return { features: [] };
  if (fixture.__status === 401) throw new MapboxAuthError('Invalid Mapbox token');
  if (fixture.__status && fixture.__status >= 500) throw new MapboxNetworkError(`HTTP ${fixture.__status}`);
  return { features: fixture.features ?? [] };
}

export function __setMapboxFixture(query: string, fixture: FixtureValue): void {
  fixtures.set(query.toLowerCase(), fixture);
}

export function __resetMapbox(): void {
  fixtures.clear();
}
```

- [ ] **Step 5: Wire mock into `vitest.config.ts`**

Find the `resolve.alias` block and add (following the existing native-module mock pattern):

```typescript
'@/lib/mapbox': path.resolve(__dirname, './__mocks__/mapbox.ts'),
```

- [ ] **Step 6: Implement `CityAutocompleteField.tsx`**

```tsx
import { debounce } from 'lodash-es';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Text, useTheme } from 'react-native-paper';
import FormTextInput from '@/components/forms/FormTextInput';
import { CITY_NO_METRO_NEARBY } from '@/lib/content/applicant-copy';
import { MAJOR_METROS, type MajorMetro } from '@/lib/content/major-metros';
import { fuzzyMatch } from '@/lib/geo/fuzzy-match';
import { haversineMiles } from '@/lib/geo/haversine';
import { logger } from '@/lib/logger';
import { geocodePlaces, MapboxAuthError, MapboxNetworkError } from '@/lib/mapbox';

interface ResolvedRow { metro: MajorMetro; matchedFrom?: string; }

export interface CityAutocompleteFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  helperText?: string;
}

const PROXIMITY_THRESHOLD_MI = 50;
const DEBOUNCE_MS = 300;

function resolveMapboxToMetros(features: { text: string; center: [number, number] }[]): ResolvedRow[] {
  const rows: ResolvedRow[] = [];
  const seen = new Set<string>();
  for (const feat of features) {
    const direct = MAJOR_METROS.find((m) => fuzzyMatch(feat.text, m.name, m.aliases));
    if (direct) {
      if (!seen.has(direct.name)) { seen.add(direct.name); rows.push({ metro: direct }); }
      continue;
    }
    const [lon, lat] = feat.center;
    let nearest: { metro: MajorMetro; dist: number } | null = null;
    for (const m of MAJOR_METROS) {
      const dist = haversineMiles({ lat, lon }, { lat: m.lat, lon: m.lon });
      if (!nearest || dist < nearest.dist) nearest = { metro: m, dist };
    }
    if (nearest && nearest.dist < PROXIMITY_THRESHOLD_MI) {
      if (!seen.has(nearest.metro.name)) {
        seen.add(nearest.metro.name);
        rows.push({ metro: nearest.metro, matchedFrom: feat.text });
      }
    }
  }
  return rows.slice(0, 5);
}

export default function CityAutocompleteField({ label, value, onChange, helperText }: CityAutocompleteFieldProps) {
  const theme = useTheme();
  const [query, setQuery] = useState(value);
  const [rows, setRows] = useState<ResolvedRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [degraded, setDegraded] = useState(false);
  const [emptyMessage, setEmptyMessage] = useState(false);
  const requestSeq = useRef(0);

  const debouncedQuery = useMemo(
    () =>
      debounce(async (q: string) => {
        if (q.trim().length < 2) {
          setRows([]);
          setEmptyMessage(false);
          return;
        }
        const seq = ++requestSeq.current;
        setLoading(true);
        try {
          const res = await geocodePlaces(q);
          if (seq !== requestSeq.current) return;
          const resolved = resolveMapboxToMetros(res.features);
          setRows(resolved);
          setEmptyMessage(resolved.length === 0 && res.features.length > 0);
        } catch (e) {
          if (seq !== requestSeq.current) return;
          if (e instanceof MapboxAuthError) {
            logger.error('Mapbox auth error', { error: e.message });
          } else if (e instanceof MapboxNetworkError) {
            logger.warn('Mapbox network error', { error: e.message });
          }
          setDegraded(true);
          setRows([]);
        } finally {
          if (seq === requestSeq.current) setLoading(false);
        }
      }, DEBOUNCE_MS),
    [],
  );

  useEffect(() => {
    debouncedQuery(query);
    return () => { debouncedQuery.cancel(); };
  }, [query, debouncedQuery]);

  return (
    <View>
      <FormTextInput
        label={label}
        value={query}
        onChangeText={(t) => { setQuery(t); setDegraded(false); }}
        autofill="address-city"
        accessibilityLabel={label}
      />
      {helperText && !degraded && (
        <Text variant="labelSmall" style={[styles.helper, { color: theme.colors.onSurfaceVariant }]}>{helperText}</Text>
      )}
      {degraded && (
        <Text variant="labelSmall" style={[styles.helper, { color: theme.colors.onSurfaceVariant }]}>Type your city</Text>
      )}
      {loading && <ActivityIndicator size="small" style={styles.spinner} />}
      {!degraded && rows.length > 0 && (
        <View style={[styles.dropdown, { backgroundColor: theme.colors.surfaceVariant, borderColor: theme.colors.outlineVariant }]}>
          {rows.map((row) => (
            <Pressable
              key={row.metro.name}
              onPress={() => { setQuery(row.metro.name); onChange(row.metro.name); setRows([]); }}
              style={({ pressed }) => [styles.row, { backgroundColor: pressed ? theme.colors.primaryContainer : 'transparent' }]}
            >
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurface }}>
                {row.metro.name} · {row.metro.region}
              </Text>
              {row.matchedFrom && (
                <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
                  matched from {row.matchedFrom}
                </Text>
              )}
            </Pressable>
          ))}
        </View>
      )}
      {!degraded && emptyMessage && (
        <View style={[styles.dropdown, { backgroundColor: theme.colors.surfaceVariant, borderColor: theme.colors.outlineVariant }]}>
          <Text variant="bodySmall" style={[styles.emptyText, { color: theme.colors.onSurfaceVariant }]}>{CITY_NO_METRO_NEARBY}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  helper: { marginTop: 4 },
  spinner: { marginTop: 6 },
  dropdown: { marginTop: 4, borderRadius: 8, borderWidth: 1, overflow: 'hidden' },
  row: { padding: 10, gap: 2 },
  emptyText: { padding: 10 },
});
```

- [ ] **Step 7: Run test, verify it passes**

- [ ] **Step 8: Commit**

```bash
git add lib/mapbox.ts __mocks__/mapbox.ts vitest.config.ts components/forms/CityAutocompleteField.tsx __tests__/components/forms/city-autocomplete.test.tsx
git commit -m "feat(forms): add CityAutocompleteField with Mapbox + MAJOR_METROS restriction"
```

---

## Task 23: Final test sweep + open Foundation PR

- [ ] **Step 1: Run the full test suite**

Run: `npm test`
Expected: all tests pass.

- [ ] **Step 2: Lint + typecheck**

Run: `npm run lint && npx tsc --noEmit`

- [ ] **Step 3: Verify no screen imports the new primitives**

Run: `grep -rn 'WizardShell\|StepCard\|FormTextInput\|ChipGroup\|MultiChipGroup\|NoticeCard\|DateGridPicker\|CityAutocompleteField\|ChecklistRow' app/ components/applicant/ 2>/dev/null`
Expected: no matches.

- [ ] **Step 4: Push branch**

```bash
git push -u origin feat/applicant-foundation
```

- [ ] **Step 5: Open PR**

Use `gh pr create --base main` (the remote's default `origin/HEAD` is stale `develop`; main is the active trunk) with title `[mobile] Applicant foundation: primitives, theme tokens, content modules` and a description that links the spec + ADRs and makes explicit: **no user-visible change**.

---

## Self-review checklist (mandatory before declaring complete)

- [ ] Every primitive has a vitest test file
- [ ] No primitive file uses hardcoded hex (search `components/forms/` for `#[0-9a-fA-F]{3,6}`)
- [ ] `vitest.config.ts` has the `@/lib/mapbox` alias pointing to the mock
- [ ] `CLAUDE.md` Environment section lists `EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN`
- [ ] No app screen imports any new primitive (PR 1 = zero user-visible change)
- [ ] 23 commits on the branch (each task = 1 commit)
