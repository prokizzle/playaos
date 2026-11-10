import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { UserRole } from '@/types/auth';

const state = vi.hoisted(() => ({
  role: 'applicant' as UserRole,
  session: { user: { id: 'account-a' } } as { user: { id: string } } | null,
  isLoading: false,
  roleError: null as string | null,
  segments: ['(member)', 'shelter'],
  onboardingLoading: false,
  onboardingError: false,
  replace: vi.fn(),
  onboarding: vi.fn(),
}));
vi.mock('@/stores/auth-store', () => ({ useAuthStore: (selector?: (value: typeof state) => unknown) => selector ? selector(state) : state }));
vi.mock('expo-router', () => ({
  Slot: () => <div>Protected route</div>,
  Redirect: ({ href }: { href: string }) => <div>Redirect {href}</div>,
  Stack: Object.assign(() => <div>Member stack</div>, { Screen: () => null }),
  router: { replace: state.replace },
  useRouter: () => ({ replace: state.replace }),
  useSegments: () => state.segments,
}));
vi.mock('expo-store-review', () => ({ isAvailableAsync: vi.fn().mockResolvedValue(false) }));
vi.mock('@/lib/mmkv-storage', () => ({ syncStorage: {}, isSyncStoragePersistent: () => false }));
vi.mock('@/lib/logger', () => ({ logger: { captureException: vi.fn() } }));
vi.mock('@/hooks/use-sign-out', () => ({ signOut: vi.fn() }));
vi.mock('@/hooks/use-auth-session', () => ({ useAuthSession: vi.fn() }));
vi.mock('@/hooks/use-auth-side-effects', () => ({ useAuthSideEffects: vi.fn() }));
vi.mock('@/hooks/use-realtime-notifications', () => ({ useRealtimeNotifications: vi.fn() }));
vi.mock('@/hooks/use-onboarding-status', () => ({ useOnboardingStatus: () => {
  state.onboarding();
  return { currentGate: 'complete', isLoading: state.onboardingLoading, isError: state.onboardingError, unsignedDocs: [], missingFields: [], profile: {} };
} }));
vi.mock('@/components/error-boundary', () => ({ ErrorBoundary: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/components/onboarding/attendance-gate', () => ({ AttendanceGate: () => null }));
vi.mock('@/components/onboarding/document-signing-gate', () => ({ DocumentSigningGate: () => null }));
vi.mock('@/components/onboarding/profile-completion-gate', () => ({ ProfileCompletionGate: () => null }));
vi.mock('@/components/member/event-picker-dialog', () => ({ EventPickerDialog: () => null }));

import { AuthGate } from '@/components/auth-gate';
import MemberLayout from '@/app/(member)/_layout';

beforeEach(() => {
  vi.clearAllMocks();
  state.role = 'applicant';
  state.session = { user: { id: 'account-a' } };
  state.isLoading = false;
  state.roleError = null;
  state.segments = ['(member)', 'shelter'];
  state.onboardingLoading = false;
  state.onboardingError = false;
});
afterEach(cleanup);

it.each(['shelter', 'bikes', 'member/id', 'index'])('redirects applicant deep links to member %s', (route) => {
  state.segments = ['(member)', route];
  render(<AuthGate />);
  expect(state.replace).toHaveBeenCalledWith('/(applicant)/status');
});
it('keeps an applicant on their application route', () => {
  state.segments = ['(applicant)', 'application'];
  render(<AuthGate />);
  expect(screen.getByText('Protected route')).toBeTruthy();
  expect(state.replace).not.toHaveBeenCalled();
});
it.each(['applicant', 'unknown'] as const)('does not mount member hooks or screens for %s even without AuthGate', (role) => {
  state.role = role;
  render(<MemberLayout />);
  expect(screen.queryByText('Member stack')).toBeNull();
  expect(state.onboarding).not.toHaveBeenCalled();
});
it('blocks a signed-out user with a stale member role', () => {
  state.session = null;
  state.role = 'member';
  render(<MemberLayout />);
  expect(screen.queryByText('Member stack')).toBeNull();
  expect(state.onboarding).not.toHaveBeenCalled();
});
it('blocks role restoration before mounting protected content', () => {
  state.isLoading = true;
  state.role = 'member';
  render(<MemberLayout />);
  expect(screen.queryByText('Member stack')).toBeNull();
  expect(state.onboarding).not.toHaveBeenCalled();
});
it.each(['member', 'admin'] as const)('allows verified %s routes', (role) => {
  state.role = role;
  render(<MemberLayout />);
  expect(screen.getByText('Member stack')).toBeTruthy();
});
it('unmounts member screens when the role changes to applicant', () => {
  state.role = 'member';
  const view = render(<MemberLayout />);
  state.role = 'applicant';
  view.rerender(<MemberLayout />);
  expect(screen.queryByText('Member stack')).toBeNull();
});
it.each(['loading', 'error'])('does not bypass member onboarding on %s', (condition) => {
  state.role = 'member';
  state.onboardingLoading = condition === 'loading';
  state.onboardingError = condition === 'error';
  render(<MemberLayout />);
  expect(screen.queryByText('Member stack')).toBeNull();
});
