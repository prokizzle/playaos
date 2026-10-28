import { api } from '@/lib/api';
import { captureOfflineMutationOwner } from '@/lib/offline/mutation-context';
import { enqueueOfflineMutation } from '@/lib/offline/mutation-queue';
import { getIsOnline } from '@/lib/offline/network';
import type { RequestBikeRentalResponse } from '@/types/bike';

export type BikeMutationResult = { queued: boolean };

export async function requestBikeRental(bikeTypeId: string): Promise<BikeMutationResult> {
  const owner = captureOfflineMutationOwner();
  const isOnline = await getIsOnline();
  if (!isOnline) {
    enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId } }, owner);
    return { queued: true };
  }
  await api.post<RequestBikeRentalResponse>(
    '/api/member/bikes',
    { bikeTypeId },
    { expectedAuthUserId: owner.authUserId },
  );
  return { queued: false };
}
