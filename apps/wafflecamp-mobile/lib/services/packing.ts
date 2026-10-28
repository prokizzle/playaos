import { api } from '@/lib/api';
import { enqueueOfflineMutation } from '@/lib/offline/mutation-queue';
import { getIsOnline } from '@/lib/offline/network';
import { executePackingApiWrite, type PackingApiWrite } from '@/lib/services/packing-requests';
import type { PackingWriteContext } from '@/types/packing';

export type PackingMutationResult = { queued: boolean };

export async function updatePackingStatus(write: PackingApiWrite): Promise<PackingMutationResult> {
  if (!(await getIsOnline())) {
    enqueueOfflineMutation({ kind: 'packing-api-v1', payload: write });
    return { queued: true };
  }
  await executePackingApiWrite(write);
  return { queued: false };
}

export async function addCustomPackingItem(
  name: string,
  categoryId: string,
  writeContext: PackingWriteContext,
): Promise<void> {
  await api.post('/api/member/packing', { name, categoryId, writeContext });
}

export async function removeCustomPackingItem(
  id: string,
  writeContext: PackingWriteContext,
): Promise<void> {
  await api.delete(`/api/member/packing/${encodeURIComponent(id)}`, { writeContext });
}

export async function setCustomPackingStatus(
  id: string,
  status: string,
  writeContext: PackingWriteContext,
): Promise<void> {
  await api.patch(`/api/member/packing/${encodeURIComponent(id)}`, {
    status,
    isCustom: true,
    writeContext,
  });
}
