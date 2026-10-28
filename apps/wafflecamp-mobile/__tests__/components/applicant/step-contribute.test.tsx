import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Capture props passed to Paper's Chip + Switch so we can drive interactions in jsdom.
const capturedChips: Array<Record<string, unknown>> = [];
const capturedSwitches: Array<Record<string, unknown>> = [];

vi.mock('react-native-paper', async () => {
  const actual = await vi.importActual<typeof import('react-native-paper')>('react-native-paper');
  const Switch = (props: Record<string, unknown>) => {
    capturedSwitches.push(props);
    return <span data-testid="switch" />;
  };
  const ListItem = (props: Record<string, unknown>) => {
    const right = props.right as (() => React.ReactNode) | undefined;
    return (
      <div data-testid="list-item">
        <span>{props.title as React.ReactNode}</span>
        {right ? right() : null}
      </div>
    );
  };
  const List = { ...(actual.List as object), Item: ListItem };
  return {
    ...actual,
    Chip: (props: Record<string, unknown>) => {
      capturedChips.push(props);
      return <span data-testid="chip">{props.children as React.ReactNode}</span>;
    },
    Switch,
    List,
  };
});

import StepContribute from '@/components/applicant/application/step-contribute';

const findChip = (label: string): Record<string, unknown> => {
  const found = capturedChips.find((p) => p.children === label);
  if (!found) throw new Error(`No Chip with label "${label}" rendered`);
  return found;
};

beforeEach(() => {
  capturedChips.length = 0;
  capturedSwitches.length = 0;
});

describe('StepContribute', () => {
  it('renders both toggles', () => {
    render(
      <StepContribute
        buildAvailable={false}
        buildArrival=""
        buildSkills=""
        strikeAvailable={false}
        strikeDeparture=""
        strikeHelp=""
        onChange={() => {}}
      />,
    );
    expect(screen.getByText(/available for build week/i)).toBeTruthy();
    expect(screen.getByText(/available for strike/i)).toBeTruthy();
  });

  it('hides build sub-section when buildAvailable is false', () => {
    render(
      <StepContribute
        buildAvailable={false}
        buildArrival=""
        buildSkills=""
        strikeAvailable={false}
        strikeDeparture=""
        strikeHelp=""
        onChange={() => {}}
      />,
    );
    expect(screen.queryByText(/build arrival date/i)).toBeNull();
    expect(screen.queryByText(/build skills/i)).toBeNull();
  });

  it('shows build sub-section when buildAvailable is true', () => {
    render(
      <StepContribute
        buildAvailable={true}
        buildArrival=""
        buildSkills=""
        strikeAvailable={false}
        strikeDeparture=""
        strikeHelp=""
        onChange={() => {}}
      />,
    );
    expect(screen.getByText(/build arrival date/i)).toBeTruthy();
    expect(screen.getByText(/build skills/i)).toBeTruthy();
  });

  it('shows strike sub-section when strikeAvailable is true', () => {
    render(
      <StepContribute
        buildAvailable={false}
        buildArrival=""
        buildSkills=""
        strikeAvailable={true}
        strikeDeparture=""
        strikeHelp=""
        onChange={() => {}}
      />,
    );
    expect(screen.getByText(/strike departure date/i)).toBeTruthy();
    expect(screen.getByText(/strike skills/i)).toBeTruthy();
  });

  it('forwards buildAvailable toggle', () => {
    const onChange = vi.fn();
    render(
      <StepContribute
        buildAvailable={false}
        buildArrival=""
        buildSkills=""
        strikeAvailable={false}
        strikeDeparture=""
        strikeHelp=""
        onChange={onChange}
      />,
    );
    // first Switch is build, second is strike
    (capturedSwitches[0].onValueChange as (v: boolean) => void)(true);
    expect(onChange).toHaveBeenCalledWith('buildAvailable', true);
  });

  it('forwards strikeAvailable toggle', () => {
    const onChange = vi.fn();
    render(
      <StepContribute
        buildAvailable={false}
        buildArrival=""
        buildSkills=""
        strikeAvailable={false}
        strikeDeparture=""
        strikeHelp=""
        onChange={onChange}
      />,
    );
    (capturedSwitches[1].onValueChange as (v: boolean) => void)(true);
    expect(onChange).toHaveBeenCalledWith('strikeAvailable', true);
  });

  it('forwards buildSkills as a comma-joined string when chip toggled', () => {
    const onChange = vi.fn();
    render(
      <StepContribute
        buildAvailable={true}
        buildArrival=""
        buildSkills=""
        strikeAvailable={false}
        strikeDeparture=""
        strikeHelp=""
        onChange={onChange}
      />,
    );
    const chip = findChip('Carpentry');
    (chip.onPress as () => void)();
    expect(onChange).toHaveBeenCalledWith('buildSkills', 'Carpentry');
  });

  it('marks selected build skills', () => {
    render(
      <StepContribute
        buildAvailable={true}
        buildArrival=""
        buildSkills="Carpentry"
        strikeAvailable={false}
        strikeDeparture=""
        strikeHelp=""
        onChange={() => {}}
      />,
    );
    expect(findChip('Carpentry').selected).toBe(true);
  });

  it('forwards strikeHelp as a comma-joined string when chip toggled', () => {
    const onChange = vi.fn();
    render(
      <StepContribute
        buildAvailable={false}
        buildArrival=""
        buildSkills=""
        strikeAvailable={true}
        strikeDeparture=""
        strikeHelp=""
        onChange={onChange}
      />,
    );
    const chip = findChip('Packing');
    (chip.onPress as () => void)();
    expect(onChange).toHaveBeenCalledWith('strikeHelp', 'Packing');
  });
});
