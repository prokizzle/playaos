import { z } from 'zod';
import { eventRequiredCandidates, isEventNotFound } from '@/lib/event-scope';

/**
 * What the member sees in Pending changes when a saved edit cannot be replayed (playa-0i3qp.11.4.7).
 * An entry that stops is kept, and the edits saved after it wait behind it so they cannot be
 * overwritten by it later. So each notice says plainly what to do next.
 */

const readOnlySchema = z.object({ status: z.literal(403), code: z.literal('EVENT_READ_ONLY') });

export const REPLAY_NOTICE = {
  eventRequired:
    'Your camp now has more than one event this year, and this change was saved before the app knew which one. Open the screen, pick the event, make the change again, then remove this entry.',
  eventReadOnly:
    'The event this change was for is archived, so it can no longer be saved. Remove this entry; make the change again under a current event if you still need it.',
  eventNotFound:
    'The event this change was for is no longer available. Open the screen, pick an event, make the change again, then remove this entry.',
  noYear:
    'This change was saved by an older version of the app without its camp year, so it cannot be applied safely. Make the change again on its screen, then remove this entry.',
} as const;

const NOTICES: ReadonlySet<string> = new Set(Object.values(REPLAY_NOTICE));

/**
 * The notice for a replay that stopped, or null. Only the copy above is shown: other context errors
 * (an entry owned by another account or backend) leave the stored entry exactly as it was.
 */
export function replayNotice(error: unknown): string | null {
  if (eventRequiredCandidates(error) !== null) return REPLAY_NOTICE.eventRequired;
  if (readOnlySchema.safeParse(error).success) return REPLAY_NOTICE.eventReadOnly;
  if (isEventNotFound(error)) return REPLAY_NOTICE.eventNotFound;
  const isContextError = error instanceof Error && error.name === 'OfflineReplayContextError';
  return isContextError && NOTICES.has(error.message) ? error.message : null;
}
