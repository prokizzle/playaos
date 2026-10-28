# Paper UI Rebuild — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace RNUI with stock React Native Paper components across all member, applicant, and auth screens. New 5-tab layout (Home feed, Directory, Calendar, Camp, Inbox).

**Architecture:** Swap the view layer only — all hooks, stores, queries, types, and API clients stay untouched. Paper's `PaperProvider` + `adaptNavigationTheme` handle theming/dark mode automatically. Each screen is rebuilt using only stock Paper components (no custom wrappers).

**Tech Stack:** React Native Paper (MD3), Expo Router, React Query, Supabase, Zustand

**Spec:** `docs/superpowers/specs/2026-03-28-paper-ui-rebuild-design.md`

---

## File Map

### New files
| File | Purpose |
|------|---------|
| `lib/paper-theme.ts` | Paper theme config (MD3 + brand colors) + adapted nav theme |
| `app/(member)/(tabs)/home.tsx` | Home feed screen (replaces dashboard.tsx) |
| `app/(member)/(tabs)/calendar.tsx` | Calendar screen (unified shifts + dates) |
| `app/(member)/(tabs)/camp.tsx` | Camp services hub |
| `app/(member)/(tabs)/inbox.tsx` | Notification center |
| `hooks/use-feed-cards.ts` | Builds the algorithmic card feed from dashboard data |

### Rewrite (same path, new content)
| File | What changes |
|------|-------------|
| `app/_layout.tsx` | PaperProvider + adaptNavigationTheme, remove RNUI |
| `app/(member)/(tabs)/_layout.tsx` | 5-tab layout with Paper icons |
| `app/(member)/_layout.tsx` | Simplified stack, remove RNUI imports |
| `app/(member)/(tabs)/directory.tsx` | Paper Searchbar + SegmentedButtons + List |
| `app/(member)/member/[id].tsx` | Paper Avatar + List.Item details |
| `app/(member)/profile/edit.tsx` | Paper TextInput fields |
| `app/(member)/shelter/index.tsx` | Paper Card + List.Item |
| `app/(member)/shelter/create.tsx` | Paper TextInput + Button |
| `app/(member)/shelter/invite.tsx` | Paper TextInput + Button |
| `app/(member)/bikes.tsx` | Paper Card + List.Item |
| `app/(member)/payments.tsx` | Paper DataTable + Card |
| `app/(member)/pay-dues.tsx` | Paper Card + Button |
| `app/(member)/documents.tsx` | Paper List.Item + Chip |
| `app/(member)/settings/index.tsx` | Paper List.Item + Switch |
| `app/(auth)/welcome.tsx` | Paper Button + Image |
| `app/(auth)/sign-in.tsx` | Paper TextInput + Button |
| `app/(auth)/otp-verify.tsx` | Paper TextInput + Button |
| `app/(auth)/apply-info.tsx` | Paper TextInput + Button |
| `app/(auth)/apply-requirements.tsx` | Paper Text + Checkbox |
| `app/(applicant)/application/index.tsx` | Paper TextInput + RadioButton + ProgressBar |
| `app/(applicant)/status.tsx` | Paper Card + Chip |

### Delete
| File | Reason |
|------|--------|
| `lib/rnui-theme.ts` | Replaced by Paper theme |
| `lib/rnui-theme.web.ts` | No longer needed |
| `lib/theme.ts` | Replaced by Paper theme |
| `hooks/use-theme-colors.ts` | Paper's `useTheme()` replaces |
| `hooks/use-navigation-theme.ts` | `adaptNavigationTheme` replaces |
| `components/ui/waffle-alert.tsx` | Use Paper `Banner` / `Snackbar` |
| `components/ui/waffle-avatar.tsx` | Use Paper `Avatar` directly |
| `components/ui/waffle-bottom-sheet.tsx` | Use Paper `Modal` or `BottomSheet` |
| `components/ui/waffle-button.tsx` | Use Paper `Button` directly |
| `components/ui/waffle-card.tsx` | Use Paper `Card` / `Surface` directly |
| `components/ui/waffle-chip-select.tsx` | Use Paper `SegmentedButtons` |
| `components/ui/waffle-chip.tsx` | Use Paper `Chip` directly |
| `components/ui/waffle-date-picker.tsx` | Keep `@react-native-community/datetimepicker` directly |
| `components/ui/waffle-dialog.tsx` | Use Paper `Dialog` directly |
| `components/ui/waffle-progress.tsx` | Use Paper `ProgressBar` directly |
| `components/ui/waffle-skeleton.tsx` | Use Paper `ActivityIndicator` |
| `components/ui/waffle-text-field.tsx` | Use Paper `TextInput` directly |
| `components/ui/waffle-toggle-row.tsx` | Use Paper `Switch` + `List.Item` |
| `components/ui/section-card.tsx` | Use Paper `Card` directly |
| `components/ui/yes-no-chips.tsx` | Use Paper `SegmentedButtons` |
| `app/(member)/(tabs)/dashboard.tsx` | Replaced by `home.tsx` |
| `app/(member)/(tabs)/packing.tsx` | Cut from scope |
| `app/(member)/(tabs)/shifts.tsx` | Merged into `calendar.tsx` |
| `app/(member)/(tabs)/profile.tsx` | Profile editing moves to Directory |
| `app/(member)/important-dates.tsx` | Merged into `calendar.tsx` |

---

## Task 1: Install Paper + Create Theme

**Files:**
- Create: `lib/paper-theme.ts`
- Modify: `package.json`

- [ ] **Step 1: Install react-native-paper and its peer dependency**

```bash
npx expo install react-native-paper react-native-vector-icons
```

- [ ] **Step 2: Create the Paper theme file**

Create `lib/paper-theme.ts`:

```typescript
import {
  MD3DarkTheme,
  MD3LightTheme,
  adaptNavigationTheme,
} from 'react-native-paper';
import {
  DarkTheme as NavDarkTheme,
  DefaultTheme as NavDefaultTheme,
} from '@react-navigation/native';

const brandColors = {
  primary: '#F2A626',
  onPrimary: '#3B2510',
  primaryContainer: '#5C3A0A',
  onPrimaryContainer: '#FFDDB3',
  secondary: '#8C5933',
  onSecondary: '#FFFFFF',
  secondaryContainer: '#FFD8BE',
  onSecondaryContainer: '#321200',
};

export const lightTheme = {
  ...MD3LightTheme,
  colors: {
    ...MD3LightTheme.colors,
    ...brandColors,
  },
};

export const darkTheme = {
  ...MD3DarkTheme,
  colors: {
    ...MD3DarkTheme.colors,
    ...brandColors,
  },
};

const { LightTheme: navLight, DarkTheme: navDark } = adaptNavigationTheme({
  reactNavigationLight: NavDefaultTheme,
  reactNavigationDark: NavDarkTheme,
  materialLight: lightTheme,
  materialDark: darkTheme,
});

export const combinedLightTheme = {
  ...navLight,
  ...lightTheme,
  colors: { ...navLight.colors, ...lightTheme.colors },
};

export const combinedDarkTheme = {
  ...navDark,
  ...darkTheme,
  colors: { ...navDark.colors, ...darkTheme.colors },
};
```

- [ ] **Step 3: Commit**

```bash
git add lib/paper-theme.ts package.json package-lock.json
git commit -m "feat: install react-native-paper and create theme config"
```

---

## Task 2: Wire PaperProvider into Root Layout

**Files:**
- Rewrite: `app/_layout.tsx`

- [ ] **Step 1: Rewrite the root layout**

Replace `app/_layout.tsx` — remove all RNUI imports (`Colors`, `Incubator`, `rnui-theme`), replace `ThemeProvider` with Paper's `PaperProvider` + combined nav theme. Keep all non-UI logic (Sentry, OneSignal, splash, OTA, toast store, auth gate).

```typescript
import { PaperProvider } from 'react-native-paper';
import { ThemeProvider } from '@react-navigation/native';
import { QueryClientProvider } from '@tanstack/react-query';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, useColorScheme } from 'react-native';
import 'react-native-reanimated';

import { AnimatedSplash } from '@/components/animated-splash';
import { AuthGate } from '@/components/auth-gate';
import { useOtaUpdate } from '@/hooks/use-ota-update';
import { clearBadgeCount, registerNotificationHandlers } from '@/lib/notifications';
import { initOneSignal } from '@/lib/onesignal';
import { combinedDarkTheme, combinedLightTheme } from '@/lib/paper-theme';
import { queryClient } from '@/lib/query-client';
import { initSentry, Sentry } from '@/lib/sentry';
import { useAuthStore } from '@/stores/auth-store';

SplashScreen.preventAutoHideAsync();
initSentry();
initOneSignal();
registerNotificationHandlers();

function RootLayout() {
  const { isLoading } = useAuthStore();
  const [splashDone, setSplashDone] = useState(false);
  const colorScheme = useColorScheme();
  const { updateReady, reloadApp } = useOtaUpdate();
  const [showUpdateDialog, setShowUpdateDialog] = useState(false);

  const isDark = colorScheme === 'dark';
  const theme = isDark ? combinedDarkTheme : combinedLightTheme;

  useEffect(() => {
    if (updateReady) setShowUpdateDialog(true);
  }, [updateReady]);

  useEffect(() => {
    SplashScreen.hideAsync();
  }, []);

  useEffect(() => {
    clearBadgeCount();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') clearBadgeCount();
    });
    return () => sub.remove();
  }, []);

  return (
    <PaperProvider theme={theme}>
      <ThemeProvider value={theme}>
        <QueryClientProvider client={queryClient}>
          <AuthGate />
          <StatusBar style="auto" />
          {!splashDone && (
            <AnimatedSplash isReady={!isLoading} onFinish={() => setSplashDone(true)} />
          )}
          {/* TODO: Replace RNUI Toast with Paper Snackbar in a later task */}
        </QueryClientProvider>
      </ThemeProvider>
    </PaperProvider>
  );
}

export default Sentry.wrap(RootLayout);
```

Note: The RNUI `Toast` and `WaffleDialog` for OTA updates will be replaced with Paper's `Snackbar` and `Dialog` in a later task. For now, remove them to unblock the RNUI removal.

- [ ] **Step 2: Verify the app still boots**

```bash
npm start
```

Press `i` for iOS simulator. Verify app loads without crashing. Navigation may look broken until tab layout is rebuilt — that's expected.

- [ ] **Step 3: Commit**

```bash
git add app/_layout.tsx
git commit -m "feat: wire PaperProvider and remove RNUI from root layout"
```

---

## Task 3: Rebuild Tab Layout (5 tabs)

**Files:**
- Rewrite: `app/(member)/(tabs)/_layout.tsx`
- Create: `app/(member)/(tabs)/home.tsx` (placeholder)
- Create: `app/(member)/(tabs)/calendar.tsx` (placeholder)
- Create: `app/(member)/(tabs)/camp.tsx` (placeholder)
- Create: `app/(member)/(tabs)/inbox.tsx` (placeholder)

- [ ] **Step 1: Create placeholder screens for new tabs**

Each placeholder is a simple Paper `Text` centered on screen:

`app/(member)/(tabs)/home.tsx`:
```typescript
import { View, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';

export default function HomeScreen() {
  return (
    <View style={styles.center}>
      <Text variant="headlineMedium">Home</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
```

Create identical placeholders for `calendar.tsx`, `camp.tsx`, and `inbox.tsx` (change the title text).

- [ ] **Step 2: Rewrite the tab layout**

`app/(member)/(tabs)/_layout.tsx`:
```typescript
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Tabs } from 'expo-router';
import { HapticTab } from '@/components/haptic-tab';

export default function MemberTabLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarButton: HapticTab,
      }}
    >
      <Tabs.Screen
        name="home"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => (
            <MaterialCommunityIcons name="home" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="directory"
        options={{
          title: 'Directory',
          tabBarIcon: ({ color, size }) => (
            <MaterialCommunityIcons name="account-group" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="calendar"
        options={{
          title: 'Calendar',
          tabBarIcon: ({ color, size }) => (
            <MaterialCommunityIcons name="calendar" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="camp"
        options={{
          title: 'Camp',
          tabBarIcon: ({ color, size }) => (
            <MaterialCommunityIcons name="tent" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="inbox"
        options={{
          title: 'Inbox',
          tabBarIcon: ({ color, size }) => (
            <MaterialCommunityIcons name="bell-outline" size={size} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
```

- [ ] **Step 3: Delete old tab screens that are being replaced**

```bash
rm app/\(member\)/\(tabs\)/dashboard.tsx
rm app/\(member\)/\(tabs\)/packing.tsx
rm app/\(member\)/\(tabs\)/shifts.tsx
rm app/\(member\)/\(tabs\)/profile.tsx
```

- [ ] **Step 4: Verify 5 tabs render in simulator**

```bash
npm start
```

All 5 tabs should appear with correct icons and placeholder text.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: rebuild tab layout with 5 tabs (Home, Directory, Calendar, Camp, Inbox)"
```

---

## Task 4: Build the Feed Card Hook

**Files:**
- Create: `hooks/use-feed-cards.ts`
- Create: `__tests__/hooks/use-feed-cards.test.ts`

- [ ] **Step 1: Write the feed card types and hook**

`hooks/use-feed-cards.ts`:
```typescript
import { router } from 'expo-router';
import { useDashboard } from './use-dashboard';

export type FeedCardCategory =
  | 'action'
  | 'dues'
  | 'readiness'
  | 'shift'
  | 'announcement'
  | 'shelter';

export interface FeedCard {
  id: string;
  category: FeedCardCategory;
  title: string;
  subtitle?: string;
  onPress: () => void;
}

const CATEGORY_COLORS: Record<FeedCardCategory, string> = {
  action: '#ef4444',
  dues: '#3b82f6',
  readiness: '#f2a626',
  shift: '#22c55e',
  announcement: '#a855f7',
  shelter: '#f2a626',
};

const CATEGORY_LABELS: Record<FeedCardCategory, string> = {
  action: 'Action Needed',
  dues: 'Camp Dues',
  readiness: 'Get Ready',
  shift: 'Next Shift',
  announcement: 'Announcement',
  shelter: 'Shelter',
};

export { CATEGORY_COLORS, CATEGORY_LABELS };

export function useFeedCards() {
  const { data, isLoading, error, refetch } = useDashboard();

  const cards: FeedCard[] = [];

  if (!data) return { cards, isLoading, error, refetch };

  // Action: unsigned documents
  if (data.unsignedDocs && data.unsignedDocs.length > 0) {
    cards.push({
      id: 'unsigned-docs',
      category: 'action',
      title: `Sign ${data.unsignedDocs.length} document${data.unsignedDocs.length > 1 ? 's' : ''}`,
      subtitle: data.unsignedDocs.map((d) => d.title).join(', '),
      onPress: () => router.push('/(member)/documents'),
    });
  }

  // Dues: unpaid balance
  if (data.payment && data.payment.remaining > 0) {
    cards.push({
      id: 'unpaid-dues',
      category: 'dues',
      title: `$${data.payment.remaining.toFixed(2)} unpaid`,
      subtitle: 'Pay camp dues',
      onPress: () => router.push('/(member)/pay-dues'),
    });
  }

  // Readiness: checklist progress
  const readinessItems = [
    data.hasPaidBaseDues,
    data.unsignedDocs?.length === 0,
    !!data.shelter,
    data.profile.isAttendingThisYear,
  ];
  const completed = readinessItems.filter(Boolean).length;
  const total = readinessItems.length;
  if (completed < total) {
    cards.push({
      id: 'readiness',
      category: 'readiness',
      title: `${completed} of ${total} items complete`,
      subtitle: 'Get ready for camp',
      onPress: () => {}, // Stays on home, scrolls or highlights
    });
  }

  // Shifts: upcoming
  if (data.upcomingShifts && data.upcomingShifts.length > 0) {
    const next = data.upcomingShifts[0];
    cards.push({
      id: `shift-${next.id}`,
      category: 'shift',
      title: `${next.shiftType} — ${next.role || 'Assigned'}`,
      subtitle: `${next.date}, ${next.startTime}`,
      onPress: () => router.push('/(member)/(tabs)/calendar'),
    });
  }

  // Shelter: pending invite
  if (data.shelterInvite) {
    cards.push({
      id: 'shelter-invite',
      category: 'shelter',
      title: 'Shelter invitation pending',
      subtitle: data.shelterInvite.shelterName,
      onPress: () => router.push('/(member)/shelter'),
    });
  }

  return { cards, isLoading, error, refetch };
}
```

- [ ] **Step 2: Write tests for the feed card hook**

`__tests__/hooks/use-feed-cards.test.ts`:
```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createWrapper } from './test-utils';

const mockDashboardData = vi.hoisted(() => ({
  data: undefined as any,
  isLoading: false,
  error: null,
  refetch: vi.fn(),
}));

vi.mock('@/hooks/use-dashboard', () => ({
  useDashboard: () => mockDashboardData,
}));

import { useFeedCards } from '@/hooks/use-feed-cards';

beforeEach(() => {
  vi.clearAllMocks();
  mockDashboardData.data = undefined;
});

describe('useFeedCards', () => {
  it('returns empty cards when data is null', () => {
    const { result } = renderHook(() => useFeedCards(), {
      wrapper: createWrapper(),
    });
    expect(result.current.cards).toEqual([]);
  });

  it('includes action card when unsigned docs exist', () => {
    mockDashboardData.data = {
      profile: { isAttendingThisYear: true },
      unsignedDocs: [{ title: 'Camp Agreement' }],
      payment: { remaining: 0 },
      hasPaidBaseDues: true,
      upcomingShifts: [],
    };
    const { result } = renderHook(() => useFeedCards(), {
      wrapper: createWrapper(),
    });
    const actionCard = result.current.cards.find((c) => c.category === 'action');
    expect(actionCard).toBeDefined();
    expect(actionCard!.title).toBe('Sign 1 document');
  });

  it('includes dues card when balance > 0', () => {
    mockDashboardData.data = {
      profile: { isAttendingThisYear: true },
      unsignedDocs: [],
      payment: { remaining: 450 },
      hasPaidBaseDues: false,
      upcomingShifts: [],
    };
    const { result } = renderHook(() => useFeedCards(), {
      wrapper: createWrapper(),
    });
    const duesCard = result.current.cards.find((c) => c.category === 'dues');
    expect(duesCard).toBeDefined();
    expect(duesCard!.title).toBe('$450.00 unpaid');
  });

  it('includes readiness card when not all items complete', () => {
    mockDashboardData.data = {
      profile: { isAttendingThisYear: false },
      unsignedDocs: [{ title: 'Waiver' }],
      payment: { remaining: 100 },
      hasPaidBaseDues: false,
      upcomingShifts: [],
    };
    const { result } = renderHook(() => useFeedCards(), {
      wrapper: createWrapper(),
    });
    const readyCard = result.current.cards.find((c) => c.category === 'readiness');
    expect(readyCard).toBeDefined();
    expect(readyCard!.title).toContain('of 4');
  });

  it('returns no readiness card when everything is done', () => {
    mockDashboardData.data = {
      profile: { isAttendingThisYear: true },
      unsignedDocs: [],
      payment: { remaining: 0 },
      hasPaidBaseDues: true,
      shelter: { id: 's1', name: 'Dome', type: 'dome' },
      upcomingShifts: [],
    };
    const { result } = renderHook(() => useFeedCards(), {
      wrapper: createWrapper(),
    });
    const readyCard = result.current.cards.find((c) => c.category === 'readiness');
    expect(readyCard).toBeUndefined();
  });
});
```

- [ ] **Step 3: Run tests**

```bash
npx vitest run __tests__/hooks/use-feed-cards.test.ts
```

Expected: All tests pass.

- [ ] **Step 4: Commit**

```bash
git add hooks/use-feed-cards.ts __tests__/hooks/use-feed-cards.test.ts
git commit -m "feat: add useFeedCards hook for algorithmic home feed"
```

---

## Task 5: Build the Home Screen

**Files:**
- Rewrite: `app/(member)/(tabs)/home.tsx`

- [ ] **Step 1: Build the Home screen with profile header + feed cards**

`app/(member)/(tabs)/home.tsx`:
```typescript
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Avatar,
  Surface,
  Text,
  TouchableRipple,
  useTheme,
} from 'react-native-paper';
import { useFeedCards, CATEGORY_COLORS, CATEGORY_LABELS } from '@/hooks/use-feed-cards';
import { useDashboard } from '@/hooks/use-dashboard';
import type { FeedCard, FeedCardCategory } from '@/hooks/use-feed-cards';

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function FeedCardItem({ card }: { card: FeedCard }) {
  const theme = useTheme();
  const color = CATEGORY_COLORS[card.category];
  const label = CATEGORY_LABELS[card.category];

  return (
    <TouchableRipple onPress={card.onPress} borderless style={styles.cardRipple}>
      <Surface
        style={[
          styles.feedCard,
          { backgroundColor: theme.colors.surfaceVariant, borderLeftColor: color },
        ]}
        elevation={0}
      >
        <Text variant="labelSmall" style={{ color, fontWeight: '700', textTransform: 'uppercase' }}>
          {label}
        </Text>
        <Text variant="titleSmall" style={{ color: theme.colors.onSurface }}>
          {card.title}
        </Text>
        {card.subtitle && (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {card.subtitle}
          </Text>
        )}
      </Surface>
    </TouchableRipple>
  );
}

export default function HomeScreen() {
  const theme = useTheme();
  const { data } = useDashboard();
  const { cards, isLoading, refetch } = useFeedCards();

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  const profile = data?.profile;
  const initials = profile
    ? (profile.name || '').split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()
    : '??';

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={false} onRefresh={refetch} />}
    >
      {/* Profile header */}
      <View style={styles.header}>
        {profile?.profilePhotoUrl ? (
          <Avatar.Image size={44} source={{ uri: profile.profilePhotoUrl }} />
        ) : (
          <Avatar.Text size={44} label={initials} />
        )}
        <View style={styles.headerText}>
          <Text variant="titleMedium">{getGreeting()}, {profile?.name?.split(' ')[0] || 'Camper'}</Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {[profile?.playaName, profile?.homeCity].filter(Boolean).join(' · ') || 'Welcome to camp'}
          </Text>
        </View>
      </View>

      {/* Feed cards */}
      {cards.length === 0 ? (
        <View style={styles.emptyState}>
          <Text variant="headlineSmall" style={{ textAlign: 'center' }}>You're all set!</Text>
          <Text
            variant="bodyMedium"
            style={{ textAlign: 'center', color: theme.colors.onSurfaceVariant, marginTop: 8 }}
          >
            Nothing to do right now. Enjoy camp!
          </Text>
        </View>
      ) : (
        <View style={styles.feedList}>
          {cards.map((card) => (
            <FeedCardItem key={card.id} card={card} />
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, paddingBottom: 48, gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerText: { flex: 1 },
  feedList: { gap: 10 },
  feedCard: {
    borderRadius: 12,
    borderLeftWidth: 3,
    padding: 12,
    gap: 2,
  },
  cardRipple: { borderRadius: 12 },
  emptyState: { paddingVertical: 64 },
});
```

- [ ] **Step 2: Verify in simulator**

Open Home tab — should see profile header and feed cards (or "You're all set!" if nothing is pending).

- [ ] **Step 3: Commit**

```bash
git add app/\(member\)/\(tabs\)/home.tsx
git commit -m "feat: build Home screen with profile header and algorithmic feed"
```

---

## Task 6: Build Camp Tab

**Files:**
- Rewrite: `app/(member)/(tabs)/camp.tsx`

- [ ] **Step 1: Build the Camp services hub**

`app/(member)/(tabs)/camp.tsx`:
```typescript
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router } from 'expo-router';
import { ScrollView, StyleSheet } from 'react-native';
import { Divider, List, useTheme } from 'react-native-paper';

const CAMP_ITEMS = [
  { title: 'Shelter', icon: 'home-group', route: '/(member)/shelter' },
  { title: 'Bike Rentals', icon: 'bicycle', route: '/(member)/bikes' },
  { title: 'Payments', icon: 'credit-card-outline', route: '/(member)/payments' },
  { title: 'Documents', icon: 'file-sign', route: '/(member)/documents' },
  { title: 'Settings', icon: 'cog-outline', route: '/(member)/settings' },
] as const;

export default function CampScreen() {
  const theme = useTheme();

  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <List.Section>
        {CAMP_ITEMS.map((item, i) => (
          <React.Fragment key={item.route}>
            <List.Item
              title={item.title}
              left={(props) => (
                <MaterialCommunityIcons
                  name={item.icon}
                  size={24}
                  color={theme.colors.onSurface}
                  style={{ marginLeft: 16, alignSelf: 'center' }}
                />
              )}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => router.push(item.route as any)}
            />
            {i < CAMP_ITEMS.length - 1 && <Divider />}
          </React.Fragment>
        ))}
      </List.Section>
    </ScrollView>
  );
}
```

Add the missing React import at the top:
```typescript
import React from 'react';
```

- [ ] **Step 2: Verify in simulator**

Tap Camp tab — should see 5 list items with icons and chevrons.

- [ ] **Step 3: Commit**

```bash
git add app/\(member\)/\(tabs\)/camp.tsx
git commit -m "feat: build Camp services hub screen"
```

---

## Task 7: Build Calendar Tab

**Files:**
- Rewrite: `app/(member)/(tabs)/calendar.tsx`

- [ ] **Step 1: Build unified calendar screen**

`app/(member)/(tabs)/calendar.tsx`:
```typescript
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Chip, List, Text, useTheme } from 'react-native-paper';
import { useShifts } from '@/hooks/use-shifts';
import { useImportantDates } from '@/hooks/use-important-dates';
import { groupBy } from 'lodash-es';

interface CalendarItem {
  id: string;
  date: string;
  time?: string;
  title: string;
  type: 'shift' | 'event';
}

export default function CalendarScreen() {
  const theme = useTheme();
  const shifts = useShifts();
  const dates = useImportantDates();

  const isLoading = shifts.isLoading || dates.isLoading;

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  const items: CalendarItem[] = [];

  // Add shifts
  for (const s of shifts.data ?? []) {
    items.push({
      id: `shift-${s.id}`,
      date: s.date,
      time: s.startTime,
      title: `${s.shiftType} — ${s.role || 'Assigned'}`,
      type: 'shift',
    });
  }

  // Add important dates
  for (const d of dates.data ?? []) {
    items.push({
      id: `date-${d.id}`,
      date: d.date,
      title: d.title,
      type: 'event',
    });
  }

  // Sort by date then group
  items.sort((a, b) => a.date.localeCompare(b.date));
  const grouped = groupBy(items, (item) => item.date);

  const refetch = () => {
    shifts.refetch();
    dates.refetch();
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={false} onRefresh={refetch} />}
    >
      {items.length === 0 ? (
        <View style={styles.empty}>
          <Text variant="bodyLarge" style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center' }}>
            No upcoming shifts or events
          </Text>
        </View>
      ) : (
        Object.entries(grouped).map(([date, dateItems]) => (
          <List.Section key={date}>
            <List.Subheader>
              {new Date(date + 'T00:00:00').toLocaleDateString('en-US', {
                weekday: 'long',
                month: 'short',
                day: 'numeric',
              })}
            </List.Subheader>
            {dateItems.map((item) => (
              <List.Item
                key={item.id}
                title={item.title}
                description={item.time || undefined}
                right={() => (
                  <Chip compact mode="outlined" style={styles.chip}>
                    {item.type === 'shift' ? 'Shift' : 'Event'}
                  </Chip>
                )}
              />
            ))}
          </List.Section>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingBottom: 48 },
  empty: { paddingVertical: 64, paddingHorizontal: 16 },
  chip: { alignSelf: 'center' },
});
```

Note: This task depends on the shape of data returned by `useShifts()` and `useImportantDates()`. The implementer should check those hooks' return types and adjust field names (`s.date`, `s.startTime`, `s.shiftType`, `d.date`, `d.title`) to match the actual data shape.

- [ ] **Step 2: Verify in simulator**

Open Calendar tab — should show date-grouped list of shifts and events.

- [ ] **Step 3: Commit**

```bash
git add app/\(member\)/\(tabs\)/calendar.tsx
git commit -m "feat: build Calendar tab with unified shifts and events"
```

---

## Task 8: Build Inbox Tab (Placeholder)

**Files:**
- Rewrite: `app/(member)/(tabs)/inbox.tsx`

- [ ] **Step 1: Build inbox using existing realtime notifications**

Since Novu integration needs evaluation, start with the existing `useRealtimeNotifications` hook:

`app/(member)/(tabs)/inbox.tsx`:
```typescript
import { ScrollView, StyleSheet, View } from 'react-native';
import { List, Text, useTheme } from 'react-native-paper';

export default function InboxScreen() {
  const theme = useTheme();

  // TODO: Wire up Novu SDK or useRealtimeNotifications hook
  // For now, show empty state

  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <View style={styles.empty}>
        <Text variant="bodyLarge" style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center' }}>
          No notifications yet
        </Text>
        <Text
          variant="bodySmall"
          style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center', marginTop: 8 }}
        >
          You'll see shift reminders, payment updates, and camp announcements here.
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  empty: { paddingVertical: 64, paddingHorizontal: 24 },
});
```

- [ ] **Step 2: Commit**

```bash
git add app/\(member\)/\(tabs\)/inbox.tsx
git commit -m "feat: add Inbox tab placeholder for notification center"
```

---

## Task 9: Rebuild Directory Tab

**Files:**
- Rewrite: `app/(member)/(tabs)/directory.tsx`

- [ ] **Step 1: Rebuild with Paper components**

Replace the existing directory screen. Use Paper `Searchbar`, `SegmentedButtons`, `List.Item`, `Avatar.Image`. Keep the existing `useDirectory()` hook — just change the view layer.

Read the current `app/(member)/(tabs)/directory.tsx` to understand the data shape and filter logic, then rewrite the JSX using Paper components. Key mapping:

| Old | New |
|-----|-----|
| `WaffleTextField` for search | `Searchbar` |
| `WaffleChipSelect` for filters | `SegmentedButtons` |
| Custom member row | `List.Item` with `Avatar.Image` left |
| `WaffleAvatar` | `Avatar.Image` or `Avatar.Text` |

- [ ] **Step 2: Verify in simulator**

Open Directory tab — search and filter should work, member list should render.

- [ ] **Step 3: Commit**

```bash
git add app/\(member\)/\(tabs\)/directory.tsx
git commit -m "feat: rebuild Directory tab with Paper Searchbar and List"
```

---

## Task 10: Rebuild Member Stack Layout

**Files:**
- Rewrite: `app/(member)/_layout.tsx`

- [ ] **Step 1: Simplify the member stack**

Remove RNUI imports, remove `useNavigationTheme`. The theme is now handled by `PaperProvider` + `ThemeProvider` in root layout. Keep onboarding gates and auth logic.

Key changes:
- Remove `import { useNavigationTheme }` — no longer needed
- Stack `screenOptions` just needs `headerShown: false` for tab container
- Individual screens that show headers just set `headerShown: true` — theme colors come from `ThemeProvider` automatically
- Keep `OnboardingGateRouter` and `MemberStack` structure

- [ ] **Step 2: Commit**

```bash
git add app/\(member\)/_layout.tsx
git commit -m "feat: simplify member stack layout, remove RNUI dependencies"
```

---

## Task 11: Rebuild Auth Screens

**Files:**
- Rewrite: `app/(auth)/welcome.tsx`
- Rewrite: `app/(auth)/sign-in.tsx`
- Rewrite: `app/(auth)/otp-verify.tsx`
- Rewrite: `app/(auth)/apply-info.tsx`
- Rewrite: `app/(auth)/apply-requirements.tsx`

- [ ] **Step 1: Rebuild each auth screen**

For each screen, read the current file to understand the business logic (navigation, auth calls, validation), then rewrite the JSX using Paper components:

| Old Component | Paper Replacement |
|---------------|------------------|
| `WaffleButton` | `Button` (mode="contained" or "outlined") |
| `WaffleTextField` | `TextInput` (mode="outlined") |
| `WaffleCard` | `Card` |
| `Text` from RNUI | `Text` from Paper (with variant prop) |
| `IconSymbol` | `MaterialCommunityIcons` |
| Custom styling | Paper `useTheme()` for colors |

Keep all `useAuthStore`, `router.push/replace`, `signOut` logic unchanged.

- [ ] **Step 2: Rebuild the auth layout**

`app/(auth)/_layout.tsx` — remove `useNavigationTheme`, simplify to:
```typescript
import { Stack } from 'expo-router';

export default function AuthLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }} initialRouteName="welcome">
      <Stack.Screen name="welcome" />
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="otp-verify" options={{ presentation: 'modal' }} />
      <Stack.Screen name="apply-info" />
      <Stack.Screen name="apply-requirements" />
    </Stack>
  );
}
```

- [ ] **Step 3: Verify auth flow in simulator**

Sign out → verify welcome screen renders → tap sign in → verify form renders.

- [ ] **Step 4: Commit**

```bash
git add app/\(auth\)/
git commit -m "feat: rebuild auth screens with Paper components"
```

---

## Task 12: Rebuild Applicant Screens

**Files:**
- Rewrite: `app/(applicant)/application/index.tsx`
- Rewrite: `app/(applicant)/status.tsx`
- Rewrite: `app/(applicant)/_layout.tsx`

- [ ] **Step 1: Rebuild application wizard**

Read current `app/(applicant)/application/index.tsx` — it has a 5-step wizard with step components in `components/applicant/application/`. The step components also need to be updated to use Paper components.

Key mapping:
| Old | Paper |
|-----|-------|
| `WaffleStepProgress` | `ProgressBar` |
| `WaffleButton` | `Button` |
| `WaffleTextField` | `TextInput` |
| `WaffleChipSelect` / `SegmentedControl` | `SegmentedButtons` or `RadioButton.Group` |
| `WaffleToggleRow` | `List.Item` + `Switch` |
| `AutoSaveIndicator` | `Text` with `useTheme()` colors |

Keep all form state, `useAutoSaveDraft`, `useSaveDraft`, `useSubmitApplication` hooks.

- [ ] **Step 2: Rebuild status screen**

`app/(applicant)/status.tsx` — replace `WaffleCard`, `WaffleChip` with Paper `Card`, `Chip`.

- [ ] **Step 3: Simplify applicant layout**

Remove `useNavigationTheme` from `app/(applicant)/_layout.tsx`.

- [ ] **Step 4: Verify in simulator**

Test applicant flow if possible (requires applicant role account).

- [ ] **Step 5: Commit**

```bash
git add app/\(applicant\)/
git commit -m "feat: rebuild applicant screens with Paper components"
```

---

## Task 13: Rebuild Sub-screens (Shelter, Bikes, Payments, Documents, Settings)

**Files:**
- Rewrite: `app/(member)/shelter/index.tsx`
- Rewrite: `app/(member)/shelter/create.tsx`
- Rewrite: `app/(member)/shelter/invite.tsx`
- Rewrite: `app/(member)/bikes.tsx`
- Rewrite: `app/(member)/payments.tsx`
- Rewrite: `app/(member)/pay-dues.tsx`
- Rewrite: `app/(member)/documents.tsx`
- Rewrite: `app/(member)/settings/index.tsx`
- Rewrite: `app/(member)/member/[id].tsx`
- Rewrite: `app/(member)/profile/edit.tsx`

- [ ] **Step 1: Rebuild each sub-screen**

For each screen, read the current file, keep all hooks and business logic, rewrite JSX with Paper components. Same component mapping as Tasks 11-12.

Additional mappings for sub-screens:
| Old | Paper |
|-----|-------|
| `WaffleDialog` | `Dialog` (wrapped in `Portal`) |
| `WaffleInfoRow` | `List.Item` with title/description |
| `WaffleErrorState` | `Text` + `Button` centered |
| `WaffleLoadingState` | `ActivityIndicator` centered |
| `SectionCard` | `Card` with `Card.Title` |

- [ ] **Step 2: Commit each batch logically**

```bash
git add app/\(member\)/shelter/
git commit -m "feat: rebuild shelter screens with Paper components"

git add app/\(member\)/bikes.tsx app/\(member\)/payments.tsx app/\(member\)/pay-dues.tsx
git commit -m "feat: rebuild bikes and payment screens with Paper components"

git add app/\(member\)/documents.tsx app/\(member\)/settings/
git commit -m "feat: rebuild documents and settings screens with Paper components"

git add app/\(member\)/member/ app/\(member\)/profile/
git commit -m "feat: rebuild member detail and profile edit with Paper components"
```

---

## Task 14: Delete Old Files + Remove RNUI Dependency

**Files:**
- Delete: all files listed in the "Delete" section of the file map
- Modify: `package.json` (remove `react-native-ui-lib`)

- [ ] **Step 1: Delete old Waffle components and theme files**

```bash
rm components/ui/waffle-alert.tsx
rm components/ui/waffle-avatar.tsx
rm components/ui/waffle-bottom-sheet.tsx
rm components/ui/waffle-button.tsx
rm components/ui/waffle-card.tsx
rm components/ui/waffle-chip-select.tsx
rm components/ui/waffle-chip.tsx
rm components/ui/waffle-date-picker.tsx
rm components/ui/waffle-dialog.tsx
rm components/ui/waffle-progress.tsx
rm components/ui/waffle-skeleton.tsx
rm components/ui/waffle-text-field.tsx
rm components/ui/waffle-toggle-row.tsx
rm components/ui/section-card.tsx
rm components/ui/yes-no-chips.tsx
rm lib/rnui-theme.ts
rm lib/rnui-theme.web.ts
rm lib/theme.ts
rm hooks/use-theme-colors.ts
rm hooks/use-navigation-theme.ts
rm app/\(member\)/important-dates.tsx
```

- [ ] **Step 2: Remove react-native-ui-lib from dependencies**

```bash
npm uninstall react-native-ui-lib
```

- [ ] **Step 3: Verify no remaining RNUI imports**

```bash
grep -r "react-native-ui-lib" app/ hooks/ lib/ components/ --include="*.ts" --include="*.tsx" | grep -v node_modules
```

Expected: No matches (admin files may still reference RNUI — that's fine, they're out of scope).

- [ ] **Step 4: Run tests**

```bash
npm test
```

Fix any broken imports in test files. Business logic tests should still pass — only UI imports changed.

- [ ] **Step 5: Run lint**

```bash
npm run lint
```

Fix any lint issues.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "chore: remove RNUI dependency and delete old Waffle components"
```

---

## Task 15: Add Global Toast/Snackbar + OTA Dialog

**Files:**
- Modify: `app/_layout.tsx`
- Modify: `stores/toast-store.ts` (if needed)

- [ ] **Step 1: Add Paper Snackbar for toast notifications**

In `app/_layout.tsx`, add Paper `Snackbar` to replace the removed RNUI `Toast`:

```typescript
import { Snackbar } from 'react-native-paper';

// Inside RootLayout return, after QueryClientProvider:
<Snackbar
  visible={visible}
  onDismiss={dismiss}
  duration={4000}
  action={preset === 'error' ? { label: 'Dismiss', onPress: dismiss } : undefined}
>
  {message}
</Snackbar>
```

- [ ] **Step 2: Add Paper Dialog for OTA updates**

Replace the removed `WaffleDialog`:

```typescript
import { Button, Dialog, Portal, Text } from 'react-native-paper';

// Inside RootLayout return:
<Portal>
  <Dialog visible={showUpdateDialog} onDismiss={() => setShowUpdateDialog(false)}>
    <Dialog.Title>Update Available</Dialog.Title>
    <Dialog.Content>
      <Text variant="bodyMedium">
        A new version is ready. Restart now to get the latest improvements.
      </Text>
    </Dialog.Content>
    <Dialog.Actions>
      <Button onPress={() => setShowUpdateDialog(false)}>Later</Button>
      <Button onPress={reloadApp}>Restart</Button>
    </Dialog.Actions>
  </Dialog>
</Portal>
```

- [ ] **Step 3: Verify toast and OTA dialog work**

Trigger a toast (e.g., from a mutation) and verify it appears. OTA dialog requires an actual update — verify it renders by temporarily setting `showUpdateDialog` to `true`.

- [ ] **Step 4: Commit**

```bash
git add app/_layout.tsx
git commit -m "feat: add Paper Snackbar for toasts and Dialog for OTA updates"
```

---

## Task 16: Update Vitest Mocks + Fix Broken Tests

**Files:**
- Modify: `vitest.config.ts` (remove RNUI mock aliases)
- Modify: `__mocks__/` (remove RNUI mocks if present)
- Modify: various test files (update imports)

- [ ] **Step 1: Remove RNUI mock aliases from vitest.config.ts**

Read `vitest.config.ts` and remove any resolve aliases that reference `react-native-ui-lib`.

- [ ] **Step 2: Add react-native-paper mock if needed**

If tests import Paper components, add a simple mock:

```typescript
// __mocks__/react-native-paper.ts
export const Text = 'Text';
export const Button = 'Button';
export const useTheme = () => ({
  colors: {
    primary: '#F2A626',
    background: '#ffffff',
    surface: '#ffffff',
    onSurface: '#000000',
    onSurfaceVariant: '#666666',
    surfaceVariant: '#f0f0f0',
  },
});
export const PaperProvider = ({ children }: any) => children;
```

- [ ] **Step 3: Run full test suite**

```bash
npm test
```

Fix any remaining broken imports. All business logic tests should pass.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "test: update mocks and fix imports for Paper migration"
```

---

## Task 17: Final Verification + PR

- [ ] **Step 1: Run full lint + typecheck + test**

```bash
npm run lint && npx tsc --noEmit && npm test
```

All must pass.

- [ ] **Step 2: Test in simulator**

Walk through each flow:
- Home feed: cards appear based on state
- Directory: search, filter, tap member
- Calendar: shifts and dates grouped
- Camp: tap each item navigates to sub-screen
- Inbox: empty state renders
- Auth: sign in/out flow
- Applicant: wizard and status (if accessible)

- [ ] **Step 3: Push and create PR**

```bash
git push -u origin nick/paper-ui-rebuild
gh pr create --base develop --title "feat: rebuild UI with React Native Paper (MD3)" --body "..."
```
