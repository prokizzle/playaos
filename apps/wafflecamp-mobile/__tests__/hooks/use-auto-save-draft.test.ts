import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  useAutoSaveDraft,
  classifyDraftSaveError,
  getDraftSaveToastMessage,
  shouldCaptureDraftSaveError,
} from '@/hooks/use-auto-save-draft';
import { stripEmptyApplicationDraftFields } from '@/lib/application-draft-sanitize';
import { ApiError } from '@/lib/api';
import type { ApplicationDraftRequest } from '@/types/application';

/* ------------------------------------------------------------------ */
/*  Hoisted mocks                                                      */
/* ------------------------------------------------------------------ */

const { showToastMock, loggerMock, refreshSessionMock } = vi.hoisted(() => ({
  showToastMock: vi.fn(),
  loggerMock: { captureException: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
  refreshSessionMock: vi.fn(),
}));

vi.mock('@/lib/logger', () => ({ logger: loggerMock }));
vi.mock('@/stores/toast-store', () => {
  const storeState = { showToast: showToastMock };
  const useToastStore = (selector?: (s: typeof storeState) => unknown) =>
    selector ? selector(storeState) : storeState;
  useToastStore.getState = () => storeState;
  return { useToastStore };
});
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { refreshSession: refreshSessionMock },
  },
}));

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

type MutateOpts = {
  onSuccess?: () => void;
  onError?: (error: Error) => void;
};

function createMockSaveDraft(overrides: Record<string, unknown> = {}) {
  return {
    mutate: vi.fn((_data: unknown, opts?: MutateOpts) => {
      opts?.onSuccess?.();
    }),
    mutateAsync: vi.fn(),
    isPending: false,
    isSuccess: false,
    isError: false,
    isIdle: true,
    data: undefined,
    error: null,
    variables: undefined,
    status: 'idle' as const,
    failureCount: 0,
    failureReason: null,
    context: undefined,
    reset: vi.fn(),
    submittedAt: 0,
    isPaused: false,
    ...overrides,
  } as any;
}

const stripEmptyEnums = stripEmptyApplicationDraftFields;

const baseFormData: Partial<ApplicationDraftRequest> = {
  firstName: 'Jane',
  lastName: 'Doe',
  phone: '555-1234',
};

const testCurrentStep = 3;

function makeError(message: string, name?: string): Error {
  return Object.assign(new Error(message), name ? { name } : {});
}

/** Render hook and drive through init + one user edit, then advance debounce. */
function triggerAutoSave(saveDraft: ReturnType<typeof createMockSaveDraft>, delay = 1500) {
  const result = renderHook(
    ({ formData, hasInitialized }) =>
      useAutoSaveDraft({
        formData,
        saveDraft,
        hasInitialized,
        currentStep: testCurrentStep,
        stripEmptyEnums,
      }),
    { initialProps: { formData: baseFormData, hasInitialized: false } },
  );
  result.rerender({ formData: { ...baseFormData, phone: '555-0000' }, hasInitialized: true });
  result.rerender({ formData: { ...baseFormData, phone: '555-9999' }, hasInitialized: true });
  act(() => { vi.advanceTimersByTime(delay); });
  return result;
}

/* ------------------------------------------------------------------ */
/*  Tests                                                              */
/* ------------------------------------------------------------------ */

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/* -- classifyDraftSaveError ---------------------------------------- */

describe('classifyDraftSaveError', () => {
  it.each([
    ['Network error. Please check your connection and try again.', 'network'],
    ['check your connection', 'network'],
  ] as const)('classifies "%s" as network', (msg, expected) => {
    expect(classifyDraftSaveError(makeError(msg))).toBe(expected);
  });

  it('classifies AuthRetryableFetchError by name as network', () => {
    expect(classifyDraftSaveError(makeError('fetch failed', 'AuthRetryableFetchError'))).toBe('network');
  });

  it('classifies (401) as auth', () => {
    expect(classifyDraftSaveError(makeError('Request failed (401)'))).toBe('auth');
  });

  it.each([
    'JWT expired',
    'refresh_token not found',
    'invalid refresh token',
  ])('classifies "%s" as auth', (msg) => {
    expect(classifyDraftSaveError(makeError(msg))).toBe('auth');
  });

  it.each(['Request failed (500)', 'Request failed (502)', 'Request failed (503)'])(
    'classifies "%s" as server',
    (msg) => {
      expect(classifyDraftSaveError(makeError(msg))).toBe('server');
    },
  );

  it.each(['Request failed (400)', 'Request failed (422)'])(
    'classifies "%s" as validation',
    (msg) => {
      expect(classifyDraftSaveError(makeError(msg))).toBe('validation');
    },
  );

  it('classifies an ApiError with a 4xx validation status as validation', () => {
    expect(
      classifyDraftSaveError(new ApiError('Birthday must be a real date (YYYY-MM-DD)', 400)),
    ).toBe('validation');
  });

  it('classifies unrecognised error as unknown', () => {
    expect(classifyDraftSaveError(makeError('something weird'))).toBe('unknown');
  });

  it('classifies non-Error as unknown', () => {
    expect(classifyDraftSaveError('a string')).toBe('unknown');
    expect(classifyDraftSaveError(null)).toBe('unknown');
  });
});

/* -- getDraftSaveToastMessage -------------------------------------- */

describe('getDraftSaveToastMessage', () => {
  it('returns connection message for network', () => {
    expect(getDraftSaveToastMessage('network')).toBe('Draft not saved — check your connection');
  });

  it('returns may-not-be-saved message for server', () => {
    expect(getDraftSaveToastMessage('server')).toContain('may not be saved');
  });

  it('returns session-expired message for auth', () => {
    expect(getDraftSaveToastMessage('auth')).toContain('session has expired');
  });

  it('returns generic fallback for unknown', () => {
    expect(getDraftSaveToastMessage('unknown')).toContain('Draft save failed');
  });
});

/* -- useAutoSaveDraft ---------------------------------------------- */

describe('useAutoSaveDraft', () => {
  it('starts with idle status', () => {
    const saveDraft = createMockSaveDraft();
    const { result } = renderHook(() =>
      useAutoSaveDraft({
        formData: baseFormData,
        saveDraft,
        hasInitialized: false,
        currentStep: testCurrentStep,
        stripEmptyEnums,
      }),
    );
    expect(result.current.status).toBe('idle');
  });

  it('does not auto-save before initialization', () => {
    const saveDraft = createMockSaveDraft();
    const { rerender } = renderHook(
      ({ formData, hasInitialized }) =>
        useAutoSaveDraft({ formData, saveDraft, hasInitialized, currentStep: testCurrentStep, stripEmptyEnums }),
      { initialProps: { formData: baseFormData, hasInitialized: false } },
    );
    rerender({ formData: { ...baseFormData, firstName: 'Updated' }, hasInitialized: false });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(saveDraft.mutate).not.toHaveBeenCalled();
  });

  it('skips the first formData change after initialization (sync from server)', () => {
    const saveDraft = createMockSaveDraft();
    const { rerender } = renderHook(
      ({ formData, hasInitialized }) =>
        useAutoSaveDraft({ formData, saveDraft, hasInitialized, currentStep: testCurrentStep, stripEmptyEnums }),
      { initialProps: { formData: baseFormData, hasInitialized: false } },
    );
    rerender({ formData: { ...baseFormData, phone: '555-0000' }, hasInitialized: true });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(saveDraft.mutate).not.toHaveBeenCalled();
  });

  it('auto-saves after debounce delay on second change post-initialization', () => {
    const saveDraft = createMockSaveDraft();
    const { result } = triggerAutoSave(saveDraft);
    expect(saveDraft.mutate).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('saved');
  });

  it('shows "saving" status while save is pending', () => {
    const saveDraft = createMockSaveDraft({ mutate: vi.fn() });
    const { result } = triggerAutoSave(saveDraft);
    expect(result.current.status).toBe('saving');
  });

  it('"saved" status fades to "idle" after 2 seconds', () => {
    const saveDraft = createMockSaveDraft();
    const { result } = triggerAutoSave(saveDraft);
    expect(result.current.status).toBe('saved');
    act(() => { vi.advanceTimersByTime(2000); });
    expect(result.current.status).toBe('idle');
  });

  it('cancel() prevents pending auto-save from firing', () => {
    const saveDraft = createMockSaveDraft();
    const { result, rerender } = renderHook(
      ({ formData, hasInitialized }) =>
        useAutoSaveDraft({ formData, saveDraft, hasInitialized, currentStep: testCurrentStep, stripEmptyEnums }),
      { initialProps: { formData: baseFormData, hasInitialized: false } },
    );
    rerender({ formData: { ...baseFormData, phone: '555-0000' }, hasInitialized: true });
    rerender({ formData: { ...baseFormData, phone: '555-9999' }, hasInitialized: true });
    act(() => { result.current.cancel(); });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(saveDraft.mutate).not.toHaveBeenCalled();
  });

  it('cancel() prevents in-flight mutation callbacks from updating status', () => {
    let capturedOnSuccess: (() => void) | undefined;
    const saveDraft = createMockSaveDraft({
      mutate: vi.fn((_data: unknown, opts?: MutateOpts) => {
        capturedOnSuccess = opts?.onSuccess;
      }),
    });
    const { result } = triggerAutoSave(saveDraft);
    expect(result.current.status).toBe('saving');
    act(() => { result.current.cancel(); });
    act(() => { capturedOnSuccess?.(); });
    expect(result.current.status).toBe('saving');
  });

  it('cancel() aborts the in-flight save signal passed to mutate', () => {
    let capturedSignal: AbortSignal | undefined;
    const saveDraft = createMockSaveDraft({
      mutate: vi.fn((variables: { draft: unknown; signal?: AbortSignal }) => {
        capturedSignal = variables.signal;
      }),
    });
    const { result } = triggerAutoSave(saveDraft);
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);
    act(() => { result.current.cancel(); });
    expect(capturedSignal?.aborted).toBe(true);
  });

  it('cancel() ignores AbortError from aborted in-flight save', () => {
    let capturedOnError: ((error: Error) => void) | undefined;
    const saveDraft = createMockSaveDraft({
      mutate: vi.fn((_data: unknown, opts?: MutateOpts) => {
        capturedOnError = opts?.onError;
      }),
    });
    const { result } = triggerAutoSave(saveDraft);
    act(() => { result.current.cancel(); });
    act(() => {
      capturedOnError?.(makeError('The operation was aborted', 'AbortError'));
    });
    expect(showToastMock).not.toHaveBeenCalled();
    expect(result.current.status).toBe('saving');
  });

  it('strips empty enum fields before saving', () => {
    const saveDraft = createMockSaveDraft();
    const formWithEmptyEnum: Partial<ApplicationDraftRequest> = {
      ...baseFormData,
      homeCity: ' ',
      howHeard: '',
      burningManBefore: '',
    };
    const { rerender } = renderHook(
      ({ formData, hasInitialized }) =>
        useAutoSaveDraft({ formData, saveDraft, hasInitialized, currentStep: testCurrentStep, stripEmptyEnums }),
      { initialProps: { formData: formWithEmptyEnum, hasInitialized: false } },
    );
    rerender({ formData: { ...formWithEmptyEnum, phone: '555-0000' }, hasInitialized: true });
    rerender({ formData: { ...formWithEmptyEnum, phone: '555-9999' }, hasInitialized: true });
    act(() => { vi.advanceTimersByTime(1500); });
    const savedPayload = saveDraft.mutate.mock.calls[0][0].draft;
    expect(savedPayload).not.toHaveProperty('howHeard');
    expect(savedPayload).not.toHaveProperty('burningManBefore');
    expect(savedPayload).not.toHaveProperty('homeCity');
    expect(savedPayload.phone).toBe('555-9999');
    expect(savedPayload.draftStep).toBe(testCurrentStep);
  });

  it('includes currentStep as draftStep in the saved payload', () => {
    const saveDraft = createMockSaveDraft();
    const { rerender } = renderHook(
      ({ formData, hasInitialized }) =>
        useAutoSaveDraft({ formData, saveDraft, hasInitialized, currentStep: 0, stripEmptyEnums }),
      { initialProps: { formData: baseFormData, hasInitialized: false } },
    );
    rerender({ formData: { ...baseFormData, phone: '555-0000' }, hasInitialized: true });
    rerender({ formData: { ...baseFormData, phone: '555-9999' }, hasInitialized: true });
    act(() => { vi.advanceTimersByTime(1500); });
    expect(saveDraft.mutate.mock.calls[0][0].draft.draftStep).toBe(0);
  });

  it('debounces rapid changes — only saves once with latest data', () => {
    const saveDraft = createMockSaveDraft();
    const { rerender } = renderHook(
      ({ formData, hasInitialized }) =>
        useAutoSaveDraft({ formData, saveDraft, hasInitialized, currentStep: testCurrentStep, stripEmptyEnums }),
      { initialProps: { formData: baseFormData, hasInitialized: false } },
    );
    rerender({ formData: { ...baseFormData, phone: '555-0000' }, hasInitialized: true });
    for (const phone of ['5', '55', '555', '5551']) {
      rerender({ formData: { ...baseFormData, phone }, hasInitialized: true });
      act(() => { vi.advanceTimersByTime(500); });
    }
    expect(saveDraft.mutate).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1500); });
    expect(saveDraft.mutate).toHaveBeenCalledTimes(1);
    expect(saveDraft.mutate.mock.calls[0][0].draft.phone).toBe('5551');
  });

  it('does not save when post-initialization data is empty', () => {
    const saveDraft = createMockSaveDraft();
    const { rerender } = renderHook(
      ({ formData, hasInitialized }) =>
        useAutoSaveDraft({ formData, saveDraft, hasInitialized, currentStep: testCurrentStep, stripEmptyEnums }),
      { initialProps: { formData: baseFormData, hasInitialized: false } },
    );
    rerender({ formData: { ...baseFormData, phone: '555-0000' }, hasInitialized: true });
    rerender({ formData: {}, hasInitialized: true });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(saveDraft.mutate).not.toHaveBeenCalled();
  });

  /* -- retry behaviour -------------------------------------------- */

  it('retries once on network error and shows toast only after second failure', () => {
    const networkError = makeError('Network error. Please check your connection and try again.');
    const saveDraft = createMockSaveDraft({
      mutate: vi.fn((_data: unknown, opts?: MutateOpts) => {
        opts?.onError?.(networkError);
      }),
    });
    const { result } = triggerAutoSave(saveDraft);

    expect(saveDraft.mutate).toHaveBeenCalledTimes(2);
    expect(showToastMock).toHaveBeenCalledTimes(1);
    expect(showToastMock).toHaveBeenCalledWith('error', 'Draft not saved — check your connection');
    expect(result.current.status).toBe('error');
  });

  it('retries once on 5xx error and shows toast after second failure', () => {
    const serverError = makeError('Request failed (500)');
    const saveDraft = createMockSaveDraft({
      mutate: vi.fn((_data: unknown, opts?: MutateOpts) => {
        opts?.onError?.(serverError);
      }),
    });
    const { result } = triggerAutoSave(saveDraft);

    expect(saveDraft.mutate).toHaveBeenCalledTimes(2);
    expect(showToastMock).toHaveBeenCalledWith('error', expect.stringContaining('may not be saved'));
    expect(result.current.status).toBe('error');
  });

  it('does not show toast if retry succeeds', () => {
    const networkError = makeError('Network error. Please check your connection and try again.');
    let callCount = 0;
    const saveDraft = createMockSaveDraft({
      mutate: vi.fn((_data: unknown, opts?: MutateOpts) => {
        callCount++;
        if (callCount === 1) {
          opts?.onError?.(networkError);
        } else {
          opts?.onSuccess?.();
        }
      }),
    });
    const { result } = triggerAutoSave(saveDraft);

    expect(saveDraft.mutate).toHaveBeenCalledTimes(2);
    expect(showToastMock).not.toHaveBeenCalled();
    expect(result.current.status).toBe('saved');
  });

  it('does not retry on unknown error — shows toast immediately', () => {
    const unknownError = makeError('something weird');
    const saveDraft = createMockSaveDraft({
      mutate: vi.fn((_data: unknown, opts?: MutateOpts) => {
        opts?.onError?.(unknownError);
      }),
    });
    triggerAutoSave(saveDraft);

    expect(saveDraft.mutate).toHaveBeenCalledTimes(1);
    expect(showToastMock).toHaveBeenCalledTimes(1);
  });

  it('refreshes session before retry on 401 error', async () => {
    refreshSessionMock.mockResolvedValueOnce({ data: {}, error: null });
    const authError = makeError('Request failed (401)');
    let callCount = 0;
    const saveDraft = createMockSaveDraft({
      mutate: vi.fn((_data: unknown, opts?: MutateOpts) => {
        callCount++;
        if (callCount === 1) {
          opts?.onError?.(authError);
        } else {
          opts?.onSuccess?.();
        }
      }),
    });
    triggerAutoSave(saveDraft);

    expect(refreshSessionMock).toHaveBeenCalledTimes(1);
    // Wait for the refreshSession promise to resolve
    await act(async () => { await Promise.resolve(); });

    expect(saveDraft.mutate).toHaveBeenCalledTimes(2);
    expect(showToastMock).not.toHaveBeenCalled();
  });

  it('shows auth toast if session refresh rejects', async () => {
    refreshSessionMock.mockRejectedValueOnce(new Error('refresh failed'));
    const authError = makeError('Request failed (401)');
    const saveDraft = createMockSaveDraft({
      mutate: vi.fn((_data: unknown, opts?: MutateOpts) => {
        opts?.onError?.(authError);
      }),
    });
    triggerAutoSave(saveDraft);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(showToastMock).toHaveBeenCalledWith('error', expect.stringContaining('session has expired'));
  });

  it('shows auth toast if refreshSession resolves with non-null error', async () => {
    refreshSessionMock.mockResolvedValueOnce({ data: null, error: new Error('auth error') });
    const authError = makeError('Request failed (401)');
    const saveDraft = createMockSaveDraft({
      mutate: vi.fn((_data: unknown, opts?: MutateOpts) => {
        opts?.onError?.(authError);
      }),
    });
    triggerAutoSave(saveDraft);

    await act(async () => { await Promise.resolve(); });

    expect(saveDraft.mutate).toHaveBeenCalledTimes(1);
    expect(showToastMock).toHaveBeenCalledWith('error', expect.stringContaining('session has expired'));
  });

  it('does not retry or show toast if cancelled while refreshSession is in-flight', async () => {
    let resolveRefresh!: (v: { data: null; error: null }) => void;
    refreshSessionMock.mockReturnValueOnce(
      new Promise<{ data: null; error: null }>((res) => { resolveRefresh = res; }),
    );
    const authError = makeError('Request failed (401)');
    const saveDraft = createMockSaveDraft({
      mutate: vi.fn((_data: unknown, opts?: MutateOpts) => {
        opts?.onError?.(authError);
      }),
    });
    const { result } = triggerAutoSave(saveDraft);

    act(() => { result.current.cancel(); });

    await act(async () => {
      resolveRefresh({ data: null, error: null });
      await Promise.resolve();
    });

    expect(saveDraft.mutate).toHaveBeenCalledTimes(1);
    expect(showToastMock).not.toHaveBeenCalled();
  });

  it('logs to Sentry after final server failure', () => {
    const serverError = makeError('Request failed (503)');
    const saveDraft = createMockSaveDraft({
      mutate: vi.fn((_data: unknown, opts?: MutateOpts) => {
        opts?.onError?.(serverError);
      }),
    });
    triggerAutoSave(saveDraft);

    expect(loggerMock.captureException).toHaveBeenCalledWith(
      serverError,
      { context: 'auto-save-draft' },
    );
  });

  it('uses logger.warn (not captureException) for network errors', () => {
    const networkError = makeError('Network error. Please check your connection and try again.');
    const saveDraft = createMockSaveDraft({
      mutate: vi.fn((_data: unknown, opts?: MutateOpts) => {
        opts?.onError?.(networkError);
      }),
    });
    triggerAutoSave(saveDraft);

    expect(loggerMock.captureException).not.toHaveBeenCalled();
    expect(loggerMock.warn).toHaveBeenCalled();
  });

  it('does not log to Sentry on first attempt when retry succeeds', () => {
    const networkError = makeError('Network error. Please check your connection and try again.');
    let callCount = 0;
    const saveDraft = createMockSaveDraft({
      mutate: vi.fn((_data: unknown, opts?: MutateOpts) => {
        callCount++;
        if (callCount === 1) opts?.onError?.(networkError);
        else opts?.onSuccess?.();
      }),
    });
    triggerAutoSave(saveDraft);

    expect(loggerMock.captureException).not.toHaveBeenCalled();
  });
});

/* -- shouldCaptureDraftSaveError ----------------------------------- */

describe('shouldCaptureDraftSaveError', () => {
  it.each(['network', 'validation'] as const)('does not report an expected %s failure', (kind) => {
    expect(shouldCaptureDraftSaveError(kind)).toBe(false);
  });

  it.each(['auth', 'server', 'unknown'] as const)('reports a %s failure', (kind) => {
    expect(shouldCaptureDraftSaveError(kind)).toBe(true);
  });
});
