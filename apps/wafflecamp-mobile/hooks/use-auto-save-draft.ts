import type { UseMutationResult } from '@tanstack/react-query';
import { debounce } from 'lodash-es';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SaveDraftVariables } from '@/hooks/use-application';
import { ApiError, isValidationStatus } from '@/lib/api';
import { logger } from '@/lib/logger';
import { supabase } from '@/lib/supabase';
import { useToastStore } from '@/stores/toast-store';
import type { ApplicationDraftRequest } from '@/types/application';

export type AutoSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

interface UseAutoSaveDraftOptions {
  /** The current form data to auto-save. */
  formData: Partial<ApplicationDraftRequest>;
  /** The saveDraft mutation from useSaveDraft(). */
  saveDraft: UseMutationResult<unknown, Error, SaveDraftVariables>;
  /** Whether the form has been initialized with server data. */
  hasInitialized: boolean;
  /** The current wizard step, included as draftStep in the saved payload. */
  currentStep: number;
  /** Debounce delay in milliseconds. @default 1500 */
  delay?: number;
  /** Strip empty enum values before saving. */
  stripEmptyEnums: <T extends Record<string, unknown>>(obj: T) => T;
}

type DraftSaveErrorKind = 'network' | 'auth' | 'server' | 'validation' | 'unknown';

export function classifyDraftSaveError(error: unknown): DraftSaveErrorKind {
  if (!(error instanceof Error)) return 'unknown';
  const msg = error.message;
  if (error.name === 'AuthRetryableFetchError' || /network|check your connection/i.test(msg))
    return 'network';
  if (
    /\(401\)/i.test(msg) ||
    /jwt expired|refresh_token not found|invalid refresh token/i.test(msg)
  )
    return 'auth';
  if (/\(5\d{2}\)/i.test(msg)) return 'server';
  // A rejected payload — the draft holds a half-typed field. Retrying sends the
  // same bytes, so it is neither retryable nor worth reporting to Sentry.
  if (error instanceof ApiError && isValidationStatus(error.status)) return 'validation';
  if (/\(4(00|22)\)/i.test(msg)) return 'validation';
  return 'unknown';
}

/**
 * Network drops and rejected payloads are expected outcomes of saving a draft
 * mid-edit, not faults worth a Sentry event. Every save path — auto-save and
 * the manual Continue / Save & Exit handlers — reports through this predicate
 * so they cannot drift apart.
 */
export function shouldCaptureDraftSaveError(kind: DraftSaveErrorKind): boolean {
  return kind !== 'network' && kind !== 'validation';
}

export function getDraftSaveToastMessage(kind: DraftSaveErrorKind): string {
  if (kind === 'network') return 'Draft not saved — check your connection';
  if (kind === 'server') return 'Draft save failed — your changes may not be saved. Try again.';
  if (kind === 'auth') return 'Your session has expired. Please sign in again.';
  if (kind === 'validation') return 'Draft not saved — check the highlighted field.';
  return 'Draft save failed — try again.';
}

/**
 * Watches formData for changes and auto-saves after a debounce period.
 * Retries once on transient failures (network / 5xx); refreshes session before
 * retrying on 401. Shows a differentiated toast only after the retry exhausts.
 * Returns a status indicator for the UI.
 */
export function useAutoSaveDraft({
  formData,
  saveDraft,
  hasInitialized,
  currentStep,
  delay = 1500,
  stripEmptyEnums,
}: UseAutoSaveDraftOptions) {
  const [status, setStatus] = useState<AutoSaveStatus>('idle');
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Track whether user has changed anything since initialization. */
  const changeCountRef = useRef(0);
  /** When true, in-flight mutation callbacks are ignored. */
  const abortedRef = useRef(false);
  /** Aborts the in-flight auto-save fetch when cancel() runs (e.g. before Continue). */
  const autoSaveAbortRef = useRef<AbortController | null>(null);

  const clearFadeTimer = useCallback(() => {
    if (fadeTimerRef.current) {
      clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
  }, []);

  // Refs so debounced closures always call the latest versions
  const saveDraftRef = useRef(saveDraft);
  saveDraftRef.current = saveDraft;

  const stripEmptyEnumsRef = useRef(stripEmptyEnums);
  stripEmptyEnumsRef.current = stripEmptyEnums;

  const currentStepRef = useRef(currentStep);
  currentStepRef.current = currentStep;

  const debouncedSave = useMemo(
    () =>
      debounce((data: Partial<ApplicationDraftRequest>) => {
        if (Object.keys(data).length === 0) return;
        abortedRef.current = false;
        const payload = stripEmptyEnumsRef.current({ ...data, draftStep: currentStepRef.current });
        setStatus('saving');

        function finalizeError(error: unknown, kind: DraftSaveErrorKind) {
          if (shouldCaptureDraftSaveError(kind)) {
            logger.captureException(error, { context: 'auto-save-draft' });
          } else {
            logger.warn(`auto-save-draft: expected ${kind} failure, not capturing to Sentry`);
          }
          useToastStore.getState().showToast('error', getDraftSaveToastMessage(kind));
          setStatus('error');
        }

        function isAbortError(error: unknown): boolean {
          // Abort rejections aren't guaranteed to be Error instances — some
          // runtimes reject with a plain object carrying name: 'AbortError'.
          return (
            typeof error === 'object' &&
            error !== null &&
            (error as { name?: unknown }).name === 'AbortError'
          );
        }

        function doSave(p: ApplicationDraftRequest, isRetry: boolean) {
          autoSaveAbortRef.current?.abort();
          const controller = new AbortController();
          autoSaveAbortRef.current = controller;

          saveDraftRef.current.mutate(
            { draft: p, signal: controller.signal },
            {
              onSuccess: () => {
                if (abortedRef.current || controller.signal.aborted) return;
                autoSaveAbortRef.current = null;
                setStatus('saved');
                clearFadeTimer();
                fadeTimerRef.current = setTimeout(() => setStatus('idle'), 2000);
              },
              onError: (error) => {
                if (abortedRef.current || isAbortError(error)) return;
                if (controller.signal.aborted) return;
                const kind = classifyDraftSaveError(error);
                if (!isRetry && (kind === 'network' || kind === 'server' || kind === 'auth')) {
                  if (kind === 'auth') {
                    supabase.auth.refreshSession().then(
                      ({ error: refreshError }) => {
                        if (abortedRef.current) return;
                        if (refreshError) {
                          finalizeError(error, kind);
                        } else {
                          doSave(p, true);
                        }
                      },
                      () => {
                        if (abortedRef.current) return;
                        finalizeError(error, kind);
                      },
                    );
                  } else {
                    doSave(p, true);
                  }
                } else {
                  finalizeError(error, kind);
                }
              },
            },
          );
        }

        doSave(payload as ApplicationDraftRequest, false);
      }, delay),
    [delay, clearFadeTimer],
  );

  // Watch for formData changes
  useEffect(() => {
    if (!hasInitialized) return;

    // Skip the first change (initialization sets formData)
    changeCountRef.current += 1;
    if (changeCountRef.current <= 1) return;

    if (Object.keys(formData).length > 0) {
      debouncedSave(formData);
    }
  }, [formData, hasInitialized, debouncedSave]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      debouncedSave.cancel();
      clearFadeTimer();
    };
  }, [debouncedSave, clearFadeTimer]);

  /** Cancel any pending or in-flight auto-save (e.g. before explicit submit). */
  const cancel = useCallback(() => {
    debouncedSave.cancel();
    abortedRef.current = true;
    autoSaveAbortRef.current?.abort();
    autoSaveAbortRef.current = null;
  }, [debouncedSave]);

  return { status, cancel };
}
