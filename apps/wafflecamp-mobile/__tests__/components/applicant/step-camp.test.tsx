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

import StepCamp from '@/components/applicant/application/step-camp';

const findChip = (label: string): Record<string, unknown> => {
  const found = capturedChips.find((p) => p.children === label);
  if (!found) throw new Error(`No Chip with label "${label}" rendered`);
  return found;
};

beforeEach(() => {
  capturedChips.length = 0;
});

describe('StepCamp', () => {
  it('renders all field labels', () => {
    render(<StepCamp shelterType="" ticketStatus="" shelterMates="" onChange={() => {}} />);
    expect(screen.getByText(/shelter type/i)).toBeTruthy();
    expect(screen.getByText(/ticket status/i)).toBeTruthy();
  });

  it('renders all SHELTER_TYPE_OPTIONS chips', () => {
    render(<StepCamp shelterType="" ticketStatus="" shelterMates="" onChange={() => {}} />);
    expect(findChip('Joining an RV')).toBeTruthy();
    expect(findChip('Bringing my own RV')).toBeTruthy();
    expect(findChip('Shiftpod / tent')).toBeTruthy();
    expect(findChip('Car')).toBeTruthy();
    expect(findChip('Truck')).toBeTruthy();
    expect(findChip('Van')).toBeTruthy();
  });

  it('renders all TICKET_STATUS_OPTIONS chips', () => {
    render(<StepCamp shelterType="" ticketStatus="" shelterMates="" onChange={() => {}} />);
    expect(findChip('I have a ticket')).toBeTruthy();
    expect(findChip('Still looking')).toBeTruthy();
  });

  it('forwards shelterType', () => {
    const onChange = vi.fn();
    render(<StepCamp shelterType="" ticketStatus="" shelterMates="" onChange={onChange} />);
    (findChip('Joining an RV').onPress as () => void)();
    expect(onChange).toHaveBeenCalledWith('shelterType', 'joining_rv');
  });

  it('forwards ticketStatus', () => {
    const onChange = vi.fn();
    render(<StepCamp shelterType="" ticketStatus="" shelterMates="" onChange={onChange} />);
    (findChip('I have a ticket').onPress as () => void)();
    expect(onChange).toHaveBeenCalledWith('ticketStatus', 'have_ticket');
  });

  it('marks selected shelterType chip', () => {
    render(
      <StepCamp shelterType="joining_rv" ticketStatus="" shelterMates="" onChange={() => {}} />,
    );
    expect(findChip('Joining an RV').selected).toBe(true);
    expect(findChip('Car').selected).toBe(false);
  });

  it('marks selected ticketStatus chip', () => {
    render(
      <StepCamp shelterType="" ticketStatus="looking" shelterMates="" onChange={() => {}} />,
    );
    expect(findChip('Still looking').selected).toBe(true);
    expect(findChip('I have a ticket').selected).toBe(false);
  });
});
