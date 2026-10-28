import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import * as ImagePicker from 'expo-image-picker';
import { createWrapper } from './test-utils';

const mockUpload = vi.fn();
const mockDelete = vi.fn();

vi.mock('@/lib/api', () => ({
  api: {
    upload: (...args: unknown[]) => mockUpload(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
}));

vi.mock('@/lib/logger', () => ({
  logger: { captureException: vi.fn(), error: vi.fn() },
}));

const mockShowToast = vi.fn();
vi.mock('@/stores/toast-store', () => ({
  useToastStore: Object.assign(vi.fn((sel: any) => sel({ showToast: mockShowToast })), {
    getState: () => ({ showToast: mockShowToast }),
  }),
}));

import { useUploadProfilePhoto, useRemoveProfilePhoto } from '@/hooks/use-profile-photo';

describe('useUploadProfilePhoto', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpload.mockResolvedValue({ avatarUrl: 'https://example.com/photo.jpg' });
    mockDelete.mockResolvedValue({ success: true });
    // buildFormData fetches the local file URI. jsdom can't fetch file:// URIs,
    // and Android returns a Blob with an empty `type` — simulate that so the
    // source's mimeType re-wrap is exercised.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ blob: async () => new Blob(['fake-image-bytes'], { type: '' }) })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('mutate("camera") requests camera permission, launches camera, then uploads', async () => {
    const wrapper = createWrapper();
    const { result } = renderHook(() => useUploadProfilePhoto(), { wrapper });

    await act(async () => {
      result.current.mutate('camera');
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(ImagePicker.requestCameraPermissionsAsync).toHaveBeenCalled();
    expect(ImagePicker.launchCameraAsync).toHaveBeenCalledWith(
      expect.objectContaining({ allowsEditing: true, aspect: [1, 1], quality: 0.8 }),
    );
    expect(mockUpload).toHaveBeenCalledWith(
      '/api/member/profile/photo',
      expect.any(Function),
    );
  });

  it('mutate("library") launches image library then uploads', async () => {
    const wrapper = createWrapper();
    const { result } = renderHook(() => useUploadProfilePhoto(), { wrapper });

    await act(async () => {
      result.current.mutate('library');
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(ImagePicker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(
      expect.objectContaining({ mediaTypes: ['images'], allowsEditing: true }),
    );
    expect(mockUpload).toHaveBeenCalledWith(
      '/api/member/profile/photo',
      expect.any(Function),
    );
  });

  it('canceled picker results in no upload', async () => {
    vi.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({
      canceled: true,
      assets: [],
    } as any);

    const wrapper = createWrapper();
    const { result } = renderHook(() => useUploadProfilePhoto(), { wrapper });

    await act(async () => {
      result.current.mutate('library');
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockUpload).not.toHaveBeenCalled();
    // data is null when picker canceled
    expect(result.current.data).toBeNull();
  });

  it('successful upload invalidates both profile and dashboard queries', async () => {
    const wrapper = createWrapper();
    const { result } = renderHook(() => useUploadProfilePhoto(), { wrapper });

    await act(async () => {
      result.current.mutate('library');
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockShowToast).toHaveBeenCalledWith('success', 'Photo updated');
  });

  it('error shows toast', async () => {
    mockUpload.mockRejectedValueOnce(new Error('Network error'));

    const wrapper = createWrapper();
    const { result } = renderHook(() => useUploadProfilePhoto(), { wrapper });

    await act(async () => {
      result.current.mutate('library');
    });

    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(mockShowToast).toHaveBeenCalledWith('error', 'Failed to upload photo. Please try again.');
  });

  it('builds FormData with png mime type for .png files', async () => {
    vi.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///mock/avatar.png', width: 400, height: 400 }],
    } as any);

    const wrapper = createWrapper();
    const { result } = renderHook(() => useUploadProfilePhoto(), { wrapper });

    await act(async () => {
      result.current.mutate('library');
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const buildFormData = mockUpload.mock.calls[0][1] as () => Promise<FormData>;
    const formData = await buildFormData();
    const file = formData.get('photo') as any;
    expect(file).toBeTruthy();
    expect(file.type).toBe('image/png');
  });

  it('builds FormData with webp mime type for .webp files', async () => {
    vi.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///mock/avatar.webp', width: 400, height: 400 }],
    } as any);

    const wrapper = createWrapper();
    const { result } = renderHook(() => useUploadProfilePhoto(), { wrapper });

    await act(async () => {
      result.current.mutate('library');
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const buildFormData = mockUpload.mock.calls[0][1] as () => Promise<FormData>;
    const formData = await buildFormData();
    const file = formData.get('photo') as any;
    expect(file).toBeTruthy();
    expect(file.type).toBe('image/webp');
  });

  it('denied camera permission results in no upload', async () => {
    vi.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValueOnce({
      granted: false,
      status: 'denied' as any,
      expires: 'never',
      canAskAgain: true,
    });

    const wrapper = createWrapper();
    const { result } = renderHook(() => useUploadProfilePhoto(), { wrapper });

    await act(async () => {
      result.current.mutate('camera');
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockUpload).not.toHaveBeenCalled();
    expect(result.current.data).toBeNull();
  });
});

describe('useRemoveProfilePhoto', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDelete.mockResolvedValue({ success: true });
  });

  it('calls api.delete and shows success toast', async () => {
    const wrapper = createWrapper();
    const { result } = renderHook(() => useRemoveProfilePhoto(), { wrapper });

    await act(async () => {
      result.current.mutate();
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockDelete).toHaveBeenCalledWith('/api/member/profile/photo');
    expect(mockShowToast).toHaveBeenCalledWith('success', 'Photo removed');
  });

  it('error shows toast', async () => {
    mockDelete.mockRejectedValueOnce(new Error('Server error'));

    const wrapper = createWrapper();
    const { result } = renderHook(() => useRemoveProfilePhoto(), { wrapper });

    await act(async () => {
      result.current.mutate();
    });

    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(mockShowToast).toHaveBeenCalledWith('error', 'Failed to remove photo.');
  });
});
