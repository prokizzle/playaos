import { render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Capture Paper TextInput props so we can drive onChangeText (Paper renders
// nothing useful in jsdom for native gestures).
const capturedTextInputs: Array<Record<string, unknown>> = [];
// Capture Pressable presses by stubbing react-native Pressable.
const capturedPressables: Array<Record<string, unknown>> = [];

vi.mock('react-native-paper', async () => {
  const actual = await vi.importActual<typeof import('react-native-paper')>(
    'react-native-paper',
  );
  return {
    ...actual,
    TextInput: Object.assign(
      (props: Record<string, unknown>) => {
        capturedTextInputs.push(props);
        return <span data-testid="paper-textinput" />;
      },
      {
        Icon: (props: Record<string, unknown>) => <span {...props} />,
      },
    ),
    ActivityIndicator: () => <span data-testid="spinner" />,
    Text: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
  };
});

vi.mock('react-native', async () => {
  const actual = await vi.importActual<typeof import('react-native')>('react-native');
  return {
    ...actual,
    Pressable: (props: Record<string, unknown>) => {
      capturedPressables.push(props);
      const style =
        typeof props.style === 'function'
          ? (props.style as (s: { pressed: boolean }) => unknown)({ pressed: false })
          : props.style;
      return (
        <button
          type="button"
          onClick={() => (props.onPress as (() => void) | undefined)?.()}
          data-style={JSON.stringify(style)}
        >
          {props.children as React.ReactNode}
        </button>
      );
    },
  };
});

import CityAutocompleteField from '@/components/forms/CityAutocompleteField';
import { __resetMapbox, __setMapboxFixture } from '@/lib/mapbox';

const lastTextInput = (): Record<string, unknown> => {
  if (capturedTextInputs.length === 0) throw new Error('TextInput never rendered');
  return capturedTextInputs[capturedTextInputs.length - 1];
};

beforeEach(() => {
  capturedTextInputs.length = 0;
  capturedPressables.length = 0;
  __resetMapbox();
});

describe('CityAutocompleteField', () => {
  it('renders Mapbox place_name suggestions; tapping a row fires onChange with place_name', async () => {
    __setMapboxFixture('san fr', {
      features: [
        {
          text: 'San Francisco',
          place_name: 'San Francisco, California, United States',
          center: [-122.4194, 37.7749],
        },
      ],
    });
    const onChange = vi.fn();
    const { findByText } = render(
      <CityAutocompleteField label="Home city" value="" onChange={onChange} />,
    );

    (lastTextInput().onChangeText as (t: string) => void)('san fr');

    const row = await findByText(/San Francisco, California, United States/i);
    expect(row).toBeTruthy();

    const pressable = capturedPressables.find((p) => typeof p.onPress === 'function');
    expect(pressable).toBeDefined();
    (pressable?.onPress as () => void)();
    expect(onChange).toHaveBeenCalledWith('San Francisco, California, United States');
  });

  it('does not fetch when query is shorter than 2 characters', async () => {
    __setMapboxFixture('s', {
      features: [
        {
          text: 'Should not appear',
          place_name: 'Should not appear, Somewhere',
          center: [0, 0],
        },
      ],
    });
    const { queryByText } = render(
      <CityAutocompleteField label="Home city" value="" onChange={vi.fn()} />,
    );

    (lastTextInput().onChangeText as (t: string) => void)('s');

    // Give the debounce a chance to settle — but since we early-return on
    // queries < 2 chars, no row should appear.
    await waitFor(() => {
      expect(queryByText(/should not appear/i)).toBeNull();
    });
  });

  it('falls back to free-form on 401; propagates raw input via onChange on keystroke', async () => {
    __setMapboxFixture('something', { __status: 401 });
    const onChange = vi.fn();

    const { findByText } = render(
      <CityAutocompleteField label="Home city" value="" onChange={onChange} />,
    );

    (lastTextInput().onChangeText as (t: string) => void)('something');

    expect(await findByText(/type your city/i)).toBeTruthy();

    // After degraded mode is set, subsequent keystrokes should propagate raw input.
    (lastTextInput().onChangeText as (t: string) => void)('Smalltown, USA');
    expect(onChange).toHaveBeenCalledWith('Smalltown, USA');
  });

  it('clamps to the first 5 features when Mapbox returns more', async () => {
    __setMapboxFixture('paris', {
      features: [
        { text: 'Paris', place_name: 'Paris, France', center: [2.3522, 48.8566] },
        { text: 'Paris', place_name: 'Paris, Texas, United States', center: [-95.5555, 33.6609] },
        { text: 'Paris', place_name: 'Paris, Ontario, Canada', center: [-80.3833, 43.2] },
        { text: 'Paris', place_name: 'Paris, Tennessee, United States', center: [-88.3267, 36.302] },
        { text: 'Paris', place_name: 'Paris, Kentucky, United States', center: [-84.2522, 38.21] },
        { text: 'Paris', place_name: 'Paris, Illinois, United States', center: [-87.6961, 39.6112] },
        { text: 'Paris', place_name: 'Paris, Arkansas, United States', center: [-93.7296, 35.2917] },
      ],
    });

    const { findByText, queryByText } = render(
      <CityAutocompleteField label="Home city" value="" onChange={vi.fn()} />,
    );

    (lastTextInput().onChangeText as (t: string) => void)('paris');

    // First 5 are rendered.
    expect(await findByText(/Paris, France/i)).toBeTruthy();
    expect(await findByText(/Paris, Texas/i)).toBeTruthy();
    expect(await findByText(/Paris, Ontario/i)).toBeTruthy();
    expect(await findByText(/Paris, Tennessee/i)).toBeTruthy();
    expect(await findByText(/Paris, Kentucky/i)).toBeTruthy();
    // 6th and 7th should be clamped out.
    expect(queryByText(/Paris, Illinois/i)).toBeNull();
    expect(queryByText(/Paris, Arkansas/i)).toBeNull();
  });
});
