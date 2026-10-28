import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// Capture Chip props so we can invoke onPress directly. The Paper Chip mock
// passes `onPress` (a React Native prop) to a non-DOM element, so jsdom click
// events do not propagate. Capturing props mirrors form-text-input.test.tsx.
const capturedChips: Array<Record<string, unknown>> = [];

vi.mock('react-native-paper', async () => {
  const actual = await vi.importActual<typeof import('react-native-paper')>(
    'react-native-paper',
  );
  return {
    ...actual,
    Chip: (props: Record<string, unknown>) => {
      capturedChips.push(props);
      return <span>{props.children as React.ReactNode}</span>;
    },
  };
});

import ChipGroup from '@/components/forms/ChipGroup';

describe('ChipGroup', () => {
  const options = [
    { value: 'a', label: 'Option A' },
    { value: 'b', label: 'Option B' },
  ];

  it('renders all options', () => {
    capturedChips.length = 0;
    render(<ChipGroup options={options} value="" onChange={() => {}} />);
    expect(screen.getByText('Option A')).toBeTruthy();
    expect(screen.getByText('Option B')).toBeTruthy();
  });

  it('calls onChange with selected value', () => {
    capturedChips.length = 0;
    const onChange = vi.fn();
    render(<ChipGroup options={options} value="" onChange={onChange} />);
    const chipA = capturedChips.find((c) => c.children === 'Option A');
    expect(chipA).toBeDefined();
    (chipA?.onPress as () => void)();
    expect(onChange).toHaveBeenCalledWith('a');
  });

  it('marks the matching value as selected (case-insensitive)', () => {
    capturedChips.length = 0;
    render(<ChipGroup options={options} value="A" onChange={() => {}} />);
    const chipA = capturedChips.find((c) => c.children === 'Option A');
    const chipB = capturedChips.find((c) => c.children === 'Option B');
    expect(chipA?.selected).toBe(true);
    expect(chipB?.selected).toBe(false);
  });
});
