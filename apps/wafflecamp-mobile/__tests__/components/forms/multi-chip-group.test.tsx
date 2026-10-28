import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// Capture Chip props so we can invoke onPress directly. The Paper Chip mock
// passes `onPress` (a React Native prop) to a non-DOM element, so jsdom click
// events do not propagate. Capturing props mirrors chip-group.test.tsx.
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

import MultiChipGroup from '@/components/forms/MultiChipGroup';

describe('MultiChipGroup', () => {
  const skills = ['Carpentry', 'Cooking', 'Welding'];

  it('renders all options', () => {
    capturedChips.length = 0;
    render(<MultiChipGroup options={skills} value={[]} onChange={() => {}} />);
    expect(screen.getByText('Carpentry')).toBeTruthy();
    expect(screen.getByText('Cooking')).toBeTruthy();
    expect(screen.getByText('Welding')).toBeTruthy();
  });

  it('adds selection on tap', () => {
    capturedChips.length = 0;
    const onChange = vi.fn();
    render(
      <MultiChipGroup options={skills} value={['Carpentry']} onChange={onChange} />,
    );
    const chipCooking = capturedChips.find((c) => c.children === 'Cooking');
    expect(chipCooking).toBeDefined();
    (chipCooking?.onPress as () => void)();
    expect(onChange).toHaveBeenCalledWith(['Carpentry', 'Cooking']);
  });

  it('removes selection on tap when already selected', () => {
    capturedChips.length = 0;
    const onChange = vi.fn();
    render(
      <MultiChipGroup
        options={skills}
        value={['Carpentry', 'Cooking']}
        onChange={onChange}
      />,
    );
    const chipCarpentry = capturedChips.find((c) => c.children === 'Carpentry');
    expect(chipCarpentry).toBeDefined();
    expect(chipCarpentry?.selected).toBe(true);
    (chipCarpentry?.onPress as () => void)();
    expect(onChange).toHaveBeenCalledWith(['Cooking']);
  });

  it('serializes value[] to comma-joined string', () => {
    expect(MultiChipGroup.serialize(['Carpentry', 'Cooking'])).toBe('Carpentry,Cooking');
    expect(MultiChipGroup.serialize([])).toBe('');
  });

  it('parses comma-joined string', () => {
    expect(MultiChipGroup.parse('Carpentry,Cooking')).toEqual(['Carpentry', 'Cooking']);
    expect(MultiChipGroup.parse('')).toEqual([]);
    expect(MultiChipGroup.parse(undefined)).toEqual([]);
  });
});
