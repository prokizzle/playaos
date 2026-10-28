import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { api } from '@/lib/api';
import { logger } from '@/lib/logger';
import { queryKeys } from '@/lib/query-keys';
import { useToastStore } from '@/stores/toast-store';

interface UploadResponse {
  avatarUrl: string;
}

async function pickImage(source: 'camera' | 'library'): Promise<string | null> {
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return null;
  }

  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync({
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.8,
        })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.8,
        });

  if (result.canceled || !result.assets[0]) return null;
  return result.assets[0].uri;
}

async function buildFormData(uri: string): Promise<FormData> {
  const filename = uri.split('/').pop() ?? 'photo.jpg';
  const ext = filename.split('.').pop()?.toLowerCase() ?? 'jpg';
  const mimeType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';

  const response = await fetch(uri);
  const blob = await response.blob();
  // On Android, fetching a local file URI often yields a Blob with an empty
  // `type`, which drops the multipart Content-Type and can make the backend
  // reject the upload. Re-wrap with the extension-derived mimeType to be safe.
  const typedBlob = new Blob([blob], { type: mimeType });

  const formData = new FormData();
  formData.append('photo', typedBlob, filename);
  return formData;
}

export function useUploadProfilePhoto() {
  const queryClient = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);

  return useMutation({
    mutationFn: async (source: 'camera' | 'library') => {
      const uri = await pickImage(source);
      if (!uri) return null;
      return api.upload<UploadResponse>('/api/member/profile/photo', () => buildFormData(uri));
    },
    onSuccess: (data) => {
      if (data) {
        queryClient.invalidateQueries({ queryKey: queryKeys.profileAll() });
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll() });
        showToast('success', 'Photo updated');
      }
    },
    onError: (error) => {
      logger.captureException(error, { context: 'profile-photo-upload' });
      showToast('error', 'Failed to upload photo. Please try again.');
    },
  });
}

export function useRemoveProfilePhoto() {
  const queryClient = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);

  return useMutation({
    mutationFn: () => api.delete<{ success: boolean }>('/api/member/profile/photo'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.profileAll() });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll() });
      showToast('success', 'Photo removed');
    },
    onError: (error) => {
      logger.captureException(error, { context: 'profile-photo-remove' });
      showToast('error', 'Failed to remove photo.');
    },
  });
}
