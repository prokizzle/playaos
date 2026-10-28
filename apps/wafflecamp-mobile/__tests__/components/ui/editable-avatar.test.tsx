import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/react';

vi.mock('@/components/ui/icon-symbol', () => ({
  IconSymbol: () => null,
}));

const uploadMutate = vi.fn();
const removeMutate = vi.fn();

vi.mock('@/hooks/use-profile-photo', () => ({
  useUploadProfilePhoto: () => ({ mutate: uploadMutate, isPending: false }),
  useRemoveProfilePhoto: () => ({ mutate: removeMutate, isPending: false }),
}));

const { showActionSheetWithOptions } = vi.hoisted(() => ({
  showActionSheetWithOptions: vi.fn(),
}));

vi.mock('react-native', async () => {
  const RN = await vi.importActual<typeof import('react-native')>('react-native');
  return {
    ...RN,
    ActionSheetIOS: {
      showActionSheetWithOptions,
    },
  };
});

import { Platform, Alert, ActionSheetIOS } from 'react-native';
import { EditableAvatar } from '@/components/ui/editable-avatar';

describe('EditableAvatar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Platform, 'OS', 'get').mockReturnValue('ios');
  });

  it('renders when imageUrl is set', () => {
    const { getByLabelText } = render(
      <EditableAvatar name="Jane Doe" imageUrl="https://example.com/p.jpg" />,
    );
    expect(getByLabelText('Change profile photo')).toBeTruthy();
  });

  it('renders when no image', () => {
    const { getByLabelText } = render(<EditableAvatar name="Jane Doe" />);
    expect(getByLabelText('Change profile photo')).toBeTruthy();
  });

  it('on iOS invokes ActionSheet and uploads from library when index 1', () => {
    vi.spyOn(Platform, 'OS', 'get').mockReturnValue('ios');
    showActionSheetWithOptions.mockImplementationOnce((_opts: unknown, cb: (i: number) => void) => {
      cb(1);
    });

    const { getByLabelText } = render(<EditableAvatar name="Jane" />);
    fireEvent.click(getByLabelText('Change profile photo'));

    expect(ActionSheetIOS.showActionSheetWithOptions).toHaveBeenCalled();
    expect(uploadMutate).toHaveBeenCalledWith('library');
  });

  it('uses Alert.alert on Android', () => {
    vi.spyOn(Platform, 'OS', 'get').mockReturnValue('android');
    const alertSpy = vi.spyOn(Alert, 'alert').mockImplementation(() => {});

    const { getByLabelText } = render(<EditableAvatar name="Jane" />);
    fireEvent.click(getByLabelText('Change profile photo'));

    expect(alertSpy).toHaveBeenCalledWith('Change Profile Photo', undefined, expect.any(Array));
  });
});
