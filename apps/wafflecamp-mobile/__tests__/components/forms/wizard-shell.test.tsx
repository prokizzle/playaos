import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Capture Button + IconButton props so we can invoke onPress directly. The Paper
// mocks render to non-DOM elements, so jsdom click events do not propagate.
// Mirrors chip-group / date-grid-picker patterns. Also stub Menu (and Menu.Item)
// so the kebab menu renders structurally without needing portal/anchor logic.
const { capturedButtons, capturedIconButtons } = vi.hoisted(() => ({
  capturedButtons: [] as Array<Record<string, unknown>>,
  capturedIconButtons: [] as Array<Record<string, unknown>>,
}));

vi.mock('react-native-paper', async () => {
  const actual = await vi.importActual<typeof import('react-native-paper')>(
    'react-native-paper',
  );
  return {
    ...actual,
    Button: (props: Record<string, unknown>) => {
      capturedButtons.push(props);
      return <span>{props.children as React.ReactNode}</span>;
    },
    IconButton: (props: Record<string, unknown>) => {
      capturedIconButtons.push(props);
      return <span data-testid="icon-button" />;
    },
    Menu: Object.assign(
      ({ children, anchor }: { children: React.ReactNode; anchor: React.ReactNode }) => (
        <div>
          {anchor}
          {children}
        </div>
      ),
      {
        Item: ({ title }: { title: string }) => <span>{title}</span>,
      },
    ),
  };
});

vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { Text } from 'react-native';
import WizardShell from '@/components/forms/WizardShell';

const steps = [
  { id: 'basics', label: 'Basics', icon: 'account-outline' },
  { id: 'story', label: 'Story', icon: 'pencil-outline' },
];

const baseProps = {
  steps,
  currentStepIndex: 0,
  canAdvance: true,
  autoSaveStatus: 'idle' as const,
  isFirstStep: true,
  isLastStep: false,
  onBack: vi.fn(),
  onContinue: vi.fn(),
  onSubmit: vi.fn(),
  onSaveAndExit: vi.fn(),
  onSignOut: vi.fn(),
  onDeleteDraft: vi.fn(),
};

describe('WizardShell', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedButtons.length = 0;
    capturedIconButtons.length = 0;
  });

  it('renders current step label', () => {
    render(
      <WizardShell {...baseProps}>
        <Text>step body</Text>
      </WizardShell>,
    );
    expect(screen.getByText(/Step 1 of 2 · Basics/)).toBeTruthy();
  });

  it('hides Back on first step', () => {
    render(
      <WizardShell {...baseProps}>
        <Text>body</Text>
      </WizardShell>,
    );
    const backButton = capturedButtons.find(
      (b) => typeof b.children === 'string' && /back/i.test(b.children as string),
    );
    expect(backButton).toBeUndefined();
  });

  it('shows Continue when not last step', () => {
    render(
      <WizardShell {...baseProps}>
        <Text>body</Text>
      </WizardShell>,
    );
    expect(screen.getByText('Continue →')).toBeTruthy();
  });

  it('shows Submit when last step', () => {
    render(
      <WizardShell {...baseProps} isFirstStep={false} isLastStep currentStepIndex={1}>
        <Text>body</Text>
      </WizardShell>,
    );
    expect(screen.getByText(/Send it/)).toBeTruthy();
  });

  it('shows disabledReason banner when canAdvance is false', () => {
    render(
      <WizardShell {...baseProps} canAdvance={false} disabledReason="Need 50 chars">
        <Text>body</Text>
      </WizardShell>,
    );
    expect(screen.getByText('Need 50 chars')).toBeTruthy();
  });

  it('fires onContinue when Continue tapped', () => {
    const onContinue = vi.fn();
    render(
      <WizardShell {...baseProps} onContinue={onContinue}>
        <Text>body</Text>
      </WizardShell>,
    );
    const continueButton = capturedButtons.find((b) => b.children === 'Continue →');
    expect(continueButton).toBeDefined();
    (continueButton?.onPress as () => void)();
    expect(onContinue).toHaveBeenCalled();
  });
});
