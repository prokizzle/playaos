import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Capture props passed to Paper's Chip so we can drive onPress in jsdom.
const capturedChips: Array<Record<string, unknown>> = [];

vi.mock('react-native-paper', async () => {
  const actual = await vi.importActual<typeof import('react-native-paper')>(
    'react-native-paper',
  );
  return {
    ...actual,
    Chip: (props: Record<string, unknown>) => {
      capturedChips.push(props);
      return <span data-testid="chip">{props.children as React.ReactNode}</span>;
    },
  };
});

import StepBackground from '@/components/applicant/application/step-background';

const findChip = (label: string): Record<string, unknown> => {
  const found = capturedChips.find((p) => p.children === label);
  if (!found) throw new Error(`No Chip with label "${label}" rendered`);
  return found;
};

beforeEach(() => {
  capturedChips.length = 0;
});

describe('StepBackground', () => {
  it('renders both questions', () => {
    render(<StepBackground howHeard="" burningManBefore="" onChange={() => {}} />);
    expect(screen.getByText(/how did you hear/i)).toBeTruthy();
    expect(screen.getByText(/burning man before/i)).toBeTruthy();
  });

  it('renders Yes and No options for the Burning Man question', () => {
    render(<StepBackground howHeard="" burningManBefore="" onChange={() => {}} />);
    expect(findChip('Yes')).toBeTruthy();
    expect(findChip('No')).toBeTruthy();
  });

  it('renders all HOW_HEARD options', () => {
    render(<StepBackground howHeard="" burningManBefore="" onChange={() => {}} />);
    expect(findChip('Friend or camp member')).toBeTruthy();
    expect(findChip('Social media')).toBeTruthy();
    expect(findChip('Burning Man forums')).toBeTruthy();
    expect(findChip('Another event')).toBeTruthy();
    expect(findChip('Other')).toBeTruthy();
  });

  it('forwards howHeard', () => {
    const onChange = vi.fn();
    render(<StepBackground howHeard="" burningManBefore="" onChange={onChange} />);
    (findChip('Friend or camp member').onPress as () => void)();
    expect(onChange).toHaveBeenCalledWith('howHeard', 'friend');
  });

  it('forwards burningManBefore', () => {
    const onChange = vi.fn();
    render(<StepBackground howHeard="" burningManBefore="" onChange={onChange} />);
    (findChip('Yes').onPress as () => void)();
    expect(onChange).toHaveBeenCalledWith('burningManBefore', 'yes');
  });

  it('marks selected howHeard chip', () => {
    render(<StepBackground howHeard="friend" burningManBefore="" onChange={() => {}} />);
    expect(findChip('Friend or camp member').selected).toBe(true);
    expect(findChip('Social media').selected).toBe(false);
  });

  it('marks selected burningManBefore chip', () => {
    render(<StepBackground howHeard="" burningManBefore="no" onChange={() => {}} />);
    expect(findChip('No').selected).toBe(true);
    expect(findChip('Yes').selected).toBe(false);
  });
});
