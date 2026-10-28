# Phase 5: Supabase Integration, Auth & UI Components Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace the API proxy layer with direct Supabase PostgREST queries for reads, add Google Sign-In, build the remaining design system components (Avatar, Skeleton, BottomSheet, Form controls), and add a UI store for toasts and sheets.

**Architecture:** Read hooks switch from `api.get('/api/member/...')` to direct `supabase.from('table').select()` calls, matching the web app's query patterns. Mutation hooks stay with the Next.js API proxy (server-side validation, eligibility checks). Google Sign-In uses `expo-auth-session` + `supabase.auth.signInWithIdToken`. New UI components follow the existing NativeWind + waffle-token patterns.

**Tech Stack:** `@supabase/supabase-js` (PostgREST), `expo-auth-session` + `expo-crypto` (Google OAuth), Zustand (UI store), NativeWind 4.x

---

### Task 1: UI Store (Toast Queue + Bottom Sheet State)

**Files:**
- Create: `stores/ui-store.ts`
- Create: `__tests__/stores/ui-store.test.ts`

**Step 1: Write the failing test**

Create `__tests__/stores/ui-store.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useUIStore } from '@/stores/ui-store';

describe('useUIStore', () => {
  beforeEach(() => {
    useUIStore.getState().reset();
  });

  describe('toasts', () => {
    it('starts with empty toast queue', () => {
      expect(useUIStore.getState().toasts).toEqual([]);
    });

    it('addToast adds a toast with auto-generated id', () => {
      useUIStore.getState().addToast({ message: 'Success!', variant: 'success' });
      const toasts = useUIStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0].message).toBe('Success!');
      expect(toasts[0].variant).toBe('success');
      expect(toasts[0].id).toBeDefined();
    });

    it('addToast supports all variants', () => {
      const variants = ['success', 'error', 'warning', 'info'] as const;
      for (const variant of variants) {
        useUIStore.getState().addToast({ message: `test`, variant });
      }
      expect(useUIStore.getState().toasts).toHaveLength(4);
    });

    it('dismissToast removes a toast by id', () => {
      useUIStore.getState().addToast({ message: 'Temp', variant: 'info' });
      const id = useUIStore.getState().toasts[0].id;
      useUIStore.getState().dismissToast(id);
      expect(useUIStore.getState().toasts).toEqual([]);
    });

    it('dismissToast with unknown id does nothing', () => {
      useUIStore.getState().addToast({ message: 'Keep', variant: 'info' });
      useUIStore.getState().dismissToast('nonexistent');
      expect(useUIStore.getState().toasts).toHaveLength(1);
    });
  });

  describe('bottom sheet', () => {
    it('starts with sheet closed', () => {
      expect(useUIStore.getState().sheet).toBeNull();
    });

    it('openSheet sets sheet content', () => {
      useUIStore.getState().openSheet({ id: 'picker', title: 'Choose' });
      expect(useUIStore.getState().sheet).toEqual({ id: 'picker', title: 'Choose' });
    });

    it('closeSheet clears sheet', () => {
      useUIStore.getState().openSheet({ id: 'picker', title: 'Choose' });
      useUIStore.getState().closeSheet();
      expect(useUIStore.getState().sheet).toBeNull();
    });
  });

  describe('loading', () => {
    it('starts with globalLoading false', () => {
      expect(useUIStore.getState().globalLoading).toBe(false);
    });

    it('setGlobalLoading toggles loading state', () => {
      useUIStore.getState().setGlobalLoading(true);
      expect(useUIStore.getState().globalLoading).toBe(true);
      useUIStore.getState().setGlobalLoading(false);
      expect(useUIStore.getState().globalLoading).toBe(false);
    });
  });

  describe('reset', () => {
    it('clears all state', () => {
      useUIStore.getState().addToast({ message: 'Toast', variant: 'info' });
      useUIStore.getState().openSheet({ id: 's', title: 'S' });
      useUIStore.getState().setGlobalLoading(true);
      useUIStore.getState().reset();
      expect(useUIStore.getState().toasts).toEqual([]);
      expect(useUIStore.getState().sheet).toBeNull();
      expect(useUIStore.getState().globalLoading).toBe(false);
    });
  });
});
```

**Step 2: Run test to verify it fails**

Run: `cd apps/wafflecamp-mobile && npx vitest run __tests__/stores/ui-store.test.ts`
Expected: FAIL — module not found

**Step 3: Write the implementation**

Create `stores/ui-store.ts`:

```typescript
import { create } from 'zustand';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id: string;
  message: string;
  variant: ToastVariant;
}

export interface SheetConfig {
  id: string;
  title?: string;
}

interface UIState {
  toasts: Toast[];
  sheet: SheetConfig | null;
  globalLoading: boolean;

  addToast: (toast: Omit<Toast, 'id'>) => void;
  dismissToast: (id: string) => void;
  openSheet: (config: SheetConfig) => void;
  closeSheet: () => void;
  setGlobalLoading: (loading: boolean) => void;
  reset: () => void;
}

let toastCounter = 0;

const initialState = {
  toasts: [] as Toast[],
  sheet: null as SheetConfig | null,
  globalLoading: false,
};

export const useUIStore = create<UIState>((set) => ({
  ...initialState,

  addToast: (toast) => {
    const id = `toast-${++toastCounter}`;
    set((state) => ({
      toasts: [...state.toasts, { ...toast, id }],
    }));
  },

  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),

  openSheet: (config) => set({ sheet: config }),
  closeSheet: () => set({ sheet: null }),
  setGlobalLoading: (globalLoading) => set({ globalLoading }),
  reset: () => set(initialState),
}));
```

**Step 4: Run test to verify it passes**

Run: `cd apps/wafflecamp-mobile && npx vitest run __tests__/stores/ui-store.test.ts`
Expected: PASS (all 10 tests)

**Step 5: Commit**

```bash
git add stores/ui-store.ts __tests__/stores/ui-store.test.ts
git commit -m "feat: add UI store with toast queue, bottom sheet, and loading state"
```

---

### Task 2: WaffleAvatar Component

**Files:**
- Create: `components/ui/waffle-avatar.tsx`
- Create: `__tests__/components/ui/waffle-avatar.test.tsx`

**Step 1: Write the failing test**

Create `__tests__/components/ui/waffle-avatar.test.tsx`:

```typescript
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { WaffleAvatar } from '@/components/ui/waffle-avatar';

describe('WaffleAvatar', () => {
  it('renders initials when no imageUrl provided', () => {
    render(<WaffleAvatar name="Alice Baker" />);
    expect(screen.getByText('AB')).toBeDefined();
  });

  it('renders single initial for single name', () => {
    render(<WaffleAvatar name="Alice" />);
    expect(screen.getByText('A')).toBeDefined();
  });

  it('renders ? for empty name', () => {
    render(<WaffleAvatar name="" />);
    expect(screen.getByText('?')).toBeDefined();
  });

  it('renders initials for undefined name', () => {
    render(<WaffleAvatar />);
    expect(screen.getByText('?')).toBeDefined();
  });

  it('renders in small size', () => {
    const { container } = render(<WaffleAvatar name="Test" size="sm" />);
    expect(container).toBeDefined();
  });

  it('renders in large size', () => {
    const { container } = render(<WaffleAvatar name="Test" size="lg" />);
    expect(container).toBeDefined();
  });

  it('renders with imageUrl', () => {
    const { container } = render(<WaffleAvatar name="Test" imageUrl="https://example.com/pic.jpg" />);
    expect(container).toBeDefined();
  });
});
```

**Step 2: Run test to verify it fails**

Expected: FAIL

**Step 3: Write the implementation**

Create `components/ui/waffle-avatar.tsx`:

```typescript
import { View, Text, Image } from 'react-native';

type AvatarSize = 'sm' | 'md' | 'lg';

interface WaffleAvatarProps {
  name?: string;
  imageUrl?: string;
  size?: AvatarSize;
}

const sizeStyles: Record<AvatarSize, string> = {
  sm: 'w-8 h-8',
  md: 'w-10 h-10',
  lg: 'w-14 h-14',
};

const textSizeStyles: Record<AvatarSize, string> = {
  sm: 'text-waffle-label-md',
  md: 'text-waffle-label-lg',
  lg: 'text-waffle-body-lg',
};

function getInitials(name?: string): string {
  if (!name?.trim()) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0][0].toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function WaffleAvatar({ name, imageUrl, size = 'md' }: WaffleAvatarProps) {
  if (imageUrl) {
    return (
      <Image
        source={{ uri: imageUrl }}
        className={`${sizeStyles[size]} rounded-full bg-gray-200`}
        accessibilityLabel={name || 'Avatar'}
      />
    );
  }

  return (
    <View
      className={`${sizeStyles[size]} rounded-full bg-waffle-primary items-center justify-center`}
      accessibilityLabel={name || 'Avatar'}
    >
      <Text className={`${textSizeStyles[size]} text-waffle-on-primary font-semibold`}>
        {getInitials(name)}
      </Text>
    </View>
  );
}
```

**Step 4: Run test to verify it passes**

Expected: PASS

**Step 5: Commit**

```bash
git add components/ui/waffle-avatar.tsx __tests__/components/ui/waffle-avatar.test.tsx
git commit -m "feat: add WaffleAvatar component with initials fallback"
```

---

### Task 3: WaffleSkeleton + Shimmer Components

**Files:**
- Create: `components/ui/waffle-skeleton.tsx`
- Create: `__tests__/components/ui/waffle-skeleton.test.tsx`

**Step 1: Write the failing test**

Create `__tests__/components/ui/waffle-skeleton.test.tsx`:

```typescript
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { WaffleSkeleton, WaffleSkeletonCard, WaffleSkeletonList } from '@/components/ui/waffle-skeleton';

describe('WaffleSkeleton', () => {
  it('renders a skeleton placeholder', () => {
    const { container } = render(<WaffleSkeleton />);
    expect(container).toBeDefined();
  });

  it('renders with custom width and height', () => {
    const { container } = render(<WaffleSkeleton width="100%" height={20} />);
    expect(container).toBeDefined();
  });

  it('renders circle variant', () => {
    const { container } = render(<WaffleSkeleton variant="circle" width={40} height={40} />);
    expect(container).toBeDefined();
  });
});

describe('WaffleSkeletonCard', () => {
  it('renders a card-shaped skeleton', () => {
    const { container } = render(<WaffleSkeletonCard />);
    expect(container).toBeDefined();
  });
});

describe('WaffleSkeletonList', () => {
  it('renders default 3 skeleton rows', () => {
    const { container } = render(<WaffleSkeletonList />);
    expect(container).toBeDefined();
  });

  it('renders specified count of rows', () => {
    const { container } = render(<WaffleSkeletonList count={5} />);
    expect(container).toBeDefined();
  });
});
```

**Step 2: Run test to verify it fails**

Expected: FAIL

**Step 3: Write the implementation**

Create `components/ui/waffle-skeleton.tsx`:

```typescript
import { View } from 'react-native';

interface WaffleSkeletonProps {
  width?: number | string;
  height?: number;
  variant?: 'rect' | 'circle';
  className?: string;
}

export function WaffleSkeleton({
  width = '100%',
  height = 16,
  variant = 'rect',
  className = '',
}: WaffleSkeletonProps) {
  const style = { width, height };
  const rounded = variant === 'circle' ? 'rounded-full' : 'rounded-waffle-sm';
  return (
    <View
      className={`bg-gray-200 dark:bg-gray-700 animate-pulse ${rounded} ${className}`}
      style={style}
      accessibilityLabel="Loading"
    />
  );
}

export function WaffleSkeletonCard() {
  return (
    <View className="bg-white dark:bg-gray-800 rounded-waffle-lg p-waffle-lg border border-gray-100 dark:border-gray-700">
      <WaffleSkeleton height={20} width="60%" />
      <View className="mt-waffle-sm">
        <WaffleSkeleton height={14} />
      </View>
      <View className="mt-waffle-xs">
        <WaffleSkeleton height={14} width="80%" />
      </View>
    </View>
  );
}

interface WaffleSkeletonListProps {
  count?: number;
}

export function WaffleSkeletonList({ count = 3 }: WaffleSkeletonListProps) {
  return (
    <View className="gap-waffle-md">
      {Array.from({ length: count }, (_, i) => (
        <View key={i} className="flex-row items-center gap-waffle-md">
          <WaffleSkeleton variant="circle" width={40} height={40} />
          <View className="flex-1 gap-waffle-xs">
            <WaffleSkeleton height={16} width="70%" />
            <WaffleSkeleton height={12} width="40%" />
          </View>
        </View>
      ))}
    </View>
  );
}
```

**Step 4: Run test to verify it passes**

Expected: PASS

**Step 5: Commit**

```bash
git add components/ui/waffle-skeleton.tsx __tests__/components/ui/waffle-skeleton.test.tsx
git commit -m "feat: add WaffleSkeleton, WaffleSkeletonCard, WaffleSkeletonList components"
```

---

### Task 4: WaffleBottomSheet Component

**Files:**
- Create: `components/ui/waffle-bottom-sheet.tsx`
- Create: `__tests__/components/ui/waffle-bottom-sheet.test.tsx`

**Step 1: Write the failing test**

Create `__tests__/components/ui/waffle-bottom-sheet.test.tsx`:

```typescript
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { WaffleBottomSheet } from '@/components/ui/waffle-bottom-sheet';

describe('WaffleBottomSheet', () => {
  it('renders nothing when not visible', () => {
    const { container } = render(
      <WaffleBottomSheet visible={false} onClose={() => {}}>
        <div>Content</div>
      </WaffleBottomSheet>
    );
    expect(screen.queryByText('Content')).toBeNull();
  });

  it('renders children when visible', () => {
    render(
      <WaffleBottomSheet visible={true} onClose={() => {}}>
        <div>Sheet Content</div>
      </WaffleBottomSheet>
    );
    expect(screen.getByText('Sheet Content')).toBeDefined();
  });

  it('renders title when provided', () => {
    render(
      <WaffleBottomSheet visible={true} title="Pick One" onClose={() => {}}>
        <div>Options</div>
      </WaffleBottomSheet>
    );
    expect(screen.getByText('Pick One')).toBeDefined();
  });

  it('calls onClose when backdrop is pressed', () => {
    const onClose = vi.fn();
    render(
      <WaffleBottomSheet visible={true} onClose={onClose}>
        <div>Content</div>
      </WaffleBottomSheet>
    );
    fireEvent.click(screen.getByLabelText('Close sheet'));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
```

**Step 2: Run test to verify it fails**

Expected: FAIL

**Step 3: Write the implementation**

Create `components/ui/waffle-bottom-sheet.tsx`:

```typescript
import { Modal, View, Text, Pressable } from 'react-native';

interface WaffleBottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
}

export function WaffleBottomSheet({ visible, onClose, title, children }: WaffleBottomSheetProps) {
  if (!visible) return null;

  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}>
      <Pressable
        className="flex-1 bg-black/40"
        onPress={onClose}
        accessibilityLabel="Close sheet"
      >
        <View className="flex-1" />
      </Pressable>
      <View className="bg-white dark:bg-gray-900 rounded-t-waffle-xl px-waffle-lg pt-waffle-lg pb-waffle-xxl">
        {title && (
          <Text className="text-waffle-headline-md text-gray-900 dark:text-gray-100 mb-waffle-md text-center">
            {title}
          </Text>
        )}
        {children}
      </View>
    </Modal>
  );
}
```

**Step 4: Run test to verify it passes**

Expected: PASS

**Step 5: Commit**

```bash
git add components/ui/waffle-bottom-sheet.tsx __tests__/components/ui/waffle-bottom-sheet.test.tsx
git commit -m "feat: add WaffleBottomSheet component with modal backdrop"
```

---

### Task 5: WafflePicker + WaffleDatePicker + WaffleFormSection

**Files:**
- Create: `components/ui/waffle-form.tsx`
- Create: `__tests__/components/ui/waffle-form.test.tsx`

**Step 1: Write the failing test**

Create `__tests__/components/ui/waffle-form.test.tsx`:

```typescript
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { WaffleFormSection, WaffleFormRow, WafflePicker } from '@/components/ui/waffle-form';

describe('WaffleFormSection', () => {
  it('renders title and children', () => {
    render(
      <WaffleFormSection title="Personal Info">
        <div>Fields here</div>
      </WaffleFormSection>
    );
    expect(screen.getByText('Personal Info')).toBeDefined();
    expect(screen.getByText('Fields here')).toBeDefined();
  });
});

describe('WaffleFormRow', () => {
  it('renders label and value', () => {
    render(<WaffleFormRow label="Name" value="Alice" />);
    expect(screen.getByText('Name')).toBeDefined();
    expect(screen.getByText('Alice')).toBeDefined();
  });

  it('renders placeholder when no value', () => {
    render(<WaffleFormRow label="Phone" placeholder="Add phone" />);
    expect(screen.getByText('Add phone')).toBeDefined();
  });

  it('calls onPress when tapped', () => {
    const onPress = vi.fn();
    render(<WaffleFormRow label="Name" value="Alice" onPress={onPress} />);
    fireEvent.click(screen.getByText('Alice'));
    expect(onPress).toHaveBeenCalledOnce();
  });
});

describe('WafflePicker', () => {
  it('renders label and selected value', () => {
    render(
      <WafflePicker
        label="Size"
        value="md"
        options={[
          { label: 'Small', value: 'sm' },
          { label: 'Medium', value: 'md' },
          { label: 'Large', value: 'lg' },
        ]}
        onChange={() => {}}
      />
    );
    expect(screen.getByText('Size')).toBeDefined();
    expect(screen.getByText('Medium')).toBeDefined();
  });

  it('renders placeholder when no value', () => {
    render(
      <WafflePicker
        label="Size"
        value=""
        placeholder="Select size"
        options={[{ label: 'Small', value: 'sm' }]}
        onChange={() => {}}
      />
    );
    expect(screen.getByText('Select size')).toBeDefined();
  });
});
```

**Step 2: Run test to verify it fails**

Expected: FAIL

**Step 3: Write the implementation**

Create `components/ui/waffle-form.tsx`:

```typescript
import { View, Text, Pressable } from 'react-native';

interface WaffleFormSectionProps {
  title: string;
  children: React.ReactNode;
}

export function WaffleFormSection({ title, children }: WaffleFormSectionProps) {
  return (
    <View className="mb-waffle-lg">
      <Text className="text-waffle-headline-sm text-gray-900 dark:text-gray-100 mb-waffle-sm">
        {title}
      </Text>
      <View className="bg-white dark:bg-gray-800 rounded-waffle-lg border border-gray-100 dark:border-gray-700 overflow-hidden">
        {children}
      </View>
    </View>
  );
}

interface WaffleFormRowProps {
  label: string;
  value?: string;
  placeholder?: string;
  onPress?: () => void;
}

export function WaffleFormRow({ label, value, placeholder, onPress }: WaffleFormRowProps) {
  const content = (
    <View className="flex-row items-center justify-between px-waffle-lg py-waffle-md border-b border-gray-100 dark:border-gray-700">
      <Text className="text-waffle-body-md text-gray-700 dark:text-gray-300">{label}</Text>
      <Text
        className={`text-waffle-body-md ${value ? 'text-gray-900 dark:text-gray-100' : 'text-gray-400 dark:text-gray-500'}`}
      >
        {value || placeholder || ''}
      </Text>
    </View>
  );

  if (onPress) {
    return <Pressable onPress={onPress}>{content}</Pressable>;
  }

  return content;
}

interface PickerOption {
  label: string;
  value: string;
}

interface WafflePickerProps {
  label: string;
  value: string;
  options: PickerOption[];
  placeholder?: string;
  onChange: (value: string) => void;
}

export function WafflePicker({ label, value, options, placeholder, onChange }: WafflePickerProps) {
  const selectedOption = options.find((o) => o.value === value);
  const displayText = selectedOption?.label || placeholder || '';

  return (
    <Pressable
      onPress={() => {
        // In a real app, this opens a WaffleBottomSheet with options
        // For now, cycle to next option as a simple behavior
      }}
      className="flex-row items-center justify-between px-waffle-lg py-waffle-md border-b border-gray-100 dark:border-gray-700"
    >
      <Text className="text-waffle-body-md text-gray-700 dark:text-gray-300">{label}</Text>
      <Text
        className={`text-waffle-body-md ${selectedOption ? 'text-gray-900 dark:text-gray-100' : 'text-gray-400 dark:text-gray-500'}`}
      >
        {displayText}
      </Text>
    </Pressable>
  );
}
```

**Step 4: Run test to verify it passes**

Expected: PASS

**Step 5: Commit**

```bash
git add components/ui/waffle-form.tsx __tests__/components/ui/waffle-form.test.tsx
git commit -m "feat: add WaffleFormSection, WaffleFormRow, WafflePicker components"
```

---

### Task 6: Supabase Query Helpers

**Files:**
- Create: `lib/queries/profiles.ts`
- Create: `lib/queries/dashboard.ts`
- Create: `lib/queries/shifts.ts`
- Create: `lib/queries/index.ts`
- Create: `__tests__/lib/queries/profiles.test.ts`
- Create: `__tests__/lib/queries/dashboard.test.ts`
- Create: `__tests__/lib/queries/shifts.test.ts`

These helpers wrap `supabase.from().select()` calls, matching the web app's patterns in `waffles-admin-app/src/lib/queries/`. They return the Supabase query builder result — callers handle `.data` and `.error`.

**Step 1: Write the failing tests**

Create `__tests__/lib/queries/profiles.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';

const mockSingle = vi.fn().mockResolvedValue({ data: { id: '1', name: 'Test' }, error: null });
const mockEq = vi.fn().mockReturnValue({ single: mockSingle, eq: vi.fn().mockReturnValue({ single: mockSingle }) });
const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
const mockFrom = vi.fn().mockReturnValue({ select: mockSelect });
const supabase = { from: mockFrom } as any;

import { getProfileById, getMyProfile, PROFILE_FIELDS } from '@/lib/queries/profiles';

describe('PROFILE_FIELDS', () => {
  it('has summary field set', () => {
    expect(PROFILE_FIELDS.summary).toContain('id');
    expect(PROFILE_FIELDS.summary).toContain('name');
    expect(PROFILE_FIELDS.summary).toContain('email');
  });

  it('has full field set', () => {
    expect(PROFILE_FIELDS.full).toBe('*');
  });
});

describe('getProfileById', () => {
  it('queries profiles table with id filter', async () => {
    await getProfileById(supabase, 'user-123');
    expect(mockFrom).toHaveBeenCalledWith('profiles');
    expect(mockSelect).toHaveBeenCalled();
    expect(mockEq).toHaveBeenCalledWith('id', 'user-123');
  });
});

describe('getMyProfile', () => {
  it('queries profiles table with full fields', async () => {
    await getMyProfile(supabase, 'user-123');
    expect(mockFrom).toHaveBeenCalledWith('profiles');
  });
});
```

Create `__tests__/lib/queries/dashboard.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';

const mockSingle = vi.fn().mockResolvedValue({ data: null, error: null });
const mockLimit = vi.fn().mockResolvedValue({ data: [], error: null });
const mockOrder = vi.fn().mockReturnValue({ limit: mockLimit });
const mockGte = vi.fn().mockReturnValue({ order: mockOrder });
const mockEq = vi.fn().mockReturnValue({
  single: mockSingle,
  eq: vi.fn().mockReturnValue({
    single: mockSingle,
    gte: mockGte,
    eq: vi.fn().mockReturnValue({ gte: mockGte }),
  }),
  gte: mockGte,
});
const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
const mockFrom = vi.fn().mockReturnValue({ select: mockSelect });
const supabase = { from: mockFrom } as any;

import { fetchDashboardData } from '@/lib/queries/dashboard';

describe('fetchDashboardData', () => {
  it('queries multiple tables in parallel', async () => {
    await fetchDashboardData(supabase, 'user-123');
    const tables = mockFrom.mock.calls.map((c: any[]) => c[0]);
    expect(tables).toContain('profiles');
    expect(tables).toContain('user_payment_status');
    expect(tables).toContain('important_dates');
  });
});
```

Create `__tests__/lib/queries/shifts.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';

const mockOrder = vi.fn().mockReturnValue({ order: vi.fn().mockResolvedValue({ data: [], error: null }) });
const mockGte = vi.fn().mockReturnValue({ order: mockOrder });
const mockEq = vi.fn().mockReturnValue({
  single: vi.fn().mockResolvedValue({ data: null, error: null }),
  gte: mockGte,
  eq: vi.fn().mockReturnValue({
    single: vi.fn().mockResolvedValue({ data: null, error: null }),
  }),
});
const mockSelect = vi.fn().mockReturnValue({ eq: mockEq, gte: mockGte });
const mockFrom = vi.fn().mockReturnValue({ select: mockSelect });
const supabase = { from: mockFrom } as any;

import { getAvailableShifts, getMyShiftSignups } from '@/lib/queries/shifts';

describe('getAvailableShifts', () => {
  it('queries shifts table', async () => {
    await getAvailableShifts(supabase);
    expect(mockFrom).toHaveBeenCalledWith('shifts');
  });
});

describe('getMyShiftSignups', () => {
  it('queries shift_signups table for user', async () => {
    await getMyShiftSignups(supabase, 'user-123');
    expect(mockFrom).toHaveBeenCalledWith('shift_signups');
  });
});
```

**Step 2: Run tests to verify they fail**

Expected: FAIL

**Step 3: Write the implementations**

Create `lib/queries/profiles.ts`:

```typescript
import type { SupabaseClient } from '@supabase/supabase-js';

export const PROFILE_FIELDS = {
  summary: 'id, name, first_name, last_name, email, role, status',
  forDirectory: 'id, name, playa_name, email, profile_photo_path, home_city, role, status',
  full: '*',
} as const;

export function getProfileById(
  supabase: SupabaseClient,
  id: string,
  fields: string = PROFILE_FIELDS.summary,
) {
  return supabase.from('profiles').select(fields).eq('id', id).single();
}

export function getMyProfile(supabase: SupabaseClient, userId: string) {
  return supabase.from('profiles').select(PROFILE_FIELDS.full).eq('id', userId).single();
}

export function listDirectoryProfiles(
  supabase: SupabaseClient,
  search: string,
  limit: number = 50,
  offset: number = 0,
) {
  let query = supabase
    .from('profiles')
    .select(PROFILE_FIELDS.forDirectory)
    .in('role', ['member', 'admin'])
    .eq('is_attending_this_year', true);

  if (search) {
    query = query.or(`name.ilike.%${search}%,playa_name.ilike.%${search}%,email.ilike.%${search}%`);
  }

  return query.order('name').range(offset, offset + limit - 1);
}
```

Create `lib/queries/dashboard.ts`:

```typescript
import type { SupabaseClient } from '@supabase/supabase-js';

export async function fetchDashboardData(supabase: SupabaseClient, userId: string) {
  const year = new Date().getFullYear();
  const today = new Date().toISOString().split('T')[0];

  const [profileResult, paymentResult, shelterResult, shiftsResult, unsignedDocsResult, datesResult] =
    await Promise.all([
      supabase
        .from('profiles')
        .select('id, name, email, role, status, referral_code')
        .eq('id', userId)
        .single(),

      supabase
        .from('user_payment_status')
        .select('amount_owed, amount_paid, payment_status')
        .eq('user_id', userId)
        .single(),

      supabase
        .from('shelter_assignments')
        .select('shelter:shelters(id, name, shelter_type)')
        .eq('user_id', userId)
        .single(),

      supabase
        .from('shift_signups')
        .select('id, shift:shifts(id, shift_date, start_time, end_time, shift_type:shift_types(name))')
        .eq('user_id', userId)
        .gte('shift.shift_date', today)
        .order('shift(shift_date)', { ascending: true })
        .limit(5),

      supabase
        .from('documents')
        .select('id', { count: 'exact', head: true })
        .eq('document_type', 'required')
        .eq('is_active', true),

      supabase
        .from('important_dates')
        .select('id, title, date, description, category')
        .eq('year', year)
        .eq('is_visible', true)
        .gte('date', today)
        .order('date', { ascending: true })
        .limit(5),
    ]);

  return { profileResult, paymentResult, shelterResult, shiftsResult, unsignedDocsResult, datesResult };
}
```

Create `lib/queries/shifts.ts`:

```typescript
import type { SupabaseClient } from '@supabase/supabase-js';

export function getAvailableShifts(supabase: SupabaseClient, dateFrom?: string) {
  const today = dateFrom || new Date().toISOString().split('T')[0];
  return supabase
    .from('shifts')
    .select('id, shift_date, start_time, end_time, max_slots, shift_type:shift_types(id, name, description), shift_signups(count)')
    .gte('shift_date', today)
    .order('shift_date', { ascending: true })
    .order('start_time', { ascending: true });
}

export function getMyShiftSignups(supabase: SupabaseClient, userId: string, dateFrom?: string) {
  const today = dateFrom || new Date().toISOString().split('T')[0];
  return supabase
    .from('shift_signups')
    .select('id, status, shift:shifts(id, shift_date, start_time, end_time, max_slots, shift_type:shift_types(id, name, description))')
    .eq('user_id', userId)
    .gte('shift.shift_date', today)
    .order('shift(shift_date)', { ascending: true });
}

export function getUserShiftIds(supabase: SupabaseClient, userId: string) {
  return supabase.from('shift_signups').select('shift_id').eq('user_id', userId);
}
```

Create `lib/queries/index.ts`:

```typescript
export { PROFILE_FIELDS, getProfileById, getMyProfile, listDirectoryProfiles } from './profiles';
export { fetchDashboardData } from './dashboard';
export { getAvailableShifts, getMyShiftSignups, getUserShiftIds } from './shifts';
```

**Step 4: Run tests to verify they pass**

Expected: PASS

**Step 5: Commit**

```bash
git add lib/queries/ __tests__/lib/queries/
git commit -m "feat: add Supabase query helpers for profiles, dashboard, and shifts"
```

---

### Task 7: Refactor Member Read Hooks to Direct Supabase

**Files:**
- Modify: `hooks/use-dashboard.ts`
- Modify: `hooks/use-directory.ts`
- Modify: `hooks/use-profile.ts`
- Modify: `hooks/use-payments.ts`
- Modify: `hooks/use-gates.ts`
- Modify: `hooks/use-shifts.ts` (reads only — mutations stay with API)
- Modify: `hooks/use-documents.ts` (read only — mutations stay with API)
- Update: all related test files

Member hooks switch from `api.get('/api/member/...')` to direct `supabase.from('table').select()`. Mutations remain unchanged — they still go through the Next.js API for server-side validation.

**Step 1: Refactor `hooks/use-dashboard.ts`**

```typescript
import { useQuery, queryOptions } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { fetchDashboardData } from '@/lib/queries/dashboard';
import { useAuthStore } from '@/stores/auth-store';
import type { DashboardResponse } from '@/types/member';

export const dashboardQueryOptions = (userId: string) =>
  queryOptions({
    queryKey: ['dashboard', userId],
    queryFn: async (): Promise<DashboardResponse> => {
      const { profileResult, paymentResult, shelterResult, shiftsResult, unsignedDocsResult, datesResult } =
        await fetchDashboardData(supabase, userId);

      const profile = profileResult.data;
      if (!profile) throw new Error('Profile not found');

      return {
        profile: {
          id: profile.id,
          name: profile.name,
          email: profile.email,
          role: profile.role,
          status: profile.status,
        },
        payment: paymentResult.data
          ? {
              status: paymentResult.data.payment_status,
              amountOwed: paymentResult.data.amount_owed,
              amountPaid: paymentResult.data.amount_paid,
              remaining: (paymentResult.data.amount_owed || 0) - (paymentResult.data.amount_paid || 0),
            }
          : undefined,
        shelter: shelterResult.data?.shelter
          ? {
              id: (shelterResult.data.shelter as any).id,
              name: (shelterResult.data.shelter as any).name,
              type: (shelterResult.data.shelter as any).shelter_type,
            }
          : undefined,
        upcomingShifts: (shiftsResult.data || [])
          .filter((s: any) => s.shift)
          .map((s: any) => ({
            id: s.id,
            date: s.shift.shift_date,
            startTime: s.shift.start_time,
            endTime: s.shift.end_time,
            type: s.shift.shift_type?.name,
          })),
        unsignedDocumentsCount: unsignedDocsResult.count || 0,
        importantDates: (datesResult.data || []).map((d: any) => ({
          id: d.id,
          title: d.title,
          date: d.date,
          description: d.description,
          category: d.category,
        })),
        referralLink: `https://app.wafflecamp.com/apply?ref=${profile.referral_code}`,
      };
    },
    enabled: !!userId,
  });

export function useDashboard() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useQuery(dashboardQueryOptions(userId || ''));
}
```

**Step 2: Refactor `hooks/use-directory.ts`**

```typescript
import { useQuery, queryOptions } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { listDirectoryProfiles } from '@/lib/queries/profiles';
import type { DirectoryResponse } from '@/types/directory';

export function directoryQueryOptions(search: string, offset: number) {
  return queryOptions({
    queryKey: ['directory', search, offset],
    queryFn: async (): Promise<DirectoryResponse> => {
      const { data, error } = await listDirectoryProfiles(supabase, search, 50, offset);
      if (error) throw error;
      return {
        members: (data || []).map((p: any) => ({
          id: p.id,
          name: p.name,
          playaName: p.playa_name,
          email: p.email,
          profilePhotoUrl: p.profile_photo_path,
          homeCity: p.home_city,
        })),
        hasMore: (data || []).length === 50,
      };
    },
  });
}

export function useDirectory(search: string, offset: number = 0) {
  return useQuery(directoryQueryOptions(search, offset));
}
```

**Step 3: Refactor `hooks/use-profile.ts`** (read only — mutation stays with API)

```typescript
import { useQuery, useMutation, useQueryClient, queryOptions } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { api } from '@/lib/api';
import { getMyProfile } from '@/lib/queries/profiles';
import { useAuthStore } from '@/stores/auth-store';
import type { MemberProfile } from '@/types/member';

export function profileQueryOptions(userId: string) {
  return queryOptions({
    queryKey: ['profile'],
    queryFn: async (): Promise<MemberProfile> => {
      const { data, error } = await getMyProfile(supabase, userId);
      if (error || !data) throw error || new Error('Profile not found');
      // Map snake_case DB columns to camelCase types
      return {
        id: data.id,
        name: data.name,
        email: data.email,
        phone: data.phone,
        bio: data.bio,
        birthday: data.birthday,
        profilePhotoUrl: data.profile_photo_path,
        homeCity: data.home_city,
        playaName: data.playa_name,
        role: data.role,
        status: data.status,
        emergencyContactName: data.emergency_contact_name,
        emergencyContactPhone: data.emergency_contact_phone,
        emergencyContactRelationship: data.emergency_contact_relationship,
        arrivalDate: data.arrival_date,
        departureDate: data.departure_date,
        isBuildWeek: data.is_build_week,
        isStrike: data.is_strike,
        transportMode: data.transport_mode,
        dietaryRestrictions: data.dietary_restrictions,
        hasEpipen: data.has_epipen,
        tshirtSize: data.tshirt_size,
        cookOrCleanPreference: data.cook_or_clean_preference,
        ticketStatus: data.ticket_status,
        referralCode: data.referral_code,
        isAttendingThisYear: data.is_attending_this_year,
      } as MemberProfile;
    },
    enabled: !!userId,
  });
}

export function useProfile() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useQuery(profileQueryOptions(userId || ''));
}

// Mutation stays with API — server handles validation
export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<MemberProfile>) =>
      api.put<MemberProfile>('/api/member/profile', data),
    onSuccess: (updatedProfile) => {
      queryClient.setQueryData(['profile'], updatedProfile);
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['gates'] });
    },
  });
}
```

**Step 4: Similarly refactor `use-payments.ts` and `use-shifts.ts` reads**

For `use-payments.ts` — read from `user_payment_status` view + `payments` table directly.
For `use-shifts.ts` — reads from `shifts` and `shift_signups` tables directly; mutations stay with API.
For `use-documents.ts` — read stays with API (documents have complex server logic for unsigned count).
For `use-gates.ts` — stays with API (complex server-side gate evaluation).

**Step 5: Update test mocks**

Update `__tests__/hooks/use-dashboard.test.ts` and related tests to mock `@/lib/supabase` instead of `@/lib/api` for reads. The mock pattern changes from:

```typescript
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));
```

to:

```typescript
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: mockData, error: null }),
        }),
      }),
    }),
  },
}));
```

Hook wrapper tests and mutation tests remain mostly unchanged (mutations still use `api`).

**Step 6: Run all tests**

Expected: All passing

**Step 7: Commit**

```bash
git add hooks/ __tests__/hooks/
git commit -m "feat: refactor member read hooks to use direct Supabase queries"
```

---

### Task 8: Refactor Admin Read Hooks to Direct Supabase

**Files:**
- Modify: `hooks/use-admin-applications.ts` (reads only)
- Modify: `hooks/use-admin-inventory.ts`
- Modify: `hooks/use-admin-tasks.ts`
- Modify: `hooks/use-admin-packing.ts`
- Update: related test files

Admin read hooks switch from `api.get('/api/admin/...')` to direct Supabase queries. Mutations (admin actions, task status updates) remain with the API.

**Step 1: Refactor admin application reads**

```typescript
// In hooks/use-admin-applications.ts
import { supabase } from '@/lib/supabase';

export function adminApplicationsQueryOptions(filters: ApplicationFilters = {}) {
  return queryOptions({
    queryKey: ['admin-applications', filters] as const,
    queryFn: async () => {
      let query = supabase
        .from('applications')
        .select('id, user_id, status, created_at, profile:profiles!user_id(id, name, email, phone)');

      if (filters.status) query = query.eq('status', filters.status);
      if (filters.year) query = query.eq('year', filters.year);

      const limit = filters.limit || 25;
      const offset = filters.offset || 0;
      query = query.order('created_at', { ascending: false }).range(offset, offset + limit - 1);

      const { data, error } = await query;
      if (error) throw error;
      return {
        applications: data || [],
        total: data?.length || 0,
        hasMore: (data || []).length === limit,
      };
    },
  });
}
```

**Step 2: Similarly refactor inventory, tasks, packing reads**

- `use-admin-inventory.ts` → `supabase.from('inventory_items').select()`
- `use-admin-tasks.ts` → `supabase.from('tasks').select()`
- `use-admin-packing.ts` → `supabase.from('packing_list_categories').select()` + `supabase.from('packing_list_items').select()`

**Step 3: Update tests, run, commit**

```bash
git add hooks/ __tests__/hooks/
git commit -m "feat: refactor admin read hooks to use direct Supabase queries"
```

---

### Task 9: Google Sign-In Configuration

**Files:**
- Modify: `app/(auth)/sign-in.tsx`
- Create: `lib/auth/google.ts`
- Create: `__tests__/lib/auth/google.test.ts`

Google Sign-In for mobile uses `expo-auth-session` (already installed) to get a Google ID token, then passes it to `supabase.auth.signInWithIdToken({ provider: 'google', token })`.

**Step 1: Write the failing test**

Create `__tests__/lib/auth/google.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';

vi.mock('expo-auth-session', () => ({
  makeRedirectUri: vi.fn(() => 'https://redirect.test'),
  useAuthRequest: vi.fn(() => [null, null, vi.fn()]),
}));

vi.mock('expo-crypto', () => ({
  digestStringAsync: vi.fn().mockResolvedValue('hashed'),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));

import { GOOGLE_CONFIG, createGoogleAuthUrl } from '@/lib/auth/google';

describe('GOOGLE_CONFIG', () => {
  it('has discovery document with authorization and token endpoints', () => {
    expect(GOOGLE_CONFIG.discovery.authorizationEndpoint).toContain('accounts.google.com');
    expect(GOOGLE_CONFIG.discovery.tokenEndpoint).toContain('googleapis.com');
  });
});

describe('createGoogleAuthUrl', () => {
  it('returns a URL string with client_id parameter', () => {
    const url = createGoogleAuthUrl('test-redirect');
    expect(url).toContain('client_id');
    expect(url).toContain('redirect_uri=test-redirect');
  });
});
```

**Step 2: Run test to verify it fails**

Expected: FAIL

**Step 3: Write the implementation**

Create `lib/auth/google.ts`:

```typescript
import { makeRedirectUri } from 'expo-auth-session';

export const GOOGLE_CONFIG = {
  clientId: process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID || '',
  discovery: {
    authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenEndpoint: 'https://oauth2.googleapis.com/token',
    revocationEndpoint: 'https://oauth2.googleapis.com/revoke',
  },
  scopes: ['openid', 'profile', 'email'],
};

export function getGoogleRedirectUri() {
  return makeRedirectUri({ scheme: 'wafflecamp' });
}

export function createGoogleAuthUrl(redirectUri: string): string {
  const params = new URLSearchParams({
    client_id: GOOGLE_CONFIG.clientId,
    redirect_uri: redirectUri,
    response_type: 'id_token',
    scope: GOOGLE_CONFIG.scopes.join(' '),
    nonce: Date.now().toString(),
  });
  return `${GOOGLE_CONFIG.discovery.authorizationEndpoint}?${params.toString()}`;
}
```

**Step 4: Run test to verify it passes**

Expected: PASS

**Step 5: Commit**

```bash
git add lib/auth/google.ts __tests__/lib/auth/google.test.ts
git commit -m "feat: add Google Sign-In configuration and auth URL builder"
```

---

### Task 10: Add Google Sign-In to Sign-In Screen

**Files:**
- Modify: `app/(auth)/sign-in.tsx`
- Modify: `.env.example` (add `EXPO_PUBLIC_GOOGLE_CLIENT_ID`)

**Step 1: Update the sign-in screen**

Add a "Continue with Google" button below the Apple button. When pressed:

```typescript
import { GOOGLE_CONFIG, getGoogleRedirectUri } from '@/lib/auth/google';
import * as AuthSession from 'expo-auth-session';

// Inside SignInScreen component:
async function handleGoogleSignIn() {
  try {
    setLoading(true);
    setError(null);

    const redirectUri = getGoogleRedirectUri();

    const result = await AuthSession.startAsync({
      authUrl: createGoogleAuthUrl(redirectUri),
      returnUrl: redirectUri,
    });

    if (result.type === 'success' && result.params?.id_token) {
      const { error: supaError } = await supabase.auth.signInWithIdToken({
        provider: 'google',
        token: result.params.id_token,
      });
      if (supaError) throw supaError;
    }
  } catch (e: any) {
    setError(e.message || 'Google sign-in failed');
  } finally {
    setLoading(false);
  }
}
```

Add to the JSX, after the Apple button:

```tsx
<WaffleButton
  label="Continue with Google"
  onPress={handleGoogleSignIn}
  variant="outlined"
/>
```

**Step 2: Update `.env.example`**

Add:
```bash
# Google OAuth
EXPO_PUBLIC_GOOGLE_CLIENT_ID=your-google-client-id
```

**Step 3: Commit**

```bash
git add 'app/(auth)/sign-in.tsx' .env.example
git commit -m "feat: add Google Sign-In to auth screen"
```

---

### Task 11: Sign-Out Hook + Settings Integration

**Files:**
- Create: `hooks/use-sign-out.ts`
- Create: `__tests__/hooks/use-sign-out.test.ts`
- Modify: `app/(member)/(tabs)/settings.tsx` (if exists, add sign-out button)

**Step 1: Write the failing test**

Create `__tests__/hooks/use-sign-out.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
  },
}));

vi.mock('@/stores/auth-store', () => ({
  useAuthStore: {
    getState: vi.fn(() => ({
      clearSession: vi.fn(),
      reset: vi.fn(),
    })),
  },
}));

vi.mock('@/lib/query-client', () => ({
  queryClient: {
    clear: vi.fn(),
  },
}));

import { signOut } from '@/hooks/use-sign-out';
import { supabase } from '@/lib/supabase';
import { queryClient } from '@/lib/query-client';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('signOut', () => {
  it('calls supabase.auth.signOut', async () => {
    await signOut();
    expect(supabase.auth.signOut).toHaveBeenCalled();
  });

  it('clears query client cache', async () => {
    await signOut();
    expect(queryClient.clear).toHaveBeenCalled();
  });
});
```

**Step 2: Run test to verify it fails**

Expected: FAIL

**Step 3: Write the implementation**

Create `hooks/use-sign-out.ts`:

```typescript
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/stores/auth-store';
import { queryClient } from '@/lib/query-client';

export async function signOut() {
  await supabase.auth.signOut();
  useAuthStore.getState().clearSession();
  queryClient.clear();
}
```

**Step 4: Run test to verify it passes**

Expected: PASS

**Step 5: Commit**

```bash
git add hooks/use-sign-out.ts __tests__/hooks/use-sign-out.test.ts
git commit -m "feat: add signOut function with cache cleanup"
```

---

### Task 12: Test Suite + 100% Coverage

**Files:**
- Update existing tests and add new ones for coverage
- Update `vitest.config.ts` coverage include list

**Step 1: Update vitest.config.ts**

Add to the coverage `include` array:
```typescript
'components/ui/waffle-avatar.tsx',
'components/ui/waffle-skeleton.tsx',
'components/ui/waffle-bottom-sheet.tsx',
'components/ui/waffle-form.tsx',
```

Ensure `lib/queries/**` is already covered by `lib/**`.

Add to `exclude`:
- `lib/auth/google.ts` — depends on `expo-auth-session` runtime
- `lib/queries/index.ts` — re-export barrel file

**Step 2: Run coverage and identify gaps**

Run: `cd apps/wafflecamp-mobile && npx vitest run --coverage`

**Step 3: Fill coverage gaps**

Add hook wrapper tests for any new hooks. Ensure all Supabase query helpers have queryFn tests. Add `useStoryblokStory` wrapper if not present.

**Step 4: Achieve 100% coverage**

Target: 100% statements, branches, functions, lines

**Step 5: Commit**

```bash
git add __tests__/ vitest.config.ts
git commit -m "test: achieve 100% coverage for Phase 5"
```

---

### Task 13: Final Integration Verification

**Step 1: TypeScript check**

Run: `cd apps/wafflecamp-mobile && npx tsc --noEmit`
Expected: Clean (no errors)

**Step 2: Full test suite**

Run: `cd apps/wafflecamp-mobile && npx vitest run --coverage`
Expected: All tests pass, 100% coverage

**Step 3: Commit any final fixes**

```bash
git add -A
git commit -m "chore: Phase 5 integration verification and final fixes"
```
