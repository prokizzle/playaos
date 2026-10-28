import { vi } from 'vitest';

export const requestCameraPermissionsAsync = vi.fn().mockResolvedValue({ granted: true });
export const requestMediaLibraryPermissionsAsync = vi.fn().mockResolvedValue({ granted: true });

export const launchCameraAsync = vi.fn().mockResolvedValue({
  canceled: false,
  assets: [{ uri: 'file:///mock/photo.jpg', width: 400, height: 400 }],
});

export const launchImageLibraryAsync = vi.fn().mockResolvedValue({
  canceled: false,
  assets: [{ uri: 'file:///mock/photo.jpg', width: 400, height: 400 }],
});
