import type { OfflineMutation } from '@/lib/offline/mutation-queue';

/**
 * What Pending changes shows about each kept entry (playa-0i3qp.11.4.7). Type-only imports, so the
 * dialog can render without loading the API client.
 */

/** `arrivalDate` → `arrival date`. */
function fieldLabel(field: string): string {
  return field.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}

/**
 * Which item or fields an entry changes, so the member knows what to make again. Stored entries
 * are read back without validation, so an older or damaged one gives null, never a crash.
 */
export function pendingEntryDetail(entry: OfflineMutation): string | null {
  const payload: unknown = entry.payload;
  if (typeof payload !== 'object' || payload === null) return null;
  const record = payload as Record<string, unknown>;
  if (entry.kind === 'packing-api-v1' || entry.kind === 'packing-status') {
    const name =
      typeof record.itemName === 'string' ? record.itemName : `Item ${String(record.itemId)}`;
    return typeof record.status === 'string' ? `${name}: ${record.status}` : name;
  }
  if (entry.kind === 'profile-api-v1' || entry.kind === 'profile-update') {
    const changed = entry.kind === 'profile-api-v1' ? record.patch : record.data;
    if (typeof changed !== 'object' || changed === null) return null;
    const fields = Object.keys(changed);
    return fields.length > 0 ? `Changes ${fields.map(fieldLabel).join(', ')}` : null;
  }
  return null;
}

/** Shown under the first entry with a notice: the edits after it are held, not lost. */
export const HELD_BEHIND_NOTICE =
  'Changes saved after this one wait until it is removed, so they cannot be overwritten by it.';
