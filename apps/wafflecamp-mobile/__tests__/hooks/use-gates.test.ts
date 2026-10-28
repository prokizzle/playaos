import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockUseQuery = vi.fn();
const mockApiGet = vi.fn();
const mockUseAuthStore = vi.fn();

vi.mock('@tanstack/react-query', async () => {
  const actual = await vi.importActual<typeof import('@tanstack/react-query')>(
    '@tanstack/react-query',
  );
  return {
    ...actual,
    useQuery: (...args: unknown[]) => mockUseQuery(...args),
  };
});

vi.mock('@/lib/api', () => ({
  api: {
    get: (...args: unknown[]) => mockApiGet(...args),
  },
}));

vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (selector: (state: { session: { user: { id: string } } | null }) => unknown) =>
    mockUseAuthStore(selector),
}));

import { gatesQueryOptions, useGates } from '@/hooks/use-gates';

describe('useGates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAuthStore.mockImplementation((selector) => selector({ session: { user: { id: 'user-1' } } }));
    mockUseQuery.mockReturnValue({ data: undefined, isLoading: false, isError: false });
  });

  it('builds enabled query options when user id exists', () => {
    const options = gatesQueryOptions('user-1');
    expect(options.queryKey).toEqual(['gates', 'user-1']);
    expect(options.enabled).toBe(true);
  });

  it('builds disabled query options when user id is empty', () => {
    const options = gatesQueryOptions('');
    expect(options.queryKey).toEqual(['gates', '']);
    expect(options.enabled).toBe(false);
  });

  it('calls API from queryFn', async () => {
    const response = { shiftInfo: null, shiftAssignments: [] };
    mockApiGet.mockResolvedValueOnce(response);
    const options = gatesQueryOptions('user-1');
    await expect(options.queryFn!({} as never)).resolves.toEqual(response);
    expect(mockApiGet).toHaveBeenCalledWith('/api/member/gates');
  });

  it('uses auth store user id in hook query options', () => {
    useGates();
    const passedOptions = mockUseQuery.mock.calls[0][0] as { queryKey: unknown[]; enabled: boolean };
    expect(passedOptions.queryKey).toEqual(['gates', 'user-1']);
    expect(passedOptions.enabled).toBe(true);
  });

  it('disables hook query when there is no session', () => {
    mockUseAuthStore.mockImplementation((selector) => selector({ session: null }));
    useGates();
    const passedOptions = mockUseQuery.mock.calls[0][0] as { queryKey: unknown[]; enabled: boolean };
    expect(passedOptions.queryKey).toEqual(['gates', '']);
    expect(passedOptions.enabled).toBe(false);
  });
});
