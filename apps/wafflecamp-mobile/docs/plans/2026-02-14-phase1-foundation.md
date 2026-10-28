# Phase 1: Foundation Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Set up the foundational architecture — NativeWind with WaffleTheme tokens, Supabase client, Zustand + TanStack Query state management, auth screens (Apple/Google/OTP), role-based routing, and core design system components.

**Architecture:** Expo Router file-based routing with route groups per role. Zustand for client state (auth, UI). TanStack Query for server state. NativeWind (Tailwind CSS) for styling with design tokens ported from the iOS WaffleTheme.

**Tech Stack:** Expo 54, Expo Router 6, NativeWind 4, @supabase/supabase-js, Zustand, @tanstack/react-query, Vitest, React Native Testing Library

---

### Task 1: Install Dependencies

**Files:**
- Modify: `package.json`
- Modify: `app.json`

**Step 1: Install NativeWind and Tailwind CSS**

Run:
```bash
cd apps/wafflecamp-mobile
npx expo install nativewind tailwindcss @tailwindcss/postcss
```

**Step 2: Install state management and data fetching**

Run:
```bash
npx expo install @supabase/supabase-js @tanstack/react-query zustand
```

**Step 3: Install auth dependencies**

Run:
```bash
npx expo install expo-apple-authentication expo-auth-session expo-crypto expo-secure-store react-native-url-polyfill
```

**Step 4: Install testing dependencies**

Run:
```bash
npm install -D vitest @testing-library/react-native @testing-library/jest-native jsdom
```

**Step 5: Verify all packages installed**

Run: `cat package.json | grep -E "nativewind|tailwindcss|supabase|tanstack|zustand|vitest"`
Expected: All packages listed in dependencies/devDependencies

**Step 6: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: install foundation dependencies (NativeWind, Supabase, Zustand, TanStack Query, Vitest)"
```

---

### Task 2: Configure NativeWind + Tailwind with WaffleTheme Tokens

**Files:**
- Create: `tailwind.config.ts`
- Create: `global.css`
- Modify: `app/_layout.tsx` (import global.css)
- Create: `metro.config.js`
- Create: `postcss.config.js`

**Step 1: Create PostCSS config**

Create `postcss.config.js`:
```javascript
module.exports = {
  plugins: {
    '@tailwindcss/postcss': {},
  },
};
```

**Step 2: Create Metro config for NativeWind**

Create `metro.config.js`:
```javascript
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);

module.exports = withNativeWind(config, { input: './global.css' });
```

**Step 3: Create Tailwind config with WaffleTheme tokens**

Create `tailwind.config.ts`:
```typescript
import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './app/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
  ],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        waffle: {
          // Primary brand colors
          primary: 'rgb(242, 166, 38)',       // Waffle yellow-orange (#F2A626)
          'primary-variant': 'rgb(217, 140, 20)',
          'on-primary': 'rgb(59, 37, 16)',    // Dark brown text on primary
          // Secondary colors
          secondary: 'rgb(140, 89, 51)',      // Warm brown
          'secondary-variant': 'rgb(107, 68, 39)',
          'on-secondary': 'rgb(255, 255, 255)',
          // Semantic colors
          success: 'rgb(34, 197, 94)',
          warning: 'rgb(249, 115, 22)',
          error: 'rgb(239, 68, 68)',
          info: 'rgb(59, 130, 246)',
          // Status colors
          approved: 'rgb(34, 197, 94)',
          pending: 'rgb(249, 115, 22)',
          rejected: 'rgb(239, 68, 68)',
          waitlisted: 'rgb(168, 85, 247)',
        },
      },
      spacing: {
        'waffle-xxs': '2px',
        'waffle-xs': '4px',
        'waffle-sm': '8px',
        'waffle-md': '12px',
        'waffle-lg': '16px',
        'waffle-xl': '24px',
        'waffle-xxl': '32px',
        'waffle-xxxl': '48px',
      },
      borderRadius: {
        'waffle-none': '0px',
        'waffle-xs': '4px',
        'waffle-sm': '8px',
        'waffle-md': '12px',
        'waffle-lg': '16px',
        'waffle-xl': '24px',
        'waffle-full': '9999px',
      },
      boxShadow: {
        'waffle-sm': '0 1px 2px rgba(0, 0, 0, 0.1)',
        'waffle-md': '0 2px 4px rgba(0, 0, 0, 0.15)',
        'waffle-lg': '0 4px 8px rgba(0, 0, 0, 0.2)',
      },
      fontSize: {
        'waffle-display': ['34px', { lineHeight: '41px', fontWeight: '700' }],
        'waffle-headline-lg': ['22px', { lineHeight: '28px', fontWeight: '600' }],
        'waffle-headline-md': ['20px', { lineHeight: '25px', fontWeight: '600' }],
        'waffle-headline-sm': ['17px', { lineHeight: '22px', fontWeight: '600' }],
        'waffle-title': ['17px', { lineHeight: '22px', fontWeight: '500' }],
        'waffle-body-lg': ['17px', { lineHeight: '22px' }],
        'waffle-body-md': ['15px', { lineHeight: '20px' }],
        'waffle-body-sm': ['13px', { lineHeight: '18px' }],
        'waffle-label-lg': ['15px', { lineHeight: '20px', fontWeight: '500' }],
        'waffle-label-md': ['13px', { lineHeight: '18px', fontWeight: '500' }],
        'waffle-label-sm': ['11px', { lineHeight: '13px', fontWeight: '500' }],
      },
    },
  },
  plugins: [],
};

export default config;
```

**Step 4: Create global CSS**

Create `global.css`:
```css
@import "tailwindcss";
```

**Step 5: Update root layout to import global CSS**

Add to top of `app/_layout.tsx`:
```typescript
import '../global.css';
```

**Step 6: Verify NativeWind works**

Run: `npx expo start --ios`
Expected: App launches without CSS/Metro errors

**Step 7: Commit**

```bash
git add tailwind.config.ts global.css metro.config.js postcss.config.js app/_layout.tsx
git commit -m "feat: configure NativeWind with WaffleTheme design tokens"
```

---

### Task 3: Set Up Supabase Client

**Files:**
- Create: `lib/supabase.ts`
- Create: `.env.local` (add to .gitignore)

**Step 1: Add .env.local to .gitignore**

Append to `.gitignore`:
```
.env.local
```

**Step 2: Create environment file**

Create `.env.local`:
```
EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<your-anon-key>
EXPO_PUBLIC_API_BASE_URL=https://app.wafflecamp.com
```

**Step 3: Create Supabase client**

Create `lib/supabase.ts`:
```typescript
import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import 'react-native-url-polyfill/auto';

const ExpoSecureStoreAdapter = {
  getItem: (key: string) => SecureStore.getItemAsync(key),
  setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
  removeItem: (key: string) => SecureStore.deleteItemAsync(key),
};

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: ExpoSecureStoreAdapter,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

export const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL!;
```

**Step 4: Verify client initializes**

Run: `npx expo start --ios`
Expected: No errors at startup. Client initializes silently.

**Step 5: Commit**

```bash
git add lib/supabase.ts .gitignore
git commit -m "feat: configure Supabase client with secure token storage"
```

Note: Do NOT commit `.env.local`.

---

### Task 4: Create TypeScript Domain Types

**Files:**
- Create: `types/auth.ts`
- Create: `types/member.ts`

**Step 1: Create auth types**

Create `types/auth.ts`:
```typescript
export type UserRole = 'unknown' | 'applicant' | 'member' | 'admin';

export type AdminView = 'admin' | 'member';

export type ApplicationStatus =
  | 'none'
  | 'draft'
  | 'pending'
  | 'invite_sent'
  | 'interview_scheduled'
  | 'interviewed'
  | 'approved'
  | 'rejected'
  | 'waitlisted';

export function parseUserRole(role: string | undefined | null): UserRole {
  switch (role?.toLowerCase()) {
    case 'admin':
    case 'super_admin':
      return 'admin';
    case 'member':
      return 'member';
    case 'applicant':
      return 'applicant';
    default:
      return 'unknown';
  }
}

export function parseApplicationStatus(status: string | undefined | null): ApplicationStatus {
  switch (status) {
    case 'draft':
    case 'pending':
    case 'invite_sent':
    case 'interview_scheduled':
    case 'interviewed':
    case 'approved':
    case 'rejected':
    case 'waitlisted':
      return status;
    default:
      return 'none';
  }
}
```

**Step 2: Create member types**

Create `types/member.ts`:
```typescript
export interface SocialMedia {
  instagram?: string;
  twitter?: string;
  tiktok?: string;
  facebook?: string;
}

export interface MemberProfile {
  id: string;
  name?: string;
  playaName?: string;
  email?: string;
  phone?: string;
  bio?: string;
  birthday?: string;
  profilePhotoUrl?: string;
  homeCity?: string;
  socialMedia?: SocialMedia;
  showSocialsInDirectory?: boolean;
  directoryNameDisplay?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelationship?: string;
  role?: string;
  status?: string;
  adminTitle?: string;
  adminRoles?: string[];
  shiftCapabilities?: string[];
  yearJoined?: number;
  yearsAttended?: number[];
  is747Alumni?: boolean;
  referralCode?: string;
  isAttendingThisYear?: boolean;
  arrivalDate?: string;
  departureDate?: string;
  isBuildWeek?: boolean;
  buildArrivalDate?: string;
  isStrike?: boolean;
  transportMode?: string;
  containerItemCount?: number;
  containerShippingNotes?: string;
  wantsBikeRental?: boolean;
  bikeTypePreference?: string;
  dietaryRestrictions?: string[];
  hasEpipen?: boolean;
  tshirtSize?: string;
  cookOrCleanPreference?: string;
  ticketStatus?: string;
  ticketConfirmationNumber?: string;
  hasWillCallTicket?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PaymentSummary {
  status?: string;
  amountOwed?: number;
  amountPaid?: number;
  remaining?: number;
}

export interface ShelterInfo {
  id: string;
  name?: string;
  type: string;
}

export interface UpcomingShift {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  type?: string;
}

export interface ImportantDate {
  id: string;
  title: string;
  date: string;
  description?: string;
  category?: string;
}

export interface DashboardProfile {
  id: string;
  name?: string;
  email?: string;
  role?: string;
  status?: string;
  isAttendingThisYear?: boolean;
}

export interface DashboardResponse {
  profile: DashboardProfile;
  payment?: PaymentSummary;
  shelter?: ShelterInfo;
  upcomingShifts: UpcomingShift[];
  unsignedDocumentsCount: number;
  importantDates: ImportantDate[];
  referralLink: string;
}
```

**Step 3: Commit**

```bash
git add types/
git commit -m "feat: add TypeScript domain types for auth and member models"
```

---

### Task 5: Create Zustand Auth Store

**Files:**
- Create: `stores/auth-store.ts`
- Create: `__tests__/stores/auth-store.test.ts`

**Step 1: Write the failing test**

Create `__tests__/stores/auth-store.test.ts`:
```typescript
import { describe, it, expect, beforeEach } from 'vitest';
import { useAuthStore } from '@/stores/auth-store';

describe('auth-store', () => {
  beforeEach(() => {
    useAuthStore.getState().reset();
  });

  it('starts with default state', () => {
    const state = useAuthStore.getState();
    expect(state.session).toBeNull();
    expect(state.role).toBe('unknown');
    expect(state.activeView).toBe('admin');
    expect(state.isLoading).toBe(true);
  });

  it('setSession updates session and extracts role', () => {
    const mockSession = {
      user: {
        id: '123',
        app_metadata: { role: 'member' },
        user_metadata: {},
      },
    };
    useAuthStore.getState().setSession(mockSession as any);

    const state = useAuthStore.getState();
    expect(state.session).toBe(mockSession);
    expect(state.role).toBe('member');
    expect(state.isLoading).toBe(false);
  });

  it('setSession extracts admin role from app_metadata', () => {
    const mockSession = {
      user: {
        id: '456',
        app_metadata: { role: 'admin' },
        user_metadata: {},
      },
    };
    useAuthStore.getState().setSession(mockSession as any);
    expect(useAuthStore.getState().role).toBe('admin');
  });

  it('setSession falls back to user_metadata for role', () => {
    const mockSession = {
      user: {
        id: '789',
        app_metadata: {},
        user_metadata: { role: 'applicant' },
      },
    };
    useAuthStore.getState().setSession(mockSession as any);
    expect(useAuthStore.getState().role).toBe('applicant');
  });

  it('clearSession resets auth state', () => {
    const mockSession = {
      user: {
        id: '123',
        app_metadata: { role: 'member' },
        user_metadata: {},
      },
    };
    useAuthStore.getState().setSession(mockSession as any);
    useAuthStore.getState().clearSession();

    const state = useAuthStore.getState();
    expect(state.session).toBeNull();
    expect(state.role).toBe('unknown');
    expect(state.isLoading).toBe(false);
  });

  it('toggleAdminView switches between admin and member', () => {
    expect(useAuthStore.getState().activeView).toBe('admin');
    useAuthStore.getState().toggleAdminView();
    expect(useAuthStore.getState().activeView).toBe('member');
    useAuthStore.getState().toggleAdminView();
    expect(useAuthStore.getState().activeView).toBe('admin');
  });

  it('reset returns to initial state', () => {
    useAuthStore.getState().setSession({
      user: { id: '1', app_metadata: { role: 'admin' }, user_metadata: {} },
    } as any);
    useAuthStore.getState().toggleAdminView();
    useAuthStore.getState().reset();

    const state = useAuthStore.getState();
    expect(state.session).toBeNull();
    expect(state.role).toBe('unknown');
    expect(state.activeView).toBe('admin');
    expect(state.isLoading).toBe(true);
  });
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run __tests__/stores/auth-store.test.ts`
Expected: FAIL — module `@/stores/auth-store` not found

**Step 3: Create the auth store**

Create `stores/auth-store.ts`:
```typescript
import { create } from 'zustand';
import type { Session } from '@supabase/supabase-js';
import { type UserRole, type AdminView, parseUserRole } from '@/types/auth';

interface AuthState {
  session: Session | null;
  role: UserRole;
  activeView: AdminView;
  isLoading: boolean;

  setSession: (session: Session | null) => void;
  clearSession: () => void;
  toggleAdminView: () => void;
  setLoading: (loading: boolean) => void;
  reset: () => void;
}

const initialState = {
  session: null,
  role: 'unknown' as UserRole,
  activeView: 'admin' as AdminView,
  isLoading: true,
};

export const useAuthStore = create<AuthState>((set) => ({
  ...initialState,

  setSession: (session) => {
    if (!session) {
      set({ session: null, role: 'unknown', isLoading: false });
      return;
    }
    const roleString =
      (session.user.app_metadata?.role as string) ??
      (session.user.user_metadata?.role as string);
    set({
      session,
      role: parseUserRole(roleString),
      isLoading: false,
    });
  },

  clearSession: () => set({ session: null, role: 'unknown', isLoading: false }),

  toggleAdminView: () =>
    set((state) => ({
      activeView: state.activeView === 'admin' ? 'member' : 'admin',
    })),

  setLoading: (isLoading) => set({ isLoading }),

  reset: () => set(initialState),
}));
```

**Step 4: Configure Vitest**

Create `vitest.config.ts`:
```typescript
import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    globals: true,
    environment: 'jsdom',
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
```

**Step 5: Run test to verify it passes**

Run: `npx vitest run __tests__/stores/auth-store.test.ts`
Expected: All 7 tests PASS

**Step 6: Commit**

```bash
git add stores/auth-store.ts __tests__/stores/auth-store.test.ts vitest.config.ts
git commit -m "feat: add Zustand auth store with role extraction and admin view toggle"
```

---

### Task 6: Set Up TanStack Query Provider

**Files:**
- Create: `lib/query-client.ts`
- Modify: `app/_layout.tsx`

**Step 1: Create query client**

Create `lib/query-client.ts`:
```typescript
import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      retry: 2,
    },
  },
});
```

**Step 2: Update root layout with providers**

Replace `app/_layout.tsx` with:
```typescript
import '../global.css';

import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { queryClient } from '@/lib/query-client';

export const unstable_settings = {
  anchor: '(tabs)',
};

export default function RootLayout() {
  const colorScheme = useColorScheme();

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <Stack>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
        </Stack>
        <StatusBar style="auto" />
      </ThemeProvider>
    </QueryClientProvider>
  );
}
```

**Step 3: Verify app still launches**

Run: `npx expo start --ios`
Expected: App launches with QueryClientProvider wrapping the tree

**Step 4: Commit**

```bash
git add lib/query-client.ts app/_layout.tsx
git commit -m "feat: add TanStack Query provider to root layout"
```

---

### Task 7: Core Design System — WaffleButton

**Files:**
- Create: `components/ui/waffle-button.tsx`
- Create: `__tests__/components/ui/waffle-button.test.tsx`

**Step 1: Write the failing test**

Create `__tests__/components/ui/waffle-button.test.tsx`:
```typescript
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react-native';
import { WaffleButton } from '@/components/ui/waffle-button';

describe('WaffleButton', () => {
  it('renders label text', () => {
    const { getByText } = render(<WaffleButton label="Sign In" onPress={() => {}} />);
    expect(getByText('Sign In')).toBeTruthy();
  });

  it('calls onPress when tapped', () => {
    const onPress = vi.fn();
    const { getByText } = render(<WaffleButton label="Tap Me" onPress={onPress} />);
    fireEvent.press(getByText('Tap Me'));
    expect(onPress).toHaveBeenCalledOnce();
  });

  it('does not call onPress when disabled', () => {
    const onPress = vi.fn();
    const { getByText } = render(
      <WaffleButton label="Disabled" onPress={onPress} disabled />
    );
    fireEvent.press(getByText('Disabled'));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('shows loading indicator when loading', () => {
    const { getByTestId, queryByText } = render(
      <WaffleButton label="Submit" onPress={() => {}} loading />
    );
    expect(getByTestId('waffle-button-loading')).toBeTruthy();
    expect(queryByText('Submit')).toBeNull();
  });
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run __tests__/components/ui/waffle-button.test.tsx`
Expected: FAIL — module not found

**Step 3: Implement WaffleButton**

Create `components/ui/waffle-button.tsx`:
```typescript
import { ActivityIndicator, Pressable, Text } from 'react-native';

type ButtonVariant = 'primary' | 'secondary' | 'outlined' | 'ghost' | 'destructive';
type ButtonSize = 'sm' | 'md' | 'lg';

interface WaffleButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
}

const variantStyles: Record<ButtonVariant, string> = {
  primary: 'bg-waffle-primary',
  secondary: 'bg-waffle-secondary',
  outlined: 'border border-waffle-primary bg-transparent',
  ghost: 'bg-transparent',
  destructive: 'bg-waffle-error',
};

const variantTextStyles: Record<ButtonVariant, string> = {
  primary: 'text-waffle-on-primary',
  secondary: 'text-waffle-on-secondary',
  outlined: 'text-waffle-primary',
  ghost: 'text-waffle-primary',
  destructive: 'text-white',
};

const sizeStyles: Record<ButtonSize, string> = {
  sm: 'px-waffle-md py-waffle-xs',
  md: 'px-waffle-lg py-waffle-sm',
  lg: 'px-waffle-xl py-waffle-md',
};

const sizeTextStyles: Record<ButtonSize, string> = {
  sm: 'text-waffle-label-md',
  md: 'text-waffle-label-lg',
  lg: 'text-waffle-body-lg',
};

export function WaffleButton({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
}: WaffleButtonProps) {
  return (
    <Pressable
      onPress={disabled || loading ? undefined : onPress}
      disabled={disabled || loading}
      className={`items-center justify-center rounded-waffle-md ${variantStyles[variant]} ${sizeStyles[size]} ${disabled ? 'opacity-50' : ''}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || loading }}
    >
      {loading ? (
        <ActivityIndicator
          testID="waffle-button-loading"
          color={variant === 'primary' ? '#3B2510' : '#F2A626'}
        />
      ) : (
        <Text
          className={`font-semibold ${variantTextStyles[variant]} ${sizeTextStyles[size]}`}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run __tests__/components/ui/waffle-button.test.tsx`
Expected: All 4 tests PASS

**Step 5: Commit**

```bash
git add components/ui/waffle-button.tsx __tests__/components/ui/waffle-button.test.tsx
git commit -m "feat: add WaffleButton component with variants, sizes, loading state"
```

---

### Task 8: Core Design System — WaffleTextField

**Files:**
- Create: `components/ui/waffle-text-field.tsx`
- Create: `__tests__/components/ui/waffle-text-field.test.tsx`

**Step 1: Write the failing test**

Create `__tests__/components/ui/waffle-text-field.test.tsx`:
```typescript
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react-native';
import { WaffleTextField } from '@/components/ui/waffle-text-field';

describe('WaffleTextField', () => {
  it('renders with placeholder', () => {
    const { getByPlaceholderText } = render(
      <WaffleTextField placeholder="Enter email" value="" onChangeText={() => {}} />
    );
    expect(getByPlaceholderText('Enter email')).toBeTruthy();
  });

  it('calls onChangeText when typing', () => {
    const onChangeText = vi.fn();
    const { getByPlaceholderText } = render(
      <WaffleTextField placeholder="Email" value="" onChangeText={onChangeText} />
    );
    fireEvent.changeText(getByPlaceholderText('Email'), 'test@example.com');
    expect(onChangeText).toHaveBeenCalledWith('test@example.com');
  });

  it('shows error message when provided', () => {
    const { getByText } = render(
      <WaffleTextField
        placeholder="Email"
        value=""
        onChangeText={() => {}}
        error="Invalid email"
      />
    );
    expect(getByText('Invalid email')).toBeTruthy();
  });

  it('shows label when provided', () => {
    const { getByText } = render(
      <WaffleTextField
        label="Email Address"
        placeholder="Enter email"
        value=""
        onChangeText={() => {}}
      />
    );
    expect(getByText('Email Address')).toBeTruthy();
  });
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run __tests__/components/ui/waffle-text-field.test.tsx`
Expected: FAIL

**Step 3: Implement WaffleTextField**

Create `components/ui/waffle-text-field.tsx`:
```typescript
import { TextInput, View, Text, type TextInputProps } from 'react-native';

interface WaffleTextFieldProps extends Omit<TextInputProps, 'className'> {
  label?: string;
  error?: string;
  helperText?: string;
}

export function WaffleTextField({
  label,
  error,
  helperText,
  ...inputProps
}: WaffleTextFieldProps) {
  return (
    <View className="gap-waffle-xs">
      {label && (
        <Text className="text-waffle-label-md text-gray-700 dark:text-gray-300">
          {label}
        </Text>
      )}
      <TextInput
        className={`rounded-waffle-sm border px-waffle-md py-waffle-sm text-waffle-body-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 ${
          error
            ? 'border-waffle-error'
            : 'border-gray-300 dark:border-gray-600 focus:border-waffle-primary'
        }`}
        placeholderTextColor="#9CA3AF"
        {...inputProps}
      />
      {error && (
        <Text className="text-waffle-label-sm text-waffle-error">{error}</Text>
      )}
      {helperText && !error && (
        <Text className="text-waffle-label-sm text-gray-500">{helperText}</Text>
      )}
    </View>
  );
}
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run __tests__/components/ui/waffle-text-field.test.tsx`
Expected: All 4 tests PASS

**Step 5: Commit**

```bash
git add components/ui/waffle-text-field.tsx __tests__/components/ui/waffle-text-field.test.tsx
git commit -m "feat: add WaffleTextField component with label, error, and helper text"
```

---

### Task 9: Core Design System — WaffleCard and WaffleAlert

**Files:**
- Create: `components/ui/waffle-card.tsx`
- Create: `components/ui/waffle-alert.tsx`

**Step 1: Create WaffleCard**

Create `components/ui/waffle-card.tsx`:
```typescript
import { View, Text, type ViewProps } from 'react-native';
import type { PropsWithChildren } from 'react';

interface WaffleCardProps extends PropsWithChildren {
  title?: string;
  subtitle?: string;
  className?: string;
}

export function WaffleCard({ title, subtitle, children, className = '' }: WaffleCardProps) {
  return (
    <View
      className={`rounded-waffle-md bg-white dark:bg-gray-800 p-waffle-lg shadow-waffle-sm ${className}`}
    >
      {title && (
        <Text className="text-waffle-headline-sm text-gray-900 dark:text-gray-100">
          {title}
        </Text>
      )}
      {subtitle && (
        <Text className="text-waffle-body-md text-gray-500 dark:text-gray-400 mt-waffle-xxs">
          {subtitle}
        </Text>
      )}
      {(title || subtitle) && children && <View className="mt-waffle-md" />}
      {children}
    </View>
  );
}

interface WaffleListRowProps extends PropsWithChildren {
  className?: string;
}

export function WaffleListRow({ children, className = '' }: WaffleListRowProps) {
  return (
    <View
      className={`flex-row items-center px-waffle-lg py-waffle-md border-b border-gray-100 dark:border-gray-700 ${className}`}
    >
      {children}
    </View>
  );
}

interface WaffleInfoRowProps {
  label: string;
  value: string;
}

export function WaffleInfoRow({ label, value }: WaffleInfoRowProps) {
  return (
    <View className="flex-row justify-between py-waffle-xs">
      <Text className="text-waffle-body-md text-gray-500 dark:text-gray-400">{label}</Text>
      <Text className="text-waffle-body-md text-gray-900 dark:text-gray-100 font-medium">
        {value}
      </Text>
    </View>
  );
}
```

**Step 2: Create WaffleAlert**

Create `components/ui/waffle-alert.tsx`:
```typescript
import { View, Text, ActivityIndicator } from 'react-native';
import { WaffleButton } from './waffle-button';

interface EmptyStateProps {
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function WaffleEmptyState({ title, message, actionLabel, onAction }: EmptyStateProps) {
  return (
    <View className="flex-1 items-center justify-center p-waffle-xl">
      <Text className="text-waffle-headline-md text-gray-900 dark:text-gray-100 text-center">
        {title}
      </Text>
      {message && (
        <Text className="text-waffle-body-md text-gray-500 dark:text-gray-400 text-center mt-waffle-sm">
          {message}
        </Text>
      )}
      {actionLabel && onAction && (
        <View className="mt-waffle-lg">
          <WaffleButton label={actionLabel} onPress={onAction} variant="outlined" />
        </View>
      )}
    </View>
  );
}

interface ErrorStateProps {
  message?: string;
  onRetry?: () => void;
}

export function WaffleErrorState({
  message = 'Something went wrong',
  onRetry,
}: ErrorStateProps) {
  return (
    <View className="flex-1 items-center justify-center p-waffle-xl">
      <Text className="text-waffle-headline-md text-waffle-error text-center">{message}</Text>
      {onRetry && (
        <View className="mt-waffle-lg">
          <WaffleButton label="Try Again" onPress={onRetry} variant="outlined" />
        </View>
      )}
    </View>
  );
}

export function WaffleLoadingState() {
  return (
    <View className="flex-1 items-center justify-center">
      <ActivityIndicator size="large" color="#F2A626" />
    </View>
  );
}

type AlertVariant = 'info' | 'success' | 'warning' | 'error';

interface AlertBannerProps {
  variant: AlertVariant;
  title: string;
  message?: string;
}

const alertVariantStyles: Record<AlertVariant, string> = {
  info: 'bg-blue-50 dark:bg-blue-900/20 border-waffle-info',
  success: 'bg-green-50 dark:bg-green-900/20 border-waffle-success',
  warning: 'bg-orange-50 dark:bg-orange-900/20 border-waffle-warning',
  error: 'bg-red-50 dark:bg-red-900/20 border-waffle-error',
};

const alertTextStyles: Record<AlertVariant, string> = {
  info: 'text-waffle-info',
  success: 'text-waffle-success',
  warning: 'text-waffle-warning',
  error: 'text-waffle-error',
};

export function WaffleAlertBanner({ variant, title, message }: AlertBannerProps) {
  return (
    <View
      className={`rounded-waffle-sm border-l-4 p-waffle-md ${alertVariantStyles[variant]}`}
    >
      <Text className={`text-waffle-label-lg font-semibold ${alertTextStyles[variant]}`}>
        {title}
      </Text>
      {message && (
        <Text className="text-waffle-body-sm text-gray-600 dark:text-gray-300 mt-waffle-xxs">
          {message}
        </Text>
      )}
    </View>
  );
}
```

**Step 3: Commit**

```bash
git add components/ui/waffle-card.tsx components/ui/waffle-alert.tsx
git commit -m "feat: add WaffleCard, WaffleListRow, WaffleInfoRow, and WaffleAlert components"
```

---

### Task 10: Auth Screen — Sign In

**Files:**
- Create: `app/(auth)/_layout.tsx`
- Create: `app/(auth)/sign-in.tsx`
- Create: `app/(auth)/otp-verify.tsx`

**Step 1: Create auth layout**

Create `app/(auth)/_layout.tsx`:
```typescript
import { Stack } from 'expo-router';

export default function AuthLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="otp-verify" options={{ presentation: 'modal' }} />
    </Stack>
  );
}
```

**Step 2: Create sign-in screen**

Create `app/(auth)/sign-in.tsx`:
```typescript
import { useState } from 'react';
import { View, Text, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { router } from 'expo-router';
import * as AppleAuthentication from 'expo-apple-authentication';
import { supabase } from '@/lib/supabase';
import { WaffleButton } from '@/components/ui/waffle-button';
import { WaffleTextField } from '@/components/ui/waffle-text-field';
import { WaffleAlertBanner } from '@/components/ui/waffle-alert';

export default function SignInScreen() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAppleSignIn() {
    try {
      setLoading(true);
      setError(null);
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });

      if (credential.identityToken) {
        const { error: supaError } = await supabase.auth.signInWithIdToken({
          provider: 'apple',
          token: credential.identityToken,
        });
        if (supaError) throw supaError;
      }
    } catch (e: any) {
      if (e.code !== 'ERR_REQUEST_CANCELED') {
        setError(e.message || 'Apple sign-in failed');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleEmailOTP() {
    if (!email.trim()) {
      setError('Please enter your email');
      return;
    }
    try {
      setLoading(true);
      setError(null);
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: email.trim(),
      });
      if (otpError) throw otpError;
      router.push({ pathname: '/(auth)/otp-verify', params: { email: email.trim() } });
    } catch (e: any) {
      setError(e.message || 'Failed to send verification code');
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      className="flex-1 bg-white dark:bg-gray-900"
    >
      <ScrollView
        contentContainerClassName="flex-1 justify-center px-waffle-xl"
        keyboardShouldPersistTaps="handled"
      >
        {/* Hero */}
        <View className="items-center mb-waffle-xxl">
          <Text className="text-waffle-display text-center text-gray-900 dark:text-gray-100">
            Your Next{'\n'}Adventure Awaits
          </Text>
          <Text className="text-waffle-body-lg text-gray-500 dark:text-gray-400 text-center mt-waffle-sm">
            Join Waffles & House camp.{'\n'}Connect with fellow breakfast enthusiasts.
          </Text>
        </View>

        {error && (
          <View className="mb-waffle-lg">
            <WaffleAlertBanner variant="error" title="Sign In Error" message={error} />
          </View>
        )}

        {/* Social Auth */}
        <View className="gap-waffle-md mb-waffle-xl">
          {Platform.OS === 'ios' && (
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={12}
              style={{ height: 48 }}
              onPress={handleAppleSignIn}
            />
          )}
        </View>

        {/* Divider */}
        <View className="flex-row items-center mb-waffle-xl">
          <View className="flex-1 h-px bg-gray-200 dark:bg-gray-700" />
          <Text className="mx-waffle-md text-waffle-label-md text-gray-400">
            or continue with email
          </Text>
          <View className="flex-1 h-px bg-gray-200 dark:bg-gray-700" />
        </View>

        {/* Email OTP */}
        <View className="gap-waffle-md">
          <WaffleTextField
            label="Email Address"
            placeholder="you@example.com"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <WaffleButton
            label="Send Verification Code"
            onPress={handleEmailOTP}
            loading={loading}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
```

**Step 3: Create OTP verification screen**

Create `app/(auth)/otp-verify.tsx`:
```typescript
import { useState } from 'react';
import { View, Text, KeyboardAvoidingView, Platform } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { WaffleButton } from '@/components/ui/waffle-button';
import { WaffleTextField } from '@/components/ui/waffle-text-field';
import { WaffleAlertBanner } from '@/components/ui/waffle-alert';

export default function OTPVerifyScreen() {
  const { email } = useLocalSearchParams<{ email: string }>();
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleVerify() {
    if (!token.trim()) {
      setError('Please enter the verification code');
      return;
    }
    try {
      setLoading(true);
      setError(null);
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email: email!,
        token: token.trim(),
        type: 'email',
      });
      if (verifyError) throw verifyError;
      // Auth state listener in root layout handles navigation
      router.dismissAll();
    } catch (e: any) {
      setError(e.message || 'Verification failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    try {
      setLoading(true);
      setError(null);
      const { error: resendError } = await supabase.auth.signInWithOtp({
        email: email!,
      });
      if (resendError) throw resendError;
    } catch (e: any) {
      setError(e.message || 'Failed to resend code');
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      className="flex-1 bg-white dark:bg-gray-900 justify-center px-waffle-xl"
    >
      <Text className="text-waffle-headline-lg text-center text-gray-900 dark:text-gray-100 mb-waffle-sm">
        Check Your Email
      </Text>
      <Text className="text-waffle-body-md text-center text-gray-500 dark:text-gray-400 mb-waffle-xl">
        We sent a verification code to{'\n'}
        <Text className="font-semibold text-gray-900 dark:text-gray-100">{email}</Text>
      </Text>

      {error && (
        <View className="mb-waffle-lg">
          <WaffleAlertBanner variant="error" title="Verification Error" message={error} />
        </View>
      )}

      <View className="gap-waffle-md">
        <WaffleTextField
          label="Verification Code"
          placeholder="Enter 6-digit code"
          value={token}
          onChangeText={setToken}
          keyboardType="number-pad"
          autoFocus
        />
        <WaffleButton label="Verify" onPress={handleVerify} loading={loading} />
        <WaffleButton label="Resend Code" onPress={handleResend} variant="ghost" />
      </View>
    </KeyboardAvoidingView>
  );
}
```

**Step 4: Commit**

```bash
git add app/\(auth\)/
git commit -m "feat: add auth screens (sign-in with Apple/OTP, OTP verification)"
```

---

### Task 11: Root Layout with Auth Gate and Role Routing

**Files:**
- Create: `app/(member)/_layout.tsx`
- Create: `app/(member)/(tabs)/_layout.tsx`
- Create: `app/(member)/(tabs)/dashboard.tsx` (placeholder)
- Create: `app/(applicant)/_layout.tsx`
- Create: `app/(applicant)/status.tsx` (placeholder)
- Create: `app/(admin)/_layout.tsx`
- Create: `app/(admin)/(tabs)/_layout.tsx`
- Create: `app/(admin)/(tabs)/applications.tsx` (placeholder)
- Modify: `app/_layout.tsx` (auth gate + role routing)

**Step 1: Create member route group**

Create `app/(member)/_layout.tsx`:
```typescript
import { Stack } from 'expo-router';

export default function MemberLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="profile" options={{ presentation: 'card' }} />
      <Stack.Screen name="settings" options={{ presentation: 'card' }} />
    </Stack>
  );
}
```

Create `app/(member)/(tabs)/_layout.tsx`:
```typescript
import { Tabs } from 'expo-router';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { HapticTab } from '@/components/haptic-tab';

export default function MemberTabLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: '#F2A626',
        tabBarButton: HapticTab,
      }}
    >
      <Tabs.Screen
        name="dashboard"
        options={{
          title: 'Dashboard',
          tabBarIcon: ({ color }) => <IconSymbol size={24} name="house.fill" color={color} />,
        }}
      />
      <Tabs.Screen
        name="directory"
        options={{
          title: 'Directory',
          tabBarIcon: ({ color }) => <IconSymbol size={24} name="paperplane.fill" color={color} />,
        }}
      />
      <Tabs.Screen
        name="shifts"
        options={{
          title: 'Shifts',
          tabBarIcon: ({ color }) => <IconSymbol size={24} name="paperplane.fill" color={color} />,
        }}
      />
      <Tabs.Screen
        name="documents"
        options={{
          title: 'Docs',
          tabBarIcon: ({ color }) => <IconSymbol size={24} name="paperplane.fill" color={color} />,
        }}
      />
      <Tabs.Screen
        name="payments"
        options={{
          title: 'Payments',
          tabBarIcon: ({ color }) => <IconSymbol size={24} name="paperplane.fill" color={color} />,
        }}
      />
    </Tabs>
  );
}
```

Create `app/(member)/(tabs)/dashboard.tsx`:
```typescript
import { View, Text } from 'react-native';

export default function DashboardScreen() {
  return (
    <View className="flex-1 items-center justify-center bg-white dark:bg-gray-900">
      <Text className="text-waffle-headline-lg text-gray-900 dark:text-gray-100">Dashboard</Text>
      <Text className="text-waffle-body-md text-gray-500 mt-waffle-sm">Coming in Phase 2</Text>
    </View>
  );
}
```

**Step 2: Create placeholder screens for member tabs**

Create `app/(member)/(tabs)/directory.tsx`:
```typescript
import { View, Text } from 'react-native';

export default function DirectoryScreen() {
  return (
    <View className="flex-1 items-center justify-center bg-white dark:bg-gray-900">
      <Text className="text-waffle-headline-lg text-gray-900 dark:text-gray-100">Directory</Text>
      <Text className="text-waffle-body-md text-gray-500 mt-waffle-sm">Coming in Phase 2</Text>
    </View>
  );
}
```

Create `app/(member)/(tabs)/shifts.tsx`:
```typescript
import { View, Text } from 'react-native';

export default function ShiftsScreen() {
  return (
    <View className="flex-1 items-center justify-center bg-white dark:bg-gray-900">
      <Text className="text-waffle-headline-lg text-gray-900 dark:text-gray-100">Shifts</Text>
      <Text className="text-waffle-body-md text-gray-500 mt-waffle-sm">Coming in Phase 2</Text>
    </View>
  );
}
```

Create `app/(member)/(tabs)/documents.tsx`:
```typescript
import { View, Text } from 'react-native';

export default function DocumentsScreen() {
  return (
    <View className="flex-1 items-center justify-center bg-white dark:bg-gray-900">
      <Text className="text-waffle-headline-lg text-gray-900 dark:text-gray-100">Documents</Text>
      <Text className="text-waffle-body-md text-gray-500 mt-waffle-sm">Coming in Phase 2</Text>
    </View>
  );
}
```

Create `app/(member)/(tabs)/payments.tsx`:
```typescript
import { View, Text } from 'react-native';

export default function PaymentsScreen() {
  return (
    <View className="flex-1 items-center justify-center bg-white dark:bg-gray-900">
      <Text className="text-waffle-headline-lg text-gray-900 dark:text-gray-100">Payments</Text>
      <Text className="text-waffle-body-md text-gray-500 mt-waffle-sm">Coming in Phase 2</Text>
    </View>
  );
}
```

**Step 3: Create applicant route group**

Create `app/(applicant)/_layout.tsx`:
```typescript
import { Stack } from 'expo-router';

export default function ApplicantLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="status" />
    </Stack>
  );
}
```

Create `app/(applicant)/status.tsx`:
```typescript
import { View, Text } from 'react-native';

export default function ApplicationStatusScreen() {
  return (
    <View className="flex-1 items-center justify-center bg-white dark:bg-gray-900">
      <Text className="text-waffle-headline-lg text-gray-900 dark:text-gray-100">
        Application Status
      </Text>
      <Text className="text-waffle-body-md text-gray-500 mt-waffle-sm">Coming in Phase 3</Text>
    </View>
  );
}
```

**Step 4: Create admin route group**

Create `app/(admin)/_layout.tsx`:
```typescript
import { Stack } from 'expo-router';

export default function AdminLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
    </Stack>
  );
}
```

Create `app/(admin)/(tabs)/_layout.tsx`:
```typescript
import { Tabs } from 'expo-router';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { HapticTab } from '@/components/haptic-tab';

export default function AdminTabLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: '#F2A626',
        tabBarButton: HapticTab,
      }}
    >
      <Tabs.Screen
        name="applications"
        options={{
          title: 'Applications',
          tabBarIcon: ({ color }) => <IconSymbol size={24} name="paperplane.fill" color={color} />,
        }}
      />
    </Tabs>
  );
}
```

Create `app/(admin)/(tabs)/applications.tsx`:
```typescript
import { View, Text } from 'react-native';
import { WaffleButton } from '@/components/ui/waffle-button';
import { useAuthStore } from '@/stores/auth-store';

export default function ApplicationsScreen() {
  const toggleAdminView = useAuthStore((s) => s.toggleAdminView);

  return (
    <View className="flex-1 items-center justify-center bg-white dark:bg-gray-900">
      <Text className="text-waffle-headline-lg text-gray-900 dark:text-gray-100">
        Applications
      </Text>
      <Text className="text-waffle-body-md text-gray-500 mt-waffle-sm">Coming in Phase 3</Text>
      <View className="mt-waffle-xl">
        <WaffleButton
          label="Switch to Member View"
          onPress={toggleAdminView}
          variant="outlined"
        />
      </View>
    </View>
  );
}
```

**Step 5: Update root layout with auth gate and role routing**

Replace `app/_layout.tsx`:
```typescript
import '../global.css';

import { useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { Slot, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';

import { queryClient } from '@/lib/query-client';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/stores/auth-store';
import { WaffleLoadingState } from '@/components/ui/waffle-alert';

function AuthGate() {
  const router = useRouter();
  const segments = useSegments();
  const { session, role, activeView, isLoading, setSession, setLoading } = useAuthStore();

  // Listen for auth state changes
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Route based on auth state and role
  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';

    if (!session && !inAuthGroup) {
      router.replace('/(auth)/sign-in');
    } else if (session && inAuthGroup) {
      // Signed in, redirect to appropriate role group
      if (role === 'admin') {
        if (activeView === 'member') {
          router.replace('/(member)/(tabs)/dashboard');
        } else {
          router.replace('/(admin)/(tabs)/applications');
        }
      } else if (role === 'member') {
        router.replace('/(member)/(tabs)/dashboard');
      } else if (role === 'applicant') {
        router.replace('/(applicant)/status');
      } else {
        // Unknown role, stay on auth
        router.replace('/(auth)/sign-in');
      }
    }
  }, [session, role, activeView, isLoading]);

  if (isLoading) {
    return <WaffleLoadingState />;
  }

  return <Slot />;
}

export default function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthGate />
      <StatusBar style="auto" />
    </QueryClientProvider>
  );
}
```

**Step 6: Remove old (tabs) directory**

Delete the old `app/(tabs)/` directory since we've replaced it with role-based route groups.

**Step 7: Verify auth flow**

Run: `npx expo start --ios`
Expected:
- App launches → loading spinner → redirects to sign-in screen
- Sign-in screen shows Apple button (iOS), email field, and "Send Verification Code" button

**Step 8: Commit**

```bash
git add app/ stores/
git commit -m "feat: add role-based routing with auth gate, member/applicant/admin route groups"
```

---

### Task 12: Design System Exports and Barrel File

**Files:**
- Create: `components/ui/index.ts`

**Step 1: Create barrel export**

Create `components/ui/index.ts`:
```typescript
export { WaffleButton } from './waffle-button';
export { WaffleTextField } from './waffle-text-field';
export { WaffleCard, WaffleListRow, WaffleInfoRow } from './waffle-card';
export {
  WaffleEmptyState,
  WaffleErrorState,
  WaffleLoadingState,
  WaffleAlertBanner,
} from './waffle-alert';
```

**Step 2: Commit**

```bash
git add components/ui/index.ts
git commit -m "feat: add design system barrel export"
```

---

### Task 13: Add Test Script and Run Full Suite

**Files:**
- Modify: `package.json` (add test scripts)

**Step 1: Add test scripts to package.json**

Add to `scripts` in `package.json`:
```json
"test": "vitest run",
"test:watch": "vitest"
```

**Step 2: Run full test suite**

Run: `npm test`
Expected: All tests pass (auth-store + waffle-button + waffle-text-field)

**Step 3: Commit**

```bash
git add package.json
git commit -m "chore: add test scripts for Vitest"
```

---

## Phase 1 Complete Checklist

After all 13 tasks:
- [x] NativeWind configured with WaffleTheme tokens
- [x] Supabase client with secure token storage
- [x] TypeScript domain types (auth, member)
- [x] Zustand auth store with role extraction + admin view toggle
- [x] TanStack Query provider in root layout
- [x] WaffleButton (5 variants, 3 sizes, loading state)
- [x] WaffleTextField (label, error, helper text)
- [x] WaffleCard, WaffleListRow, WaffleInfoRow
- [x] WaffleEmptyState, WaffleErrorState, WaffleLoadingState, WaffleAlertBanner
- [x] Sign-in screen (Apple + Email OTP)
- [x] OTP verification screen
- [x] Auth gate with role-based routing
- [x] Route groups: (auth), (member), (applicant), (admin)
- [x] Admin ↔ member view toggle
- [x] Placeholder screens for all member/applicant/admin tabs
- [x] Vitest configured with tests for stores and components
- [x] 13 commits with clear messages
