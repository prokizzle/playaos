import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// Capture Button props so we can invoke onPress directly. Mock the Modal as
// always-visible so the date list renders in jsdom. Mirrors chip-group pattern.
const capturedButtons: Array<Record<string, unknown>> = [];
const capturedPressables: Array<Record<string, unknown>> = [];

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
    Portal: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    Modal: ({
      children,
      visible,
    }: {
      children: React.ReactNode;
      visible: boolean;
    }) => (visible ? <div>{children}</div> : null),
  };
});

vi.mock('react-native', async () => {
  const actual = await vi.importActual<typeof import('react-native')>('react-native');
  return {
    ...actual,
    Pressable: (props: Record<string, unknown>) => {
      capturedPressables.push(props);
      return <div>{props.children as React.ReactNode}</div>;
    },
  };
});

import DateGridPicker from '@/components/forms/DateGridPicker';

describe('DateGridPicker', () => {
  const options = [
    { value: '2026-08-24', label: 'Monday, August 24' },
    { value: '2026-08-25', label: 'Tuesday, August 25' },
  ];

  it('renders trigger with placeholder', () => {
    capturedButtons.length = 0;
    render(
      <DateGridPicker
        options={options}
        value=""
        onChange={() => {}}
        placeholder="Pick a date"
      />,
    );
    expect(screen.getByText('Pick a date')).toBeTruthy();
  });

  it('renders selected label', () => {
    capturedButtons.length = 0;
    render(
      <DateGridPicker
        options={options}
        value="2026-08-25"
        onChange={() => {}}
        placeholder="Pick"
      />,
    );
    expect(screen.getByText('Tuesday, August 25')).toBeTruthy();
  });

  it('opens sheet and fires onChange', () => {
    capturedButtons.length = 0;
    capturedPressables.length = 0;
    const onChange = vi.fn();
    render(
      <DateGridPicker
        options={options}
        value=""
        onChange={onChange}
        placeholder="Pick a date"
      />,
    );
    // Tap the trigger button to open the sheet. After state updates,
    // Pressables for each date row are captured on the next render.
    const trigger = capturedButtons[capturedButtons.length - 1];
    expect(trigger).toBeDefined();
    act(() => {
      (trigger?.onPress as () => void)();
    });
    // Each Pressable's onPress is bound with the option's value via closure.
    // We assert that two date-row Pressables were captured after the open click.
    expect(capturedPressables.length).toBeGreaterThanOrEqual(2);
    // The Monday row is the first Pressable rendered for an option.
    const mondayRow = capturedPressables[0];
    (mondayRow.onPress as () => void)();
    expect(onChange).toHaveBeenCalledWith('2026-08-24');
  });
});
