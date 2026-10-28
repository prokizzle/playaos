import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Capture Paper TextInput props so we can assert what the field displays.
const { capturedTextInputs } = vi.hoisted(() => ({
  capturedTextInputs: [] as Array<Record<string, unknown>>,
}));

vi.mock('react-native-paper', async () => {
  const actual = await vi.importActual<typeof import('react-native-paper')>('react-native-paper');
  return {
    ...actual,
    TextInput: Object.assign(
      (props: Record<string, unknown>) => {
        capturedTextInputs.push(props);
        return null;
      },
      { Icon: (props: Record<string, unknown>) => <span {...props} /> },
    ),
  };
});

import BirthdayField from '@/components/forms/BirthdayField';

const field = (): Record<string, unknown> => {
  const found = capturedTextInputs.at(-1);
  if (!found) throw new Error('No TextInput rendered');
  return found;
};

beforeEach(() => {
  capturedTextInputs.length = 0;
});

describe('BirthdayField', () => {
  it('renders a stored birthday in long form and blocks typing', () => {
    render(<BirthdayField value="1990-07-04" onChange={() => {}} />);
    expect(field().value).toBe('July 4, 1990');
    expect(field().editable).toBe(false);
  });

  it('shows a prompt rather than a date when unset', () => {
    render(<BirthdayField value="" onChange={() => {}} />);
    expect(field().value).toBe('');
    expect(field().placeholder).toBe('Tap to choose');
  });

  it('keeps the picker closed until the field is pressed', () => {
    render(<BirthdayField value="1990-07-04" onChange={() => {}} />);
    expect(screen.queryByTestId('date-picker')).toBeNull();
  });

  it('emits the selected date as YYYY-MM-DD', () => {
    const onChange = vi.fn();
    render(<BirthdayField value="1990-07-04" onChange={onChange} />);

    fireEvent.click(screen.getByRole('button'));
    fireEvent.click(screen.getByTestId('date-picker'));

    expect(onChange).toHaveBeenCalledWith('1990-07-04');
  });

  it('labels itself for screen readers with the current value', () => {
    render(<BirthdayField value="1990-07-04" onChange={() => {}} />);
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Birthday, July 4, 1990');
  });
});

describe('BirthdayField off iOS', () => {
  it('closes the modal picker once the date is set', () => {
    render(<BirthdayField value="1990-07-04" onChange={() => {}} />);

    fireEvent.click(screen.getByRole('button'));
    fireEvent.click(screen.getByTestId('date-picker'));

    expect(screen.queryByTestId('date-picker')).toBeNull();
  });

  it('leaves touch handling to the surrounding pressable', () => {
    render(<BirthdayField value="1990-07-04" onChange={() => {}} />);
    // The TextInput is pointerEvents="none", so an icon press handler is dead code.
    expect(field().pointerEvents).toBe('none');
    const icon = field().right as { props: Record<string, unknown> };
    expect(icon.props.onPress).toBeUndefined();
  });
});
