import { z } from 'zod';
import { apiBaseUrl, supabaseUrl } from '@/lib/supabase';
import { useAuthStore } from '@/stores/auth-store';

const ownerSchema = z.object({
  authUserId: z.string().min(1),
  apiBaseUrl: z.string().min(1),
  supabaseUrl: z.string().min(1),
});
export type OfflineMutationOwner = z.infer<typeof ownerSchema>;

export class OfflineReplayContextError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OfflineReplayContextError';
  }
}

/** Validate stored context without assigning an owner to older unbound work. */
export function readOfflineMutationOwner(value: unknown): OfflineMutationOwner {
  const parsed = ownerSchema.safeParse(value);
  if (
    !parsed.success ||
    parsed.data.apiBaseUrl !== apiBaseUrl ||
    parsed.data.supabaseUrl !== supabaseUrl
  ) {
    throw new OfflineReplayContextError(
      'This pending edit needs account or backend reconciliation before retrying.',
    );
  }
  return parsed.data;
}

/** Capture the identity visible when the action starts, before any network await. */
export function captureOfflineMutationOwner(): OfflineMutationOwner {
  return readOfflineMutationOwner({
    authUserId: useAuthStore.getState().session?.user.id,
    apiBaseUrl,
    supabaseUrl,
  });
}
