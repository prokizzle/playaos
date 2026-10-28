import { api } from '@/lib/api';
import { captureOfflineMutationOwner } from '@/lib/offline/mutation-context';
import { enqueueOfflineMutation } from '@/lib/offline/mutation-queue';
import { getIsOnline } from '@/lib/offline/network';
import type {
  CreateShelterRequest,
  CreateShelterResponse,
  GenerateNameRequest,
  GenerateNameResponse,
} from '@/types/shelter';

export function createShelter(data: CreateShelterRequest): Promise<CreateShelterResponse> {
  return api.post<CreateShelterResponse>('/api/member/shelter', data);
}

export function joinShelter(shelterId: string): Promise<{ success: boolean }> {
  return api.post<{ success: boolean }>('/api/member/shelter/join', { shelterId });
}

export function leaveShelter(assignmentId: string): Promise<{ success: boolean }> {
  return api.post<{ success: boolean }>('/api/member/shelter/leave', { assignmentId });
}

export async function removeShelter(shelterId: string): Promise<void> {
  await api.delete('/api/member/shelter', { shelterId });
}

export function inviteToShelter(
  shelterId: string,
  inviteeUserId: string,
): Promise<{ success: boolean }> {
  return api.post<{ success: boolean }>('/api/member/shelter/invite', {
    shelterId,
    inviteeUserId,
  });
}

export async function respondToInvite(
  assignmentId: string,
  accept: boolean,
): Promise<{ success: boolean; queued: boolean }> {
  const owner = captureOfflineMutationOwner();
  const isOnline = await getIsOnline();
  if (!isOnline) {
    enqueueOfflineMutation(
      { kind: 'shelter-invite-response-v1', payload: { assignmentId, accept } },
      owner,
    );
    return { success: true, queued: true };
  }
  const result = await api.post<{ success: boolean }>(
    '/api/member/shelter/respond',
    {
      assignmentId,
      accept,
    },
    { expectedAuthUserId: owner.authUserId },
  );
  return { ...result, queued: false };
}

export function generateShelterName(data: GenerateNameRequest): Promise<GenerateNameResponse> {
  return api.post<GenerateNameResponse>('/api/member/shelter/generate-name', data);
}
