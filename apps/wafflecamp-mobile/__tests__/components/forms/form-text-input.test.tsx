import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Capture the props passed to Paper's TextInput so we can assert on the full
// autofill role matrix (including boolean `false` props that jsdom drops when
// rendering custom DOM elements).
const capturedProps: Array<Record<string, unknown>> = [];

vi.mock('react-native-paper', async () => {
  const actual = await vi.importActual<typeof import('react-native-paper')>(
    'react-native-paper',
  );
  return {
    ...actual,
    TextInput: (props: Record<string, unknown>) => {
      capturedProps.push(props);
      return null;
    },
  };
});

import FormTextInput from '@/components/forms/FormTextInput';

const lastProps = (): Record<string, unknown> => {
  if (capturedProps.length === 0) throw new Error('TextInput never rendered');
  return capturedProps[capturedProps.length - 1];
};

beforeEach(() => {
  capturedProps.length = 0;
});

describe('FormTextInput autofill mapping', () => {
  it('maps given-name', () => {
    render(<FormTextInput testID="input" label="First name" autofill="given-name" />);
    const props = lastProps();
    expect(props.autoComplete).toBe('name-given');
    expect(props.textContentType).toBe('givenName');
    expect(props.autoCapitalize).toBe('words');
    expect(props.autoCorrect).toBe(false);
    expect(props.spellCheck).toBe(false);
    expect(props.importantForAutofill).toBe('yes');
  });

  it('maps family-name', () => {
    render(<FormTextInput testID="input" label="Last name" autofill="family-name" />);
    const props = lastProps();
    expect(props.autoComplete).toBe('name-family');
    expect(props.textContentType).toBe('familyName');
    expect(props.autoCapitalize).toBe('words');
  });

  it('maps tel', () => {
    render(<FormTextInput testID="input" label="Phone" autofill="tel" />);
    const props = lastProps();
    expect(props.autoComplete).toBe('tel');
    expect(props.textContentType).toBe('telephoneNumber');
    expect(props.keyboardType).toBe('phone-pad');
  });

  it('maps email', () => {
    render(<FormTextInput testID="input" label="Email" autofill="email" />);
    const props = lastProps();
    expect(props.autoComplete).toBe('email');
    expect(props.textContentType).toBe('emailAddress');
    expect(props.keyboardType).toBe('email-address');
    expect(props.autoCapitalize).toBe('none');
  });

  it('maps name', () => {
    render(<FormTextInput testID="input" label="Full name" autofill="name" />);
    const props = lastProps();
    expect(props.autoComplete).toBe('name');
    expect(props.textContentType).toBe('name');
  });

  it('maps address-city', () => {
    render(<FormTextInput testID="input" label="City" autofill="address-city" />);
    const props = lastProps();
    expect(props.autoComplete).toBe('postal-address-locality');
    expect(props.textContentType).toBe('addressCity');
  });

  it('maps one-time-code', () => {
    render(<FormTextInput testID="input" label="Code" autofill="one-time-code" />);
    const props = lastProps();
    expect(props.autoComplete).toBe('sms-otp');
    expect(props.textContentType).toBe('oneTimeCode');
    expect(props.keyboardType).toBe('number-pad');
  });

  it('omits autofill props when autofill is not set', () => {
    render(<FormTextInput testID="input" label="Other" />);
    const props = lastProps();
    expect(props.autoComplete).toBeUndefined();
    expect(props.textContentType).toBeUndefined();
  });

  it('defaults mode to outlined', () => {
    render(<FormTextInput testID="input" label="Other" />);
    expect(lastProps().mode).toBe('outlined');
  });

  it('allows mode override', () => {
    render(<FormTextInput testID="input" label="Other" mode="flat" />);
    expect(lastProps().mode).toBe('flat');
  });
});
