import { z } from 'zod';
import type { ApiRequestOptions } from '@/lib/api';
import { useAuthStore } from '@/stores/auth-store';
import { type EventCandidate, useEventScopeStore } from '@/stores/event-scope-store';

/**
 * Event scope for the member routes that resolve one (ADR-132): /api/member/{directory,shifts,dues,
 * shelter}. A single-event org needs nothing; the server picks its event. When an org has several
 * published events in the camp year, those routes answer 409 EVENT_REQUIRED with the candidates.
 * The member picks one, and every later call on those routes carries it as `?eventId=`.
 */

const candidateSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  startDate: z.string().nullable().optional(),
  endDate: z.string().nullable().optional(),
});
const eventRequiredDetailsSchema = z.object({ candidates: z.array(candidateSchema) });

const eventRequiredErrorSchema = z.object({
  status: z.literal(409),
  code: z.literal('EVENT_REQUIRED'),
  details: z.unknown(),
});

/**
 * The candidates of a 409 EVENT_REQUIRED `ApiError`, or null for any other error. Matched by shape,
 * not `instanceof`, so this module does not depend on the API client.
 */
export function eventRequiredCandidates(error: unknown): EventCandidate[] | null {
  const matched = eventRequiredErrorSchema.safeParse(error);
  if (!matched.success) return null;
  const parsed = eventRequiredDetailsSchema.safeParse(matched.data.details);
  if (!parsed.success) return [];
  return parsed.data.candidates.map((candidate) => ({
    id: candidate.id,
    name: candidate.name,
    startDate: candidate.startDate ?? null,
    endDate: candidate.endDate ?? null,
  }));
}

/**
 * The event the member picked, or null when the server should pick. Cleared on sign-out and when a
 * different account signs in (`EventPickerDialog`). Capture it before any wait for a queued write.
 */
export function selectedEventId(): string | null {
  return useEventScopeStore.getState().selectedEventId;
}

/** `path` with `eventId` added, or unchanged when `eventId` is null. */
export function withEventId(path: string, eventId: string | null | undefined): string {
  if (!eventId) return path;
  const separator = path.includes('?') ? '&' : '?';
  return `${path}${separator}eventId=${encodeURIComponent(eventId)}`;
}

/**
 * The host sends the bare message. PlayaOS itself appends the id ("Event not found: <id>"), so that
 * form is accepted too, as a defense. Longer messages ("Event not found in this organization") are
 * not this error.
 */
const eventNotFoundSchema = z.object({
  status: z.literal(404),
  code: z.literal('NOT_FOUND'),
  message: z.string().regex(/^Event not found(?::\s*\S+)?$/),
});

/** The server could not use the `?eventId=` sent (a stale or unpublished pick). */
export function isEventNotFound(error: unknown): boolean {
  return eventNotFoundSchema.safeParse(error).success;
}

/** The auth user signed in right now, or null. */
function currentAccount(): string | null {
  return useAuthStore.getState().session?.user?.id ?? null;
}

/**
 * Which event a scoped call sends. Neither kind is retried: a different event is a different call.
 *
 * - `write`: the pick when the call starts, so a changed event always needs the member to submit
 *   again.
 * - `pinned`: an event captured earlier. A read pins the event in its query key, so the rows it
 *   caches always belong to that key's event; a queued write pins the event the member acted on.
 */
export type EventScopeMode = { kind: 'write' } | { kind: 'pinned'; eventId: string | null };

/** What `runEventScoped` hands the call: the event to send, and the account the request is bound to. */
export interface EventScopedRequest {
  eventId: string | null;
  options: ApiRequestOptions;
}

/**
 * Runs a scoped member API call once. `call` must build its path from `request.eventId` and pass
 * `request.options`, which bind the request to the account that started it.
 *
 * - 404 "Event not found" for the event sent: that event is stale. It is dropped if it is still the
 *   pick (never an unrelated pick). The pick change re-keys scoped reads, which then refetch.
 * - 409 EVENT_REQUIRED: the candidates go to the picker, which keeps a pick among them.
 * - If a different account signed in meanwhile, the picker is left alone.
 *
 * The error is always rethrown.
 */
export async function runEventScoped<T>(
  call: (request: EventScopedRequest) => Promise<T>,
  mode: EventScopeMode,
): Promise<T> {
  const account = currentAccount();
  const options: ApiRequestOptions = account ? { expectedAuthUserId: account } : {};
  const sent = mode.kind === 'pinned' ? mode.eventId : selectedEventId();
  try {
    return await call({ eventId: sent, options });
  } catch (error) {
    if (account && currentAccount() === account) recover(error, sent, account);
    throw error;
  }
}

/** Apply a scope failure to the picker. */
function recover(error: unknown, sent: string | null, account: string): void {
  const store = useEventScopeStore.getState();
  if (sent && isEventNotFound(error)) {
    if (store.selectedEventId === sent) store.forgetSelection(account);
    return;
  }
  const candidates = eventRequiredCandidates(error);
  if (candidates && candidates.length > 0) store.offerCandidates(account, candidates);
}

/**
 * The event scoped reads use for the signed-in member: their pick, or null to let the server pick.
 * Scoped query keys include it, so a pick change selects different cache entries.
 */
export function useSelectedEventId(): string | null {
  return useEventScopeStore((state) => state.selectedEventId);
}
