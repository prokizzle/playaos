import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// iOS renders the spinner inline rather than as a dismissible dialog, so the
// close behaviour differs from every other platform and needs its own module
// registry with Platform.OS pinned.
vi.mock('react-native', async () => {
  const actual = await vi.importActual<typeof import('react-native')>('react-native');
  return { ...actual, Platform: { ...actual.Platform, OS: 'ios' } };
});

vi.mock('react-native-paper', async () => {
  const actual = await vi.importActual<typeof import('react-native-paper')>('react-native-paper');
  const { Pressable } = await vi.importActual<typeof import('react-native')>('react-native');
  return {
    ...actual,
    // The shared Paper mock renders a bare <Button> element, which never picks
    // up testID. Route it through Pressable so the DOM carries data-testid.
    Button: ({ children, ...props }: Record<string, unknown>) => (
      <Pressable {...props}>{children as React.ReactNode}</Pressable>
    ),
    TextInput: Object.assign(() => null, {
      Icon: (props: Record<string, unknown>) => <span {...props} />,
    }),
  };
});

import BirthdayField from '@/components/forms/BirthdayField';

const openPicker = () => fireEvent.click(screen.getAllByRole('button')[0]);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('BirthdayField on iOS', () => {
  it('keeps the inline picker open while the user scrolls the spinner', () => {
    render(<BirthdayField value="1990-07-04" onChange={() => {}} />);

    openPicker();
    fireEvent.click(screen.getByTestId('date-picker'));

    expect(screen.queryByTestId('date-picker')).not.toBeNull();
  });

  it('closes the inline picker when the user confirms with Done', () => {
    render(<BirthdayField value="1990-07-04" onChange={() => {}} />);

    openPicker();
    fireEvent.click(screen.getByTestId('birthday-picker-done'));

    expect(screen.queryByTestId('date-picker')).toBeNull();
  });

  it('offers no Done affordance until the picker is open', () => {
    render(<BirthdayField value="1990-07-04" onChange={() => {}} />);
    expect(screen.queryByTestId('birthday-picker-done')).toBeNull();
  });

  it('still emits the scrolled date as YYYY-MM-DD', () => {
    const onChange = vi.fn();
    render(<BirthdayField value="1990-07-04" onChange={onChange} />);

    openPicker();
    fireEvent.click(screen.getByTestId('date-picker'));

    expect(onChange).toHaveBeenCalledWith('1990-07-04');
  });
});
