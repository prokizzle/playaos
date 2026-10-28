import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Capture props passed to Paper's TextInput so we can drive onChangeText.
const capturedTextInputs: Array<Record<string, unknown>> = [];

vi.mock('react-native-paper', async () => {
  const actual = await vi.importActual<typeof import('react-native-paper')>(
    'react-native-paper',
  );
  return {
    ...actual,
    TextInput: Object.assign(
      (props: Record<string, unknown>) => {
        capturedTextInputs.push(props);
        return null;
      },
      {
        Icon: (props: Record<string, unknown>) => <span {...props} />,
      },
    ),
  };
});

import StepStory from '@/components/applicant/application/step-story';

const findInput = (label: string): Record<string, unknown> => {
  const found = capturedTextInputs.find((p) => p.label === label);
  if (!found) throw new Error(`No TextInput with label "${label}" rendered`);
  return found;
};

beforeEach(() => {
  capturedTextInputs.length = 0;
});

describe('StepStory', () => {
  it('renders title, subtitle, helper, and 0/50 counter', () => {
    render(<StepStory aboutYourself="" onChange={() => {}} />);
    expect(screen.getByText(/tell us your story/i)).toBeTruthy();
    expect(screen.getByText(/why do you want to be part/i)).toBeTruthy();
    expect(screen.getByText(/no pressure/i)).toBeTruthy();
    expect(screen.getByText(/0 \/ 50 characters/)).toBeTruthy();
  });

  it('renders multiline "Your story" input with current value', () => {
    render(<StepStory aboutYourself="My draft" onChange={() => {}} />);
    const input = findInput('Your story');
    expect(input.value).toBe('My draft');
    expect(input.multiline).toBe(true);
    expect(input.numberOfLines).toBe(8);
    expect(input.placeholder).toBe('Share what excites you about the camp...');
    expect(input.textAlignVertical).toBe('top');
  });

  it('shows ✓ once trimmed length reaches 50 characters', () => {
    render(<StepStory aboutYourself={'a'.repeat(50)} onChange={() => {}} />);
    expect(screen.getByText(/50 \/ 50 characters ✓/)).toBeTruthy();
  });

  it('counts trimmed length, ignoring surrounding whitespace', () => {
    render(
      <StepStory aboutYourself={`   ${'a'.repeat(50)}   `} onChange={() => {}} />,
    );
    expect(screen.getByText(/50 \/ 50 characters ✓/)).toBeTruthy();
  });

  it('does not show ✓ when under 50 characters', () => {
    render(<StepStory aboutYourself={'a'.repeat(49)} onChange={() => {}} />);
    expect(screen.getByText(/49 \/ 50 characters/)).toBeTruthy();
    expect(screen.queryByText(/✓/)).toBeNull();
  });

  it('routes onChangeText through onChange with the aboutYourself field key', () => {
    const onChange = vi.fn();
    render(<StepStory aboutYourself="" onChange={onChange} />);
    (findInput('Your story').onChangeText as (v: string) => void)('hi');
    expect(onChange).toHaveBeenCalledWith('aboutYourself', 'hi');
  });
});
