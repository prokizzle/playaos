import { z } from 'zod';
import { api } from '@/lib/api';
import { runEventScoped, withEventId } from '@/lib/event-scope';
import { OfflineReplayContextError } from '@/lib/offline/mutation-context';
import { apiBaseUrl, supabase } from '@/lib/supabase';
import type { PackingSnapshot, PackingWriteContext } from '@/types/packing';

const contextSchema = z.object({
  profileId: z.string().min(1),
  backend: z.enum(['legacy', 'playaos']),
  year: z.number().int(),
  eventId: z.string().min(1).optional(),
  writeVersion: z.literal(1),
});
const listSchema = z.object({
  year: z.number().int(),
  writeContext: contextSchema.optional(),
  categories: z.array(z.object({ id: z.string(), name: z.string(), sortOrder: z.number() })),
  items: z.array(
    z.object({
      id: z.string().min(1),
      categoryId: z.string(),
      name: z.string(),
      priority: z.string().nullable(),
      notes: z.string().nullish(),
      sortOrder: z.number(),
      status: z.string(),
      memberNotes: z.string().nullish(),
      isCustom: z.boolean(),
    }),
  ),
});

/**
 * The packing list for `eventId` (null: the server picks, ADR-132). The event is pinned, never
 * read from the picker here: a query passes its key's event, a replay the event it was saved for.
 * A 409 EVENT_REQUIRED or a stale event reaches the picker through `runEventScoped`.
 */
export async function fetchPacking(eventId: string | null = null): Promise<PackingSnapshot> {
  const raw = await runEventScoped(
    ({ eventId: sent, options }) =>
      api.get<unknown>(withEventId('/api/member/packing', sent), options),
    { kind: 'pinned', eventId },
  );
  const response = listSchema.parse(raw);
  if (response.writeContext && response.writeContext.year !== response.year) {
    throw new Error('Packing year does not match its save context.');
  }
  // A missing context (an older host's annual list) counts as no event: accepted only unscoped.
  if ((response.writeContext?.eventId ?? null) !== eventId) {
    throw new Error('Packing list does not match the event it was read for.');
  }
  return {
    categories: response.categories,
    items: response.items
      .filter((item) => !item.isCustom)
      .map((item) => ({
        ...item,
        priority: item.priority ?? 'na',
        notes: item.notes ?? undefined,
      })),
    memberStatuses: Object.fromEntries(
      response.items
        .filter((item) => !item.isCustom)
        .map((item) => [
          item.id,
          {
            itemId: item.id,
            status: item.status,
            memberNotes: item.memberNotes ?? undefined,
          },
        ]),
    ),
    customItems: response.items
      .filter((item) => item.isCustom)
      .map((item) => ({
        id: item.id,
        name: item.name,
        status: item.status,
        year: response.year,
      })),
    year: response.year,
    writeContext: response.writeContext,
    apiBaseUrl,
  };
}

export interface PackingApiWrite {
  authUserId: string;
  apiBaseUrl: string;
  /** Carries the event the list was read for; replay sends that event, not today's pick. */
  writeContext: PackingWriteContext;
  itemId: string;
  /** Shown in the pending-changes dialog; absent on older entries. */
  itemName?: string;
  status: string;
}

export function requirePackingContext(list: PackingSnapshot): PackingWriteContext {
  if (list.apiBaseUrl !== apiBaseUrl || !list.writeContext) {
    throw new Error('Refresh your packing list while online before saving.');
  }
  return contextSchema.parse(list.writeContext);
}

export function createPackingApiWrite(
  authUserId: string,
  list: PackingSnapshot,
  itemId: string,
  status: string,
): PackingApiWrite {
  const item = list.items.find((candidate) => candidate.id === itemId);
  if (!authUserId || !item) {
    throw new Error('Refresh your packing list before saving this item.');
  }
  return {
    authUserId,
    apiBaseUrl,
    writeContext: requirePackingContext(list),
    itemId,
    itemName: item.name,
    status,
  };
}

export async function executePackingApiWrite(
  write: PackingApiWrite,
  isCurrent: () => boolean = () => true,
): Promise<void> {
  const context = contextSchema.parse(write.writeContext);
  if (write.apiBaseUrl !== apiBaseUrl || !write.authUserId || !write.itemId) {
    throw new OfflineReplayContextError(
      'Packing save target changed. Your pending edit has been retained.',
    );
  }
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || session?.user.id !== write.authUserId) {
    throw new OfflineReplayContextError(
      'Sign in to the account that created this packing edit before retrying.',
    );
  }
  if (!isCurrent()) throw new Error('Packing replay was cancelled.');
  // The event the edit was saved for. An entry from before events has none: the server then
  // picks, and a 409 EVENT_REQUIRED keeps the entry for the member to resolve.
  const current = await fetchPacking(context.eventId ?? null);
  if (
    !current.writeContext ||
    current.writeContext.profileId !== context.profileId ||
    current.writeContext.backend !== context.backend ||
    current.writeContext.year !== context.year ||
    current.writeContext.eventId !== context.eventId
  ) {
    throw new OfflineReplayContextError(
      'Packing save target changed. Your pending edit has been retained.',
    );
  }
  if (!isCurrent()) throw new Error('Packing replay was cancelled.');
  await api.patch(`/api/member/packing/${encodeURIComponent(write.itemId)}`, {
    status: write.status,
    isCustom: false,
    writeContext: context,
  });
}
