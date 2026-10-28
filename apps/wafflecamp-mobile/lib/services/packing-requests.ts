import { z } from 'zod';
import { api } from '@/lib/api';
import { apiBaseUrl, supabase } from '@/lib/supabase';
import type { PackingSnapshot, PackingWriteContext } from '@/types/packing';

const contextSchema = z.object({
  profileId: z.string().min(1),
  backend: z.enum(['legacy', 'playaos']),
  year: z.number().int(),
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

export async function fetchPacking(): Promise<PackingSnapshot> {
  const response = listSchema.parse(await api.get<unknown>('/api/member/packing'));
  if (response.writeContext && response.writeContext.year !== response.year) {
    throw new Error('Packing year does not match its save context.');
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
  writeContext: PackingWriteContext;
  itemId: string;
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
  if (!authUserId || !list.items.some((item) => item.id === itemId)) {
    throw new Error('Refresh your packing list before saving this item.');
  }
  return { authUserId, apiBaseUrl, writeContext: requirePackingContext(list), itemId, status };
}

export async function executePackingApiWrite(
  write: PackingApiWrite,
  isCurrent: () => boolean = () => true,
): Promise<void> {
  const context = contextSchema.parse(write.writeContext);
  if (write.apiBaseUrl !== apiBaseUrl || !write.authUserId || !write.itemId) {
    throw new Error('Packing save target changed. Your pending edit has been retained.');
  }
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || session?.user.id !== write.authUserId) {
    throw new Error('Sign in to the account that created this packing edit before retrying.');
  }
  if (!isCurrent()) throw new Error('Packing replay was cancelled.');
  const current = await fetchPacking();
  if (
    !current.writeContext ||
    current.writeContext.profileId !== context.profileId ||
    current.writeContext.backend !== context.backend ||
    current.writeContext.year !== context.year
  ) {
    throw new Error('Packing save target changed. Your pending edit has been retained.');
  }
  if (!isCurrent()) throw new Error('Packing replay was cancelled.');
  await api.patch(`/api/member/packing/${encodeURIComponent(write.itemId)}`, {
    status: write.status,
    isCustom: false,
    writeContext: context,
  });
}
