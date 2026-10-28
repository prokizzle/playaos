import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Capture Pressable + Checkbox props so we can drive interactions in jsdom.
const capturedPressables: Array<Record<string, unknown>> = [];
const capturedCheckboxes: Array<Record<string, unknown>> = [];

vi.mock('react-native', async () => {
  const actual = await vi.importActual<typeof import('react-native')>('react-native');
  return {
    ...actual,
    Pressable: (props: Record<string, unknown>) => {
      capturedPressables.push(props);
      return (
        <div data-testid={props.testID as string | undefined}>
          {props.children as React.ReactNode}
        </div>
      );
    },
  };
});

vi.mock('react-native-paper', async () => {
  const actual = await vi.importActual<typeof import('react-native-paper')>(
    'react-native-paper',
  );
  const Checkbox = (props: Record<string, unknown>) => {
    capturedCheckboxes.push(props);
    return <span data-testid="checkbox" data-status={props.status as string} />;
  };
  return {
    ...actual,
    Checkbox,
    // TenPrinciplesModal renders inside <Portal>; in jsdom we collapse Portal
    // to a passthrough and gate Modal contents on the visible prop so we don't
    // need a host-component layer to assert it appeared.
    Portal: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    Modal: ({ children, visible }: { children: React.ReactNode; visible: boolean }) =>
      visible ? <div data-testid="ten-principles-modal">{children}</div> : null,
  };
});

import StepReview from '@/components/applicant/application/step-review';

const findPressableByTestId = (id: string): Record<string, unknown> => {
  const found = capturedPressables.find((p) => p.testID === id);
  if (!found) throw new Error(`No Pressable with testID "${id}" rendered`);
  return found;
};

beforeEach(() => {
  capturedPressables.length = 0;
  capturedCheckboxes.length = 0;
});

describe('StepReview', () => {
  it('renders name, phone, birthday, and home city rows', () => {
    render(
      <StepReview
        formData={{
          firstName: 'Nick',
          lastName: 'Parker',
          phone: '(555) 123-4567',
          birthday: '1990-01-15',
          homeCity: 'San Francisco',
        }}
        agreesToPrinciples={false}
        onEditStep={() => {}}
        onChange={() => {}}
      />,
    );
    expect(screen.getByText('Nick Parker')).toBeTruthy();
    expect(screen.getByText('(555) 123-4567')).toBeTruthy();
    expect(screen.getByText('1990-01-15')).toBeTruthy();
    expect(screen.getByText('San Francisco')).toBeTruthy();
  });

  it('renders an Edit pencil pressable for the basics step', () => {
    render(
      <StepReview
        formData={{ firstName: 'A', lastName: 'B', phone: '5551234567' }}
        agreesToPrinciples={false}
        onEditStep={() => {}}
        onChange={() => {}}
      />,
    );
    const basicsEdit = capturedPressables.filter((p) =>
      (p.testID as string | undefined)?.startsWith('edit-step-0-'),
    );
    // 4 rows in step 0: name, phone, birthday, home city
    expect(basicsEdit.length).toBe(4);
  });

  it('fires onEditStep when a pencil is pressed', () => {
    const onEditStep = vi.fn();
    render(
      <StepReview
        formData={{ firstName: 'A', lastName: 'B', phone: '5551234567' }}
        agreesToPrinciples={false}
        onEditStep={onEditStep}
        onChange={() => {}}
      />,
    );
    const pencil = findPressableByTestId('edit-step-0-name');
    (pencil.onPress as () => void)();
    expect(onEditStep).toHaveBeenCalledWith(0);
  });

  it('routes the 10 Principles checkbox toggle through onChange', () => {
    const onChange = vi.fn();
    render(
      <StepReview
        formData={{ firstName: 'A', lastName: 'B', phone: '5551234567' }}
        agreesToPrinciples={false}
        onEditStep={() => {}}
        onChange={onChange}
      />,
    );
    (capturedCheckboxes[0].onPress as () => void)();
    expect(onChange).toHaveBeenCalledWith('agreesToPrinciples', true);
  });

  it('reflects checked state when agreesToPrinciples is true', () => {
    render(
      <StepReview
        formData={{ firstName: 'A', lastName: 'B', phone: '5551234567' }}
        agreesToPrinciples={true}
        onEditStep={() => {}}
        onChange={() => {}}
      />,
    );
    expect(capturedCheckboxes[0].status).toBe('checked');
  });

  it('renders the 10 Principles link copy', () => {
    render(
      <StepReview
        formData={{ firstName: 'A', lastName: 'B', phone: '5551234567' }}
        agreesToPrinciples={false}
        onEditStep={() => {}}
        onChange={() => {}}
      />,
    );
    expect(screen.getByText(/I agree to follow the/i)).toBeTruthy();
    expect(screen.getByText('10 Principles')).toBeTruthy();
  });

  it('shows build sub-rows only when buildAvailable is true', () => {
    const { rerender } = render(
      <StepReview
        formData={{
          firstName: 'A',
          lastName: 'B',
          phone: '5551234567',
          buildAvailable: false,
        }}
        agreesToPrinciples={false}
        onEditStep={() => {}}
        onChange={() => {}}
      />,
    );
    expect(screen.queryByText('Build arrival')).toBeNull();
    expect(screen.queryByText('Build skills')).toBeNull();

    rerender(
      <StepReview
        formData={{
          firstName: 'A',
          lastName: 'B',
          phone: '5551234567',
          buildAvailable: true,
          buildArrival: '2026-08-18',
          buildSkills: 'Carpentry,Electrical',
        }}
        agreesToPrinciples={false}
        onEditStep={() => {}}
        onChange={() => {}}
      />,
    );
    expect(screen.getByText('Build arrival')).toBeTruthy();
    expect(screen.getByText('Build skills')).toBeTruthy();
    expect(screen.getByText('Carpentry, Electrical')).toBeTruthy();
  });
});
