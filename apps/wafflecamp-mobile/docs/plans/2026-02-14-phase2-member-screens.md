# Phase 2: Member Screens Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build all 7 member screens (Dashboard, Directory, Shifts, Documents, Payments, Profile, Settings) plus the onboarding gates flow, backed by TanStack Query hooks calling Supabase PostgREST or the Next.js API.

**Architecture:** Each screen gets a TanStack Query hook in `hooks/`. Hooks call either `supabase.from()` (for simple reads: directory, profile, documents) or `api.get()` (for aggregated/complex endpoints: dashboard, shifts, payments, gates). Mutations invalidate related queries. Screens use the Waffle design system components from Phase 1.

**Tech Stack:** TanStack Query, Supabase JS, Expo Router, NativeWind, Vitest

---

### Task 1: API Helper for Next.js Endpoints

**Files:**
- Create: `lib/api.ts`
- Create: `__tests__/lib/api.test.ts`

**Step 1: Write the failing test**

Create `__tests__/lib/api.test.ts`:
```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { api } from '@/lib/api';

// Mock supabase
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { access_token: 'test-token' } },
      }),
    },
  },
  apiBaseUrl: 'https://app.wafflecamp.com',
}));

// Mock fetch
const mockFetch = vi.fn();
global.fetch = mockFetch;

describe('api', () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it('GET sends auth header and parses JSON', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ data: 'test' }),
    });

    const result = await api.get('/api/member/dashboard');

    expect(mockFetch).toHaveBeenCalledWith(
      'https://app.wafflecamp.com/api/member/dashboard',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer test-token',
        }),
      }),
    );
    expect(result).toEqual({ data: 'test' });
  });

  it('POST sends body and auth header', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ success: true }),
    });

    const result = await api.post('/api/member/shifts/signup', { shiftId: '123' });

    expect(mockFetch).toHaveBeenCalledWith(
      'https://app.wafflecamp.com/api/member/shifts/signup',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ shiftId: '123' }),
      }),
    );
    expect(result).toEqual({ success: true });
  });

  it('throws on non-ok response', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: () => Promise.resolve({ error: 'Unauthorized' }),
    });

    await expect(api.get('/api/member/dashboard')).rejects.toThrow('Unauthorized');
  });
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run __tests__/lib/api.test.ts`
Expected: FAIL — module not found

**Step 3: Implement the API helper**

Create `lib/api.ts`:
```typescript
import { supabase, apiBaseUrl } from './supabase';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const { data: { session } } = await supabase.auth.getSession();
  return {
    'Content-Type': 'application/json',
    ...(session?.access_token
      ? { Authorization: `Bearer ${session.access_token}` }
      : {}),
  };
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = await getAuthHeaders();
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: { ...headers, ...options.headers },
  });

  const body = await response.json();

  if (!response.ok) {
    throw new Error(body.error || body.message || `Request failed (${response.status})`);
  }

  return body as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),

  post: <T>(path: string, data?: unknown) =>
    request<T>(path, {
      method: 'POST',
      body: data ? JSON.stringify(data) : undefined,
    }),

  put: <T>(path: string, data?: unknown) =>
    request<T>(path, {
      method: 'PUT',
      body: data ? JSON.stringify(data) : undefined,
    }),

  delete: <T>(path: string) =>
    request<T>(path, { method: 'DELETE' }),
};
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run __tests__/lib/api.test.ts`
Expected: All 3 tests PASS

**Step 5: Commit**

```bash
git add lib/api.ts __tests__/lib/api.test.ts
git commit -m "feat: add API helper for authenticated Next.js endpoint calls"
```

---

### Task 2: Extend TypeScript Types for All Member Features

**Files:**
- Create: `types/shifts.ts`
- Create: `types/documents.ts`
- Create: `types/payments.ts`
- Create: `types/gates.ts`
- Create: `types/directory.ts`

**Step 1: Create shifts types**

Create `types/shifts.ts`:
```typescript
export interface ShiftType {
  id: string;
  name: string;
  description?: string;
}

export interface ShiftItem {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  type?: ShiftType;
  currentSignups?: number;
  maxSlots?: number;
  isFull?: boolean;
  isSignedUp?: boolean;
  isEligible?: boolean;
  signupId?: string;
  signupStatus?: string;
}

export interface ShiftProfile {
  arrivalDate?: string;
  departureDate?: string;
  status?: string;
}

export interface ShiftsResponse {
  shifts: ShiftItem[];
  profile?: ShiftProfile;
}
```

**Step 2: Create documents types**

Create `types/documents.ts`:
```typescript
export type DocumentType = 'agreement' | 'waiver' | 'policy' | 'form' | 'reference' | 'other';

export type DocumentStatus = 'pending' | 'signed' | 'expired' | 'not_applicable';

export interface Document {
  id: string;
  title: string;
  description?: string;
  type: DocumentType;
  status: DocumentStatus;
  url?: string;
  signedAt?: string;
  dueDate?: string;
  isRequired: boolean;
  documensoTemplateId?: string;
}

export interface DocumentsResponse {
  documents: Document[];
  unsignedCount: number;
}

export interface SigningURLResponse {
  signingUrl: string;
}

export function requiresSignature(type: DocumentType): boolean {
  return type === 'agreement' || type === 'waiver' || type === 'form';
}
```

**Step 3: Create payments types**

Create `types/payments.ts`:
```typescript
export interface PaymentStatus {
  paymentStatus?: string;
  amountOwed?: number;
  amountPaid?: number;
  remaining?: number;
}

export interface PaymentHistoryItem {
  id: string;
  amount: number;
  method?: string;
  status?: string;
  transactionId?: string;
  paymentDate?: string;
  createdAt?: string;
}

export interface PaymentsResponse {
  status?: PaymentStatus;
  history: PaymentHistoryItem[];
  paymentUrl?: string;
}
```

**Step 4: Create gates types**

Create `types/gates.ts`:
```typescript
export interface GateRequirement {
  id: string;
  label: string;
  status: string;
  actionUrl?: string;
  actionLabel?: string;
}

export interface GateResult {
  gate: string;
  status: string;
  requirements: GateRequirement[];
  message?: string;
}

export interface GatesResponse {
  active: GateResult;
  shift: GateResult;
  shelter: GateResult;
  overallReadiness: number;
}

export type ShelterType = 'bringing_rv' | 'joining_rv' | 'shiftpod' | 'car_camping';

export interface ShelterOption {
  id: string;
  name: string;
  type: string;
  spotsAvailable: number;
}

export type ProfileFieldType =
  | 'profile_name'
  | 'profile_phone'
  | 'profile_emergency'
  | 'profile_arrival'
  | 'profile_departure'
  | 'profile_dietary'
  | 'profile_tshirt';
```

**Step 5: Create directory types**

Create `types/directory.ts`:
```typescript
import type { SocialMedia } from './member';

export interface DirectoryMember {
  id: string;
  name?: string;
  playaName?: string;
  email?: string;
  profilePhotoUrl?: string;
  yearJoined?: number;
  yearsAttended?: number[];
  isAttendingThisYear?: boolean;
  role?: string;
  status?: string;
  shelterName?: string;
  homeCity?: string;
  bio?: string;
  socialMedia?: SocialMedia;
  showSocialsInDirectory?: boolean;
  directoryNameDisplay?: string;
  is747Alumni?: boolean;
  arrivalDate?: string;
  departureDate?: string;
}

export interface DirectoryResponse {
  members: DirectoryMember[];
  total: number;
  limit: number;
  offset: number;
}
```

**Step 6: Commit**

```bash
git add types/
git commit -m "feat: add TypeScript types for shifts, documents, payments, gates, directory"
```

---

### Task 3: TanStack Query Hooks — Dashboard and Directory

**Files:**
- Create: `hooks/use-dashboard.ts`
- Create: `hooks/use-directory.ts`
- Create: `__tests__/hooks/use-dashboard.test.ts`

**Step 1: Write the failing test**

Create `__tests__/hooks/use-dashboard.test.ts`:
```typescript
import { describe, it, expect, vi } from 'vitest';

// Mock the api module
vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn(),
  },
}));

import { api } from '@/lib/api';
import { dashboardQueryOptions } from '@/hooks/use-dashboard';

describe('dashboardQueryOptions', () => {
  it('has correct query key', () => {
    expect(dashboardQueryOptions.queryKey).toEqual(['dashboard']);
  });

  it('queryFn calls the dashboard API', async () => {
    const mockData = { profile: { id: '1' }, upcomingShifts: [] };
    vi.mocked(api.get).mockResolvedValueOnce(mockData);

    const result = await dashboardQueryOptions.queryFn({ queryKey: ['dashboard'], signal: new AbortController().signal, meta: undefined });
    expect(api.get).toHaveBeenCalledWith('/api/member/dashboard');
    expect(result).toEqual(mockData);
  });
});
```

**Step 2: Create dashboard hook**

Create `hooks/use-dashboard.ts`:
```typescript
import { useQuery, queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { DashboardResponse } from '@/types/member';

export const dashboardQueryOptions = queryOptions({
  queryKey: ['dashboard'],
  queryFn: () => api.get<DashboardResponse>('/api/member/dashboard'),
});

export function useDashboard() {
  return useQuery(dashboardQueryOptions);
}
```

**Step 3: Create directory hook**

Create `hooks/use-directory.ts`:
```typescript
import { useQuery, queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { DirectoryResponse } from '@/types/directory';

export function directoryQueryOptions(search: string, offset: number) {
  return queryOptions({
    queryKey: ['directory', search, offset],
    queryFn: () =>
      api.get<DirectoryResponse>(
        `/api/member/directory?limit=50&offset=${offset}${search ? `&q=${encodeURIComponent(search)}` : ''}`
      ),
  });
}

export function useDirectory(search: string, offset: number = 0) {
  return useQuery(directoryQueryOptions(search, offset));
}
```

**Step 4: Run tests**

Run: `npx vitest run __tests__/hooks/`
Expected: PASS

**Step 5: Commit**

```bash
git add hooks/use-dashboard.ts hooks/use-directory.ts __tests__/hooks/
git commit -m "feat: add TanStack Query hooks for dashboard and directory"
```

---

### Task 4: TanStack Query Hooks — Shifts, Documents, Payments, Profile, Gates

**Files:**
- Create: `hooks/use-shifts.ts`
- Create: `hooks/use-documents.ts`
- Create: `hooks/use-payments.ts`
- Create: `hooks/use-profile.ts`
- Create: `hooks/use-gates.ts`

**Step 1: Create shifts hooks**

Create `hooks/use-shifts.ts`:
```typescript
import { useQuery, useMutation, useQueryClient, queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { ShiftsResponse } from '@/types/shifts';

export const availableShiftsQueryOptions = queryOptions({
  queryKey: ['shifts', 'available'],
  queryFn: () => api.get<ShiftsResponse>('/api/member/shifts?type=available'),
});

export const myShiftsQueryOptions = queryOptions({
  queryKey: ['shifts', 'mine'],
  queryFn: () => api.get<ShiftsResponse>('/api/member/shifts?type=my-shifts'),
});

export function useAvailableShifts() {
  return useQuery(availableShiftsQueryOptions);
}

export function useMyShifts() {
  return useQuery(myShiftsQueryOptions);
}

export function useSignUpForShift() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (shiftId: string) =>
      api.post('/api/member/shifts', { shiftId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useCancelShift() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (signupId: string) =>
      api.delete(`/api/member/shifts?signupId=${signupId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
```

**Step 2: Create documents hooks**

Create `hooks/use-documents.ts`:
```typescript
import { useQuery, useMutation, useQueryClient, queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { DocumentsResponse, SigningURLResponse } from '@/types/documents';

export const documentsQueryOptions = queryOptions({
  queryKey: ['documents'],
  queryFn: () => api.get<DocumentsResponse>('/api/member/documents'),
});

export function useDocuments() {
  return useQuery(documentsQueryOptions);
}

export function useGetSigningUrl() {
  return useMutation({
    mutationFn: (documentId: string) =>
      api.post<SigningURLResponse>('/api/member/documents/signing-url', { documentId }),
  });
}

export function useSignDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { documentId: string; signature?: string }) =>
      api.post('/api/member/documents/sign', params),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['documents'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
```

**Step 3: Create payments hook**

Create `hooks/use-payments.ts`:
```typescript
import { useQuery, queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { PaymentsResponse } from '@/types/payments';

export const paymentsQueryOptions = queryOptions({
  queryKey: ['payments'],
  queryFn: () => api.get<PaymentsResponse>('/api/member/payments'),
});

export function usePayments() {
  return useQuery(paymentsQueryOptions);
}
```

**Step 4: Create profile hooks**

Create `hooks/use-profile.ts`:
```typescript
import { useQuery, useMutation, useQueryClient, queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { MemberProfile } from '@/types/member';

export const profileQueryOptions = queryOptions({
  queryKey: ['profile'],
  queryFn: () => api.get<MemberProfile>('/api/member/profile'),
});

export function useProfile() {
  return useQuery(profileQueryOptions);
}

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

**Step 5: Create gates hook**

Create `hooks/use-gates.ts`:
```typescript
import { useQuery, queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { GatesResponse } from '@/types/gates';

export const gatesQueryOptions = queryOptions({
  queryKey: ['gates'],
  queryFn: () => api.get<GatesResponse>('/api/member/gates'),
});

export function useGates() {
  return useQuery(gatesQueryOptions);
}
```

**Step 6: Commit**

```bash
git add hooks/
git commit -m "feat: add TanStack Query hooks for shifts, documents, payments, profile, gates"
```

---

### Task 5: Dashboard Screen

**Files:**
- Modify: `app/(member)/(tabs)/dashboard.tsx`

**Step 1: Implement the dashboard screen**

Replace `app/(member)/(tabs)/dashboard.tsx`:
```typescript
import { ScrollView, View, Text, RefreshControl } from 'react-native';
import { useDashboard } from '@/hooks/use-dashboard';
import { WaffleCard, WaffleInfoRow } from '@/components/ui/waffle-card';
import { WaffleLoadingState, WaffleErrorState, WaffleAlertBanner } from '@/components/ui/waffle-alert';

export default function DashboardScreen() {
  const { data, isLoading, error, refetch, isRefetching } = useDashboard();

  if (isLoading) return <WaffleLoadingState />;
  if (error) return <WaffleErrorState message={error.message} onRetry={refetch} />;
  if (!data) return null;

  const { profile, payment, shelter, upcomingShifts, unsignedDocumentsCount, importantDates, referralLink } = data;

  return (
    <ScrollView
      className="flex-1 bg-gray-50 dark:bg-gray-900"
      contentContainerClassName="p-waffle-lg gap-waffle-md"
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />}
    >
      {/* Welcome */}
      <View className="pt-waffle-xxl pb-waffle-sm">
        <Text className="text-waffle-display text-gray-900 dark:text-gray-100">
          Welcome{profile.name ? `, ${profile.name}` : ''}
        </Text>
      </View>

      {/* Unsigned Documents Alert */}
      {unsignedDocumentsCount > 0 && (
        <WaffleAlertBanner
          variant="warning"
          title={`${unsignedDocumentsCount} document${unsignedDocumentsCount > 1 ? 's' : ''} to sign`}
          message="Head to the Documents tab to review and sign."
        />
      )}

      {/* Payment Status */}
      {payment && (
        <WaffleCard title="Payment Status">
          <WaffleInfoRow
            label="Status"
            value={payment.status ?? 'Unknown'}
          />
          {payment.amountPaid != null && (
            <WaffleInfoRow
              label="Paid"
              value={`$${payment.amountPaid.toFixed(2)}`}
            />
          )}
          {payment.remaining != null && payment.remaining > 0 && (
            <WaffleInfoRow
              label="Remaining"
              value={`$${payment.remaining.toFixed(2)}`}
            />
          )}
        </WaffleCard>
      )}

      {/* Upcoming Shifts */}
      {upcomingShifts.length > 0 && (
        <WaffleCard title="Upcoming Shifts">
          {upcomingShifts.map((shift) => (
            <WaffleInfoRow
              key={shift.id}
              label={shift.date}
              value={`${shift.startTime} – ${shift.endTime}`}
            />
          ))}
        </WaffleCard>
      )}

      {/* Shelter */}
      {shelter && (
        <WaffleCard title="Shelter">
          <WaffleInfoRow label="Type" value={shelter.type} />
          {shelter.name && <WaffleInfoRow label="Name" value={shelter.name} />}
        </WaffleCard>
      )}

      {/* Important Dates */}
      {importantDates.length > 0 && (
        <WaffleCard title="Important Dates">
          {importantDates.map((date) => (
            <WaffleInfoRow
              key={date.id}
              label={date.title}
              value={date.date}
            />
          ))}
        </WaffleCard>
      )}

      {/* Referral Link */}
      {referralLink && (
        <WaffleCard title="Invite Friends">
          <Text className="text-waffle-body-md text-gray-600 dark:text-gray-400">
            Share your referral link:
          </Text>
          <Text className="text-waffle-body-md text-waffle-primary mt-waffle-xs" selectable>
            {referralLink}
          </Text>
        </WaffleCard>
      )}
    </ScrollView>
  );
}
```

**Step 2: Commit**

```bash
git add app/\(member\)/\(tabs\)/dashboard.tsx
git commit -m "feat: implement dashboard screen with payment, shifts, shelter, dates cards"
```

---

### Task 6: Directory Screen + Member Detail

**Files:**
- Modify: `app/(member)/(tabs)/directory.tsx`
- Create: `app/(member)/member/[id].tsx`
- Modify: `app/(member)/_layout.tsx` (add member detail route)

**Step 1: Implement directory list screen**

Replace `app/(member)/(tabs)/directory.tsx`:
```typescript
import { useState, useMemo } from 'react';
import { View, Text, FlatList, Pressable, TextInput } from 'react-native';
import { router } from 'expo-router';
import { useDirectory } from '@/hooks/use-directory';
import { WaffleLoadingState, WaffleErrorState, WaffleEmptyState } from '@/components/ui/waffle-alert';
import type { DirectoryMember } from '@/types/directory';

function MemberRow({ member }: { member: DirectoryMember }) {
  const displayName = member.name || member.playaName || 'Unknown';

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/(member)/member/[id]', params: { id: member.id } })}
      className="flex-row items-center px-waffle-lg py-waffle-md border-b border-gray-100 dark:border-gray-800"
    >
      {/* Avatar */}
      <View className="w-10 h-10 rounded-waffle-full bg-waffle-primary items-center justify-center mr-waffle-md">
        <Text className="text-waffle-label-lg text-waffle-on-primary font-bold">
          {displayName.charAt(0).toUpperCase()}
        </Text>
      </View>

      {/* Info */}
      <View className="flex-1">
        <Text className="text-waffle-body-lg text-gray-900 dark:text-gray-100 font-medium">
          {displayName}
        </Text>
        {member.email && (
          <Text className="text-waffle-body-sm text-gray-500 dark:text-gray-400">
            {member.email}
          </Text>
        )}
      </View>

      {/* Shelter badge */}
      {member.shelterName && (
        <Text className="text-waffle-label-sm text-gray-400">{member.shelterName}</Text>
      )}
    </Pressable>
  );
}

export default function DirectoryScreen() {
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const { data, isLoading, error, refetch, isRefetching } = useDirectory(search, offset);

  if (isLoading) return <WaffleLoadingState />;
  if (error) return <WaffleErrorState message={error.message} onRetry={refetch} />;

  return (
    <View className="flex-1 bg-white dark:bg-gray-900">
      {/* Search */}
      <View className="px-waffle-lg pt-waffle-lg pb-waffle-sm">
        <TextInput
          className="rounded-waffle-sm border border-gray-300 dark:border-gray-600 px-waffle-md py-waffle-sm text-waffle-body-md bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-gray-100"
          placeholder="Search members..."
          placeholderTextColor="#9CA3AF"
          value={search}
          onChangeText={(text) => {
            setSearch(text);
            setOffset(0);
          }}
          autoCorrect={false}
        />
      </View>

      {/* List */}
      <FlatList
        data={data?.members ?? []}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <MemberRow member={item} />}
        refreshing={isRefetching}
        onRefresh={refetch}
        onEndReached={() => {
          if (data && data.members.length < data.total) {
            setOffset(data.members.length);
          }
        }}
        onEndReachedThreshold={0.3}
        ListEmptyComponent={
          <WaffleEmptyState title="No members found" message="Try a different search." />
        }
      />
    </View>
  );
}
```

**Step 2: Create member detail screen**

Create `app/(member)/member/[id].tsx`:
```typescript
import { View, Text, ScrollView } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { WaffleCard, WaffleInfoRow } from '@/components/ui/waffle-card';
import { WaffleLoadingState, WaffleErrorState } from '@/components/ui/waffle-alert';
import type { DirectoryMember } from '@/types/directory';

export default function MemberDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data: member, isLoading, error, refetch } = useQuery({
    queryKey: ['directory', 'member', id],
    queryFn: () => api.get<DirectoryMember>(`/api/member/directory/${id}`),
  });

  if (isLoading) return <WaffleLoadingState />;
  if (error) return <WaffleErrorState message={error.message} onRetry={refetch} />;
  if (!member) return null;

  const displayName = member.name || member.playaName || 'Unknown';

  return (
    <ScrollView
      className="flex-1 bg-gray-50 dark:bg-gray-900"
      contentContainerClassName="p-waffle-lg gap-waffle-md"
    >
      {/* Header */}
      <View className="items-center py-waffle-xl">
        <View className="w-20 h-20 rounded-waffle-full bg-waffle-primary items-center justify-center mb-waffle-md">
          <Text className="text-3xl text-waffle-on-primary font-bold">
            {displayName.charAt(0).toUpperCase()}
          </Text>
        </View>
        <Text className="text-waffle-headline-lg text-gray-900 dark:text-gray-100">
          {displayName}
        </Text>
        {member.email && (
          <Text className="text-waffle-body-md text-gray-500 mt-waffle-xxs">{member.email}</Text>
        )}
      </View>

      {/* Badges */}
      <View className="flex-row flex-wrap gap-waffle-sm justify-center">
        {member.is747Alumni && (
          <View className="bg-waffle-primary/20 px-waffle-md py-waffle-xs rounded-waffle-full">
            <Text className="text-waffle-label-sm text-waffle-primary font-semibold">747 Alumni</Text>
          </View>
        )}
        {member.isAttendingThisYear && (
          <View className="bg-waffle-success/20 px-waffle-md py-waffle-xs rounded-waffle-full">
            <Text className="text-waffle-label-sm text-waffle-success font-semibold">Attending</Text>
          </View>
        )}
        {member.yearJoined && (
          <View className="bg-gray-200 dark:bg-gray-700 px-waffle-md py-waffle-xs rounded-waffle-full">
            <Text className="text-waffle-label-sm text-gray-600 dark:text-gray-300">Since {member.yearJoined}</Text>
          </View>
        )}
      </View>

      {/* About */}
      {(member.bio || member.homeCity) && (
        <WaffleCard title="About">
          {member.bio && (
            <Text className="text-waffle-body-md text-gray-700 dark:text-gray-300">{member.bio}</Text>
          )}
          {member.homeCity && <WaffleInfoRow label="Home City" value={member.homeCity} />}
        </WaffleCard>
      )}

      {/* Social */}
      {member.showSocialsInDirectory && member.socialMedia && (
        <WaffleCard title="Connect">
          {member.socialMedia.instagram && (
            <WaffleInfoRow label="Instagram" value={`@${member.socialMedia.instagram}`} />
          )}
          {member.socialMedia.twitter && (
            <WaffleInfoRow label="X" value={`@${member.socialMedia.twitter}`} />
          )}
          {member.socialMedia.tiktok && (
            <WaffleInfoRow label="TikTok" value={`@${member.socialMedia.tiktok}`} />
          )}
          {member.socialMedia.facebook && (
            <WaffleInfoRow label="Facebook" value={member.socialMedia.facebook} />
          )}
        </WaffleCard>
      )}

      {/* Camp History */}
      {member.yearsAttended && member.yearsAttended.length > 0 && (
        <WaffleCard title="Camp History">
          <Text className="text-waffle-body-md text-gray-700 dark:text-gray-300">
            {member.yearsAttended.sort().join(', ')}
          </Text>
        </WaffleCard>
      )}
    </ScrollView>
  );
}
```

**Step 3: Update member layout to include member detail route**

Update `app/(member)/_layout.tsx` to add the member detail route:
```typescript
import { Stack } from 'expo-router';

export default function MemberLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="member/[id]" options={{ presentation: 'card', headerShown: true, title: 'Member' }} />
      <Stack.Screen name="profile" options={{ presentation: 'card' }} />
      <Stack.Screen name="settings" options={{ presentation: 'card' }} />
    </Stack>
  );
}
```

**Step 4: Commit**

```bash
git add app/\(member\)/
git commit -m "feat: implement directory screen with search, pagination, and member detail view"
```

---

### Task 7: Shifts Screen

**Files:**
- Modify: `app/(member)/(tabs)/shifts.tsx`

**Step 1: Implement shifts screen**

Replace `app/(member)/(tabs)/shifts.tsx`:
```typescript
import { useState } from 'react';
import { View, Text, ScrollView, RefreshControl, Alert } from 'react-native';
import { useAvailableShifts, useMyShifts, useSignUpForShift, useCancelShift } from '@/hooks/use-shifts';
import { WaffleCard } from '@/components/ui/waffle-card';
import { WaffleButton } from '@/components/ui/waffle-button';
import { WaffleLoadingState, WaffleErrorState, WaffleEmptyState, WaffleAlertBanner } from '@/components/ui/waffle-alert';
import type { ShiftItem } from '@/types/shifts';

function ShiftRow({
  shift,
  showSignUp,
  onSignUp,
  onCancel,
}: {
  shift: ShiftItem;
  showSignUp: boolean;
  onSignUp?: () => void;
  onCancel?: () => void;
}) {
  return (
    <View className="py-waffle-sm border-b border-gray-100 dark:border-gray-700">
      <View className="flex-row justify-between items-center">
        <View className="flex-1">
          <Text className="text-waffle-body-lg text-gray-900 dark:text-gray-100 font-medium">
            {shift.date}
          </Text>
          <Text className="text-waffle-body-sm text-gray-500">
            {shift.startTime} – {shift.endTime}
            {shift.type ? ` · ${shift.type.name}` : ''}
          </Text>
          {showSignUp && shift.maxSlots && (
            <Text className="text-waffle-label-sm text-gray-400 mt-waffle-xxs">
              {shift.currentSignups ?? 0}/{shift.maxSlots} signed up
            </Text>
          )}
        </View>
        {showSignUp && !shift.isSignedUp && !shift.isFull && shift.isEligible && onSignUp && (
          <WaffleButton label="Sign Up" onPress={onSignUp} size="sm" />
        )}
        {showSignUp && shift.isFull && (
          <Text className="text-waffle-label-sm text-gray-400">Full</Text>
        )}
        {!showSignUp && onCancel && (
          <WaffleButton label="Cancel" onPress={onCancel} size="sm" variant="destructive" />
        )}
      </View>
    </View>
  );
}

export default function ShiftsScreen() {
  const [tab, setTab] = useState<'mine' | 'available'>('mine');
  const available = useAvailableShifts();
  const mine = useMyShifts();
  const signUp = useSignUpForShift();
  const cancel = useCancelShift();

  const activeQuery = tab === 'mine' ? mine : available;

  function handleSignUp(shiftId: string) {
    signUp.mutate(shiftId, {
      onError: (err) => Alert.alert('Error', err.message),
    });
  }

  function handleCancel(signupId: string) {
    Alert.alert('Cancel Shift', 'Are you sure you want to cancel this shift?', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Cancel Shift',
        style: 'destructive',
        onPress: () =>
          cancel.mutate(signupId, {
            onError: (err) => Alert.alert('Error', err.message),
          }),
      },
    ]);
  }

  return (
    <View className="flex-1 bg-white dark:bg-gray-900">
      {/* Tab Switcher */}
      <View className="flex-row border-b border-gray-200 dark:border-gray-700">
        <Pressable
          onPress={() => setTab('mine')}
          className={`flex-1 py-waffle-md items-center ${tab === 'mine' ? 'border-b-2 border-waffle-primary' : ''}`}
        >
          <Text className={`text-waffle-label-lg ${tab === 'mine' ? 'text-waffle-primary font-semibold' : 'text-gray-500'}`}>
            My Shifts
          </Text>
        </Pressable>
        <Pressable
          onPress={() => setTab('available')}
          className={`flex-1 py-waffle-md items-center ${tab === 'available' ? 'border-b-2 border-waffle-primary' : ''}`}
        >
          <Text className={`text-waffle-label-lg ${tab === 'available' ? 'text-waffle-primary font-semibold' : 'text-gray-500'}`}>
            Available
          </Text>
        </Pressable>
      </View>

      {activeQuery.isLoading ? (
        <WaffleLoadingState />
      ) : activeQuery.error ? (
        <WaffleErrorState message={activeQuery.error.message} onRetry={activeQuery.refetch} />
      ) : (
        <ScrollView
          contentContainerClassName="p-waffle-lg"
          refreshControl={
            <RefreshControl refreshing={activeQuery.isRefetching} onRefresh={activeQuery.refetch} />
          }
        >
          {(signUp.isSuccess || cancel.isSuccess) && (
            <View className="mb-waffle-md">
              <WaffleAlertBanner variant="success" title="Updated" message="Your shifts have been updated." />
            </View>
          )}
          {activeQuery.data?.shifts.length === 0 ? (
            <WaffleEmptyState
              title={tab === 'mine' ? 'No shifts yet' : 'No available shifts'}
              message={tab === 'mine' ? 'Sign up for shifts in the Available tab.' : 'Check back later for available shifts.'}
            />
          ) : (
            activeQuery.data?.shifts.map((shift) => (
              <ShiftRow
                key={shift.id}
                shift={shift}
                showSignUp={tab === 'available'}
                onSignUp={() => handleSignUp(shift.id)}
                onCancel={shift.signupId ? () => handleCancel(shift.signupId!) : undefined}
              />
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}
```

Note: Add `import { Pressable } from 'react-native';` to the imports.

**Step 2: Commit**

```bash
git add app/\(member\)/\(tabs\)/shifts.tsx
git commit -m "feat: implement shifts screen with my shifts/available tabs, signup, and cancel"
```

---

### Task 8: Documents Screen

**Files:**
- Modify: `app/(member)/(tabs)/documents.tsx`

**Step 1: Implement documents screen**

Replace `app/(member)/(tabs)/documents.tsx`:
```typescript
import { useState } from 'react';
import { View, Text, ScrollView, RefreshControl, Pressable } from 'react-native';
import { openBrowserAsync } from 'expo-web-browser';
import { useDocuments, useGetSigningUrl } from '@/hooks/use-documents';
import { WaffleCard } from '@/components/ui/waffle-card';
import { WaffleButton } from '@/components/ui/waffle-button';
import { WaffleLoadingState, WaffleErrorState, WaffleEmptyState } from '@/components/ui/waffle-alert';
import { requiresSignature, type Document } from '@/types/documents';

type DocTab = 'to_sign' | 'signed' | 'resources';

function DocumentRow({ doc, onSign }: { doc: Document; onSign?: () => void }) {
  return (
    <View className="py-waffle-md border-b border-gray-100 dark:border-gray-700">
      <View className="flex-row justify-between items-start">
        <View className="flex-1 mr-waffle-md">
          <Text className="text-waffle-body-lg text-gray-900 dark:text-gray-100 font-medium">
            {doc.title}
          </Text>
          {doc.description && (
            <Text className="text-waffle-body-sm text-gray-500 mt-waffle-xxs" numberOfLines={2}>
              {doc.description}
            </Text>
          )}
          {doc.dueDate && (
            <Text className="text-waffle-label-sm text-waffle-warning mt-waffle-xs">
              Due: {doc.dueDate}
            </Text>
          )}
          {doc.signedAt && (
            <Text className="text-waffle-label-sm text-waffle-success mt-waffle-xs">
              Signed: {doc.signedAt}
            </Text>
          )}
        </View>
        {onSign && (
          <WaffleButton label="Sign" onPress={onSign} size="sm" />
        )}
        {doc.url && doc.status === 'signed' && (
          <WaffleButton
            label="View"
            onPress={() => openBrowserAsync(doc.url!)}
            size="sm"
            variant="outlined"
          />
        )}
      </View>
    </View>
  );
}

export default function DocumentsScreen() {
  const [tab, setTab] = useState<DocTab>('to_sign');
  const { data, isLoading, error, refetch, isRefetching } = useDocuments();
  const getSigningUrl = useGetSigningUrl();

  if (isLoading) return <WaffleLoadingState />;
  if (error) return <WaffleErrorState message={error.message} onRetry={refetch} />;

  const documents = data?.documents ?? [];
  const toSign = documents.filter((d) => d.status === 'pending' && requiresSignature(d.type));
  const signed = documents.filter((d) => d.status === 'signed');
  const resources = documents.filter((d) => !requiresSignature(d.type));

  const tabDocs = tab === 'to_sign' ? toSign : tab === 'signed' ? signed : resources;
  const tabLabels: Record<DocTab, string> = { to_sign: `To Sign (${toSign.length})`, signed: 'Signed', resources: 'Resources' };

  async function handleSign(documentId: string) {
    try {
      const { signingUrl } = await getSigningUrl.mutateAsync(documentId);
      await openBrowserAsync(signingUrl);
      refetch();
    } catch {
      // Error handled by mutation state
    }
  }

  return (
    <View className="flex-1 bg-white dark:bg-gray-900">
      {/* Tab Switcher */}
      <View className="flex-row border-b border-gray-200 dark:border-gray-700">
        {(['to_sign', 'signed', 'resources'] as DocTab[]).map((t) => (
          <Pressable
            key={t}
            onPress={() => setTab(t)}
            className={`flex-1 py-waffle-md items-center ${tab === t ? 'border-b-2 border-waffle-primary' : ''}`}
          >
            <Text className={`text-waffle-label-md ${tab === t ? 'text-waffle-primary font-semibold' : 'text-gray-500'}`}>
              {tabLabels[t]}
            </Text>
          </Pressable>
        ))}
      </View>

      <ScrollView
        contentContainerClassName="p-waffle-lg"
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />}
      >
        {tabDocs.length === 0 ? (
          <WaffleEmptyState
            title={tab === 'to_sign' ? 'All caught up!' : 'No documents'}
            message={tab === 'to_sign' ? 'No documents need your signature.' : undefined}
          />
        ) : (
          tabDocs.map((doc) => (
            <DocumentRow
              key={doc.id}
              doc={doc}
              onSign={tab === 'to_sign' ? () => handleSign(doc.id) : undefined}
            />
          ))
        )}
      </ScrollView>
    </View>
  );
}
```

**Step 2: Commit**

```bash
git add app/\(member\)/\(tabs\)/documents.tsx
git commit -m "feat: implement documents screen with to-sign/signed/resources tabs and embedded signing"
```

---

### Task 9: Payments Screen

**Files:**
- Modify: `app/(member)/(tabs)/payments.tsx`

**Step 1: Implement payments screen**

Replace `app/(member)/(tabs)/payments.tsx`:
```typescript
import { View, Text, ScrollView, RefreshControl } from 'react-native';
import { openBrowserAsync } from 'expo-web-browser';
import { usePayments } from '@/hooks/use-payments';
import { WaffleCard, WaffleInfoRow } from '@/components/ui/waffle-card';
import { WaffleButton } from '@/components/ui/waffle-button';
import { WaffleLoadingState, WaffleErrorState } from '@/components/ui/waffle-alert';

const statusColors: Record<string, string> = {
  paid: 'text-waffle-success',
  partial: 'text-waffle-info',
  pending: 'text-waffle-pending',
  overdue: 'text-waffle-error',
};

export default function PaymentsScreen() {
  const { data, isLoading, error, refetch, isRefetching } = usePayments();

  if (isLoading) return <WaffleLoadingState />;
  if (error) return <WaffleErrorState message={error.message} onRetry={refetch} />;
  if (!data) return null;

  const { status, history, paymentUrl } = data;
  const statusLabel = status?.paymentStatus ?? 'Unknown';
  const statusColor = statusColors[statusLabel.toLowerCase()] ?? 'text-gray-500';

  return (
    <ScrollView
      className="flex-1 bg-gray-50 dark:bg-gray-900"
      contentContainerClassName="p-waffle-lg gap-waffle-md"
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />}
    >
      {/* Status Card */}
      {status && (
        <WaffleCard>
          <View className="items-center py-waffle-md">
            <Text className={`text-waffle-headline-sm font-semibold capitalize ${statusColor}`}>
              {statusLabel}
            </Text>
            {status.amountPaid != null && (
              <Text className="text-waffle-display text-gray-900 dark:text-gray-100 mt-waffle-sm">
                ${status.amountPaid.toFixed(2)}
              </Text>
            )}
            {status.amountOwed != null && (
              <Text className="text-waffle-body-md text-gray-500 mt-waffle-xxs">
                of ${status.amountOwed.toFixed(2)} total
              </Text>
            )}
            {status.remaining != null && status.remaining > 0 && (
              <View className="w-full mt-waffle-lg">
                <View className="h-2 bg-gray-200 dark:bg-gray-700 rounded-waffle-full overflow-hidden">
                  <View
                    className="h-full bg-waffle-primary rounded-waffle-full"
                    style={{
                      width: `${Math.min(100, ((status.amountPaid ?? 0) / (status.amountOwed ?? 1)) * 100)}%`,
                    }}
                  />
                </View>
                <Text className="text-waffle-label-sm text-gray-500 mt-waffle-xs text-center">
                  ${status.remaining.toFixed(2)} remaining
                </Text>
              </View>
            )}
          </View>
        </WaffleCard>
      )}

      {/* Make Payment */}
      {paymentUrl && (
        <WaffleButton
          label="Make a Payment"
          onPress={() => openBrowserAsync(paymentUrl)}
          size="lg"
        />
      )}

      {/* Payment History */}
      {history.length > 0 && (
        <WaffleCard title="Payment History">
          {history.map((item) => (
            <View key={item.id} className="py-waffle-sm border-b border-gray-100 dark:border-gray-700">
              <View className="flex-row justify-between">
                <Text className="text-waffle-body-lg text-gray-900 dark:text-gray-100 font-medium">
                  ${item.amount.toFixed(2)}
                </Text>
                <Text className={`text-waffle-label-sm capitalize ${item.status === 'completed' ? 'text-waffle-success' : 'text-gray-500'}`}>
                  {item.status}
                </Text>
              </View>
              <View className="flex-row justify-between mt-waffle-xxs">
                {item.method && (
                  <Text className="text-waffle-body-sm text-gray-500">{item.method}</Text>
                )}
                {item.paymentDate && (
                  <Text className="text-waffle-body-sm text-gray-400">{item.paymentDate}</Text>
                )}
              </View>
            </View>
          ))}
        </WaffleCard>
      )}
    </ScrollView>
  );
}
```

**Step 2: Commit**

```bash
git add app/\(member\)/\(tabs\)/payments.tsx
git commit -m "feat: implement payments screen with status card, progress bar, and history"
```

---

### Task 10: Profile Screen (View + Edit)

**Files:**
- Create: `app/(member)/profile/index.tsx`
- Create: `app/(member)/profile/edit.tsx`
- Create: `app/(member)/profile/_layout.tsx`

**Step 1: Create profile layout**

Create `app/(member)/profile/_layout.tsx`:
```typescript
import { Stack } from 'expo-router';

export default function ProfileLayout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: 'Profile' }} />
      <Stack.Screen name="edit" options={{ title: 'Edit Profile', presentation: 'modal' }} />
    </Stack>
  );
}
```

**Step 2: Create profile view screen**

Create `app/(member)/profile/index.tsx`:
```typescript
import { ScrollView, View, Text, RefreshControl } from 'react-native';
import { router } from 'expo-router';
import { useProfile } from '@/hooks/use-profile';
import { WaffleCard, WaffleInfoRow } from '@/components/ui/waffle-card';
import { WaffleButton } from '@/components/ui/waffle-button';
import { WaffleLoadingState, WaffleErrorState } from '@/components/ui/waffle-alert';

export default function ProfileScreen() {
  const { data: profile, isLoading, error, refetch, isRefetching } = useProfile();

  if (isLoading) return <WaffleLoadingState />;
  if (error) return <WaffleErrorState message={error.message} onRetry={refetch} />;
  if (!profile) return null;

  return (
    <ScrollView
      className="flex-1 bg-gray-50 dark:bg-gray-900"
      contentContainerClassName="p-waffle-lg gap-waffle-md"
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />}
    >
      {/* Header */}
      <View className="items-center py-waffle-lg">
        <View className="w-20 h-20 rounded-waffle-full bg-waffle-primary items-center justify-center mb-waffle-md">
          <Text className="text-3xl text-waffle-on-primary font-bold">
            {(profile.name ?? '?').charAt(0).toUpperCase()}
          </Text>
        </View>
        <Text className="text-waffle-headline-lg text-gray-900 dark:text-gray-100">
          {profile.name ?? 'Unknown'}
        </Text>
        {profile.email && (
          <Text className="text-waffle-body-md text-gray-500 mt-waffle-xxs">{profile.email}</Text>
        )}
        <View className="mt-waffle-md">
          <WaffleButton
            label="Edit Profile"
            onPress={() => router.push('/(member)/profile/edit')}
            variant="outlined"
            size="sm"
          />
        </View>
      </View>

      {/* Contact */}
      <WaffleCard title="Contact">
        {profile.phone && <WaffleInfoRow label="Phone" value={profile.phone} />}
        {profile.birthday && <WaffleInfoRow label="Birthday" value={profile.birthday} />}
        {profile.homeCity && <WaffleInfoRow label="Home City" value={profile.homeCity} />}
      </WaffleCard>

      {/* Emergency Contact */}
      {profile.emergencyContactName && (
        <WaffleCard title="Emergency Contact">
          <WaffleInfoRow label="Name" value={profile.emergencyContactName} />
          {profile.emergencyContactRelationship && (
            <WaffleInfoRow label="Relationship" value={profile.emergencyContactRelationship} />
          )}
          {profile.emergencyContactPhone && (
            <WaffleInfoRow label="Phone" value={profile.emergencyContactPhone} />
          )}
        </WaffleCard>
      )}

      {/* Camp Info */}
      <WaffleCard title="Camp Info">
        {profile.role && <WaffleInfoRow label="Role" value={profile.role} />}
        {profile.yearJoined && <WaffleInfoRow label="Year Joined" value={String(profile.yearJoined)} />}
        <WaffleInfoRow label="Attending This Year" value={profile.isAttendingThisYear ? 'Yes' : 'No'} />
        {profile.arrivalDate && <WaffleInfoRow label="Arrival" value={profile.arrivalDate} />}
        {profile.departureDate && <WaffleInfoRow label="Departure" value={profile.departureDate} />}
      </WaffleCard>

      {/* Preferences */}
      <WaffleCard title="Preferences">
        {profile.tshirtSize && <WaffleInfoRow label="T-Shirt Size" value={profile.tshirtSize} />}
        {profile.cookOrCleanPreference && (
          <WaffleInfoRow label="Cook/Clean" value={profile.cookOrCleanPreference} />
        )}
        {profile.dietaryRestrictions && profile.dietaryRestrictions.length > 0 && (
          <WaffleInfoRow label="Dietary" value={profile.dietaryRestrictions.join(', ')} />
        )}
        <WaffleInfoRow label="Epipen" value={profile.hasEpipen ? 'Yes' : 'No'} />
      </WaffleCard>
    </ScrollView>
  );
}
```

**Step 3: Create profile edit screen**

This is where user input matters — the edit form has many sections. Create `app/(member)/profile/edit.tsx`:
```typescript
import { useState, useEffect } from 'react';
import { ScrollView, View, Text, Alert, Switch } from 'react-native';
import { router } from 'expo-router';
import { useProfile, useUpdateProfile } from '@/hooks/use-profile';
import { WaffleTextField } from '@/components/ui/waffle-text-field';
import { WaffleButton } from '@/components/ui/waffle-button';
import { WaffleCard } from '@/components/ui/waffle-card';
import { WaffleLoadingState, WaffleErrorState } from '@/components/ui/waffle-alert';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <WaffleCard title={title}>
      <View className="gap-waffle-md">{children}</View>
    </WaffleCard>
  );
}

function ToggleRow({ label, value, onValueChange }: { label: string; value: boolean; onValueChange: (v: boolean) => void }) {
  return (
    <View className="flex-row justify-between items-center py-waffle-xs">
      <Text className="text-waffle-body-md text-gray-900 dark:text-gray-100">{label}</Text>
      <Switch value={value} onValueChange={onValueChange} trackColor={{ true: '#F2A626' }} />
    </View>
  );
}

export default function EditProfileScreen() {
  const { data: profile, isLoading, error, refetch } = useProfile();
  const updateProfile = useUpdateProfile();

  const [form, setForm] = useState({
    name: '',
    playaName: '',
    phone: '',
    bio: '',
    homeCity: '',
    emergencyContactName: '',
    emergencyContactRelationship: '',
    emergencyContactPhone: '',
    tshirtSize: '',
    cookOrCleanPreference: '',
    isAttendingThisYear: false,
    isBuildWeek: false,
    isStrike: false,
    wantsBikeRental: false,
    hasEpipen: false,
  });

  useEffect(() => {
    if (profile) {
      setForm({
        name: profile.name ?? '',
        playaName: profile.playaName ?? '',
        phone: profile.phone ?? '',
        bio: profile.bio ?? '',
        homeCity: profile.homeCity ?? '',
        emergencyContactName: profile.emergencyContactName ?? '',
        emergencyContactRelationship: profile.emergencyContactRelationship ?? '',
        emergencyContactPhone: profile.emergencyContactPhone ?? '',
        tshirtSize: profile.tshirtSize ?? '',
        cookOrCleanPreference: profile.cookOrCleanPreference ?? '',
        isAttendingThisYear: profile.isAttendingThisYear ?? false,
        isBuildWeek: profile.isBuildWeek ?? false,
        isStrike: profile.isStrike ?? false,
        wantsBikeRental: profile.wantsBikeRental ?? false,
        hasEpipen: profile.hasEpipen ?? false,
      });
    }
  }, [profile]);

  if (isLoading) return <WaffleLoadingState />;
  if (error) return <WaffleErrorState message={error.message} onRetry={refetch} />;

  function update(field: string, value: string | boolean) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function handleSave() {
    try {
      await updateProfile.mutateAsync(form);
      router.back();
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Failed to save profile');
    }
  }

  return (
    <ScrollView
      className="flex-1 bg-gray-50 dark:bg-gray-900"
      contentContainerClassName="p-waffle-lg gap-waffle-md pb-waffle-xxxl"
      keyboardShouldPersistTaps="handled"
    >
      <Section title="About You">
        <WaffleTextField label="Name" value={form.name} onChangeText={(v) => update('name', v)} />
        <WaffleTextField label="Playa Name" value={form.playaName} onChangeText={(v) => update('playaName', v)} />
        <WaffleTextField label="Bio" value={form.bio} onChangeText={(v) => update('bio', v)} multiline numberOfLines={4} />
        <WaffleTextField label="Home City" value={form.homeCity} onChangeText={(v) => update('homeCity', v)} />
        <WaffleTextField label="Phone" value={form.phone} onChangeText={(v) => update('phone', v)} keyboardType="phone-pad" />
      </Section>

      <Section title="Emergency Contact">
        <WaffleTextField label="Name" value={form.emergencyContactName} onChangeText={(v) => update('emergencyContactName', v)} />
        <WaffleTextField label="Relationship" value={form.emergencyContactRelationship} onChangeText={(v) => update('emergencyContactRelationship', v)} />
        <WaffleTextField label="Phone" value={form.emergencyContactPhone} onChangeText={(v) => update('emergencyContactPhone', v)} keyboardType="phone-pad" />
      </Section>

      <Section title="Camp">
        <ToggleRow label="Attending This Year" value={form.isAttendingThisYear} onValueChange={(v) => update('isAttendingThisYear', v)} />
        <ToggleRow label="Build Week" value={form.isBuildWeek} onValueChange={(v) => update('isBuildWeek', v)} />
        <ToggleRow label="Strike" value={form.isStrike} onValueChange={(v) => update('isStrike', v)} />
      </Section>

      <Section title="Preferences">
        <WaffleTextField label="T-Shirt Size" value={form.tshirtSize} onChangeText={(v) => update('tshirtSize', v)} placeholder="XS, S, M, L, XL, XXL" />
        <WaffleTextField label="Cook/Clean Preference" value={form.cookOrCleanPreference} onChangeText={(v) => update('cookOrCleanPreference', v)} placeholder="cook, clean, or either" />
        <ToggleRow label="Wants Bike Rental" value={form.wantsBikeRental} onValueChange={(v) => update('wantsBikeRental', v)} />
        <ToggleRow label="Has Epipen" value={form.hasEpipen} onValueChange={(v) => update('hasEpipen', v)} />
      </Section>

      <WaffleButton label="Save" onPress={handleSave} loading={updateProfile.isPending} size="lg" />
    </ScrollView>
  );
}
```

**Step 4: Commit**

```bash
git add app/\(member\)/profile/
git commit -m "feat: implement profile view and edit screens with all member fields"
```

---

### Task 11: Settings Screen

**Files:**
- Create: `app/(member)/settings/index.tsx`
- Create: `app/(member)/settings/_layout.tsx`

**Step 1: Create settings layout**

Create `app/(member)/settings/_layout.tsx`:
```typescript
import { Stack } from 'expo-router';

export default function SettingsLayout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: 'Settings' }} />
    </Stack>
  );
}
```

**Step 2: Create settings screen**

Create `app/(member)/settings/index.tsx`:
```typescript
import { View, Text, ScrollView, Alert } from 'react-native';
import Constants from 'expo-constants';
import { openBrowserAsync } from 'expo-web-browser';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/stores/auth-store';
import { WaffleCard, WaffleInfoRow } from '@/components/ui/waffle-card';
import { WaffleButton } from '@/components/ui/waffle-button';

export default function SettingsScreen() {
  const session = useAuthStore((s) => s.session);
  const role = useAuthStore((s) => s.role);
  const toggleAdminView = useAuthStore((s) => s.toggleAdminView);

  function handleSignOut() {
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => supabase.auth.signOut(),
      },
    ]);
  }

  return (
    <ScrollView
      className="flex-1 bg-gray-50 dark:bg-gray-900"
      contentContainerClassName="p-waffle-lg gap-waffle-md"
    >
      {/* Account */}
      <WaffleCard title="Account">
        <WaffleInfoRow label="Email" value={session?.user.email ?? 'Unknown'} />
        <WaffleInfoRow label="Role" value={role} />
      </WaffleCard>

      {/* Admin Toggle */}
      {role === 'admin' && (
        <WaffleButton
          label="Switch to Admin View"
          onPress={toggleAdminView}
          variant="outlined"
        />
      )}

      {/* About */}
      <WaffleCard title="About">
        <WaffleInfoRow label="Version" value={Constants.expoConfig?.version ?? '1.0.0'} />
      </WaffleCard>

      {/* Links */}
      <WaffleCard title="Links">
        <WaffleButton
          label="Privacy Policy"
          onPress={() => openBrowserAsync('https://wafflecamp.com/privacy')}
          variant="ghost"
        />
        <WaffleButton
          label="Terms of Service"
          onPress={() => openBrowserAsync('https://wafflecamp.com/terms')}
          variant="ghost"
        />
      </WaffleCard>

      {/* Sign Out */}
      <WaffleButton label="Sign Out" onPress={handleSignOut} variant="destructive" size="lg" />
    </ScrollView>
  );
}
```

**Step 3: Commit**

```bash
git add app/\(member\)/settings/
git commit -m "feat: implement settings screen with account info, admin toggle, and sign out"
```

---

### Task 12: Onboarding Gates Flow

**Files:**
- Create: `app/(member)/onboarding/index.tsx`
- Create: `app/(member)/onboarding/_layout.tsx`
- Modify: `app/_layout.tsx` (add gates check to auth gate)

**Step 1: Create onboarding layout**

Create `app/(member)/onboarding/_layout.tsx`:
```typescript
import { Stack } from 'expo-router';

export default function OnboardingLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
    </Stack>
  );
}
```

**Step 2: Create onboarding gates screen**

Create `app/(member)/onboarding/index.tsx`:
```typescript
import { useState, useRef } from 'react';
import { View, Text, ScrollView, Dimensions, Alert } from 'react-native';
import { router } from 'expo-router';
import { useGates } from '@/hooks/use-gates';
import { useProfile, useUpdateProfile } from '@/hooks/use-profile';
import { WaffleCard } from '@/components/ui/waffle-card';
import { WaffleButton } from '@/components/ui/waffle-button';
import { WaffleTextField } from '@/components/ui/waffle-text-field';
import { WaffleLoadingState, WaffleErrorState } from '@/components/ui/waffle-alert';
import type { GateRequirement } from '@/types/gates';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

function RequirementCard({
  requirement,
  onComplete,
}: {
  requirement: GateRequirement;
  onComplete: () => void;
}) {
  const isComplete = requirement.status === 'complete';

  return (
    <View className="flex-row items-center py-waffle-sm">
      <View
        className={`w-6 h-6 rounded-waffle-full items-center justify-center mr-waffle-md ${
          isComplete ? 'bg-waffle-success' : 'bg-gray-200 dark:bg-gray-700'
        }`}
      >
        {isComplete && <Text className="text-white text-xs font-bold">✓</Text>}
      </View>
      <Text
        className={`text-waffle-body-md flex-1 ${
          isComplete ? 'text-gray-400 line-through' : 'text-gray-900 dark:text-gray-100'
        }`}
      >
        {requirement.label}
      </Text>
    </View>
  );
}

export default function OnboardingGatesScreen() {
  const { data: gates, isLoading: gatesLoading, error: gatesError, refetch: refetchGates } = useGates();
  const { data: profile } = useProfile();

  if (gatesLoading) return <WaffleLoadingState />;
  if (gatesError) return <WaffleErrorState message={gatesError.message} onRetry={refetchGates} />;
  if (!gates) return null;

  const allGates = [gates.active, gates.shift, gates.shelter].filter(Boolean);
  const allComplete = gates.overallReadiness === 100;

  return (
    <ScrollView
      className="flex-1 bg-gray-50 dark:bg-gray-900"
      contentContainerClassName="p-waffle-lg gap-waffle-md"
    >
      {/* Header */}
      <View className="pt-waffle-xxl pb-waffle-md">
        <Text className="text-waffle-display text-gray-900 dark:text-gray-100">
          {allComplete ? "You're All Set!" : 'Getting Started'}
        </Text>
        <Text className="text-waffle-body-lg text-gray-500 mt-waffle-sm">
          {allComplete
            ? 'Your camp readiness is complete.'
            : `${gates.overallReadiness}% complete — let's finish setting up.`}
        </Text>

        {/* Progress bar */}
        <View className="h-3 bg-gray-200 dark:bg-gray-700 rounded-waffle-full mt-waffle-lg overflow-hidden">
          <View
            className="h-full bg-waffle-primary rounded-waffle-full"
            style={{ width: `${gates.overallReadiness}%` }}
          />
        </View>
      </View>

      {/* Gate Cards */}
      {allGates.map((gate) => (
        <WaffleCard key={gate.gate} title={gate.gate.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}>
          {gate.message && (
            <Text className="text-waffle-body-sm text-gray-500 mb-waffle-sm">{gate.message}</Text>
          )}
          {gate.requirements.map((req) => (
            <RequirementCard key={req.id} requirement={req} onComplete={() => refetchGates()} />
          ))}
        </WaffleCard>
      ))}

      {/* Done Button */}
      {allComplete && (
        <WaffleButton
          label="Go to Dashboard"
          onPress={() => router.replace('/(member)/(tabs)/dashboard')}
          size="lg"
        />
      )}
    </ScrollView>
  );
}
```

**Step 3: Update member layout to include onboarding route**

Update `app/(member)/_layout.tsx`:
```typescript
import { Stack } from 'expo-router';

export default function MemberLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="member/[id]" options={{ presentation: 'card', headerShown: true, title: 'Member' }} />
      <Stack.Screen name="profile" options={{ presentation: 'card' }} />
      <Stack.Screen name="settings" options={{ presentation: 'card' }} />
      <Stack.Screen name="onboarding" />
    </Stack>
  );
}
```

**Step 4: Commit**

```bash
git add app/\(member\)/onboarding/ app/\(member\)/_layout.tsx
git commit -m "feat: implement onboarding gates screen with progress tracking and requirement cards"
```

---

### Task 13: Add Navigation to Member Tab Bar (Profile + Settings Access)

**Files:**
- Modify: `app/(member)/(tabs)/dashboard.tsx` (add nav to profile/settings)

**Step 1: Add profile/settings navigation to dashboard header**

In `app/(member)/(tabs)/dashboard.tsx`, add a header with profile and settings icons. Import `router` from `expo-router` and add navigation pressables to the top of the screen (above the Welcome text):

```typescript
{/* Header Bar */}
<View className="flex-row justify-between items-center pt-waffle-lg">
  <Pressable onPress={() => router.push('/(member)/profile')}>
    <View className="w-10 h-10 rounded-waffle-full bg-waffle-primary items-center justify-center">
      <Text className="text-waffle-label-lg text-waffle-on-primary font-bold">
        {data.profile.name?.charAt(0).toUpperCase() ?? '?'}
      </Text>
    </View>
  </Pressable>
  <Pressable onPress={() => router.push('/(member)/settings')}>
    <Text className="text-waffle-body-lg text-gray-500">⚙</Text>
  </Pressable>
</View>
```

Add `Pressable` to the imports and `router` from `expo-router`.

**Step 2: Commit**

```bash
git add app/\(member\)/\(tabs\)/dashboard.tsx
git commit -m "feat: add profile and settings navigation to dashboard header"
```

---

### Task 14: Run Full Test Suite and Final Cleanup

**Files:**
- Modify: `package.json` (if needed)

**Step 1: Run all tests**

Run: `npm test`
Expected: All existing tests pass (15+). The new hooks have minimal logic — API calls are tested via the api.test.ts mock. Screen tests can be added in Phase 4.

**Step 2: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: No type errors

**Step 3: Commit any cleanup**

```bash
git add -A && git commit -m "chore: Phase 2 cleanup and verification"
```

---

## Phase 2 Complete Checklist

After all 14 tasks:
- [x] API helper (`lib/api.ts`) with auth headers, GET/POST/PUT/DELETE
- [x] TypeScript types for shifts, documents, payments, gates, directory
- [x] TanStack Query hooks for all 7 features + gates
- [x] Dashboard screen (welcome, payment status, shifts, shelter, dates, referral)
- [x] Directory screen (searchable list, pagination, member detail view)
- [x] Shifts screen (my shifts / available tabs, signup, cancel with confirmation)
- [x] Documents screen (to sign / signed / resources tabs, embedded signing)
- [x] Payments screen (status card, progress bar, history, payment link)
- [x] Profile screen (view + edit with all sections)
- [x] Settings screen (account info, admin toggle, sign out, links)
- [x] Onboarding gates screen (progress bar, requirement cards)
- [x] Navigation from dashboard to profile and settings
- [x] Mutations invalidate related queries (shifts → dashboard, profile → gates, etc.)
- [x] All tests passing, TypeScript clean
