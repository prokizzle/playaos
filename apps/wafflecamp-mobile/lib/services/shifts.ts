import { captureOfflineMutationOwner } from '@/lib/offline/mutation-context';
import { enqueueOfflineMutation } from '@/lib/offline/mutation-queue';
import { getIsOnline } from '@/lib/offline/network';
import { executeCancelShift, executeSignUpForShift } from '@/lib/services/shift-requests';

export { executeCancelShift, executeSignUpForShift } from '@/lib/services/shift-requests';

export type ShiftMutationResult = { queued: boolean };

export async function signUpForShift(shiftId: string): Promise<ShiftMutationResult> {
  const owner = captureOfflineMutationOwner();
  const isOnline = await getIsOnline();
  if (!isOnline) {
    enqueueOfflineMutation({ kind: 'shift-signup-v1', payload: { shiftId } }, owner);
    return { queued: true };
  }
  await executeSignUpForShift(shiftId, { expectedAuthUserId: owner.authUserId });
  return { queued: false };
}

export async function cancelShift(signupId: string): Promise<ShiftMutationResult> {
  const owner = captureOfflineMutationOwner();
  const isOnline = await getIsOnline();
  if (!isOnline) {
    enqueueOfflineMutation({ kind: 'shift-cancel-v1', payload: { signupId } }, owner);
    return { queued: true };
  }
  await executeCancelShift(signupId, { expectedAuthUserId: owner.authUserId });
  return { queued: false };
}
