import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Capture props passed to Paper's TextInput so we can drive onChangeText.
// vi.hoisted lets us reference these from inside vi.mock's factory (which
// itself gets hoisted to the top of the file).
const { capturedTextInputs } = vi.hoisted(() => ({
  capturedTextInputs: [] as Array<Record<string, unknown>>,
}));

vi.mock('react-native-paper', async () => {
  const actual = await vi.importActual<typeof import('react-native-paper')>(
    'react-native-paper',
  );
  return {
    ...actual,
    TextInput: Object.assign(
      (props: Record<string, unknown>) => {
        capturedTextInputs.push(props);
        return null;
      },
      {
        Icon: (props: Record<string, unknown>) => <span {...props} />,
      },
    ),
  };
});

// Stub CityAutocompleteField — its internals (Mapbox geocoding, Pressable
// dropdown) aren't under test here, and they pull in native modules.
vi.mock('@/components/forms/CityAutocompleteField', () => ({
  default: (props: { label: string; value: string; onChange: (v: string) => void }) => (
    <span
      data-testid="city-autocomplete"
      data-label={props.label}
      data-value={props.value}
      // biome-ignore lint/a11y/useValidAriaValues: test stub for native component
      onClick={() => props.onChange('Reno, NV')}
    />
  ),
}));

import StepBasics from '@/components/applicant/application/step-basics';

const findInput = (label: string): Record<string, unknown> => {
  const found = capturedTextInputs.find((p) => p.label === label);
  if (!found) throw new Error(`No TextInput with label "${label}" rendered`);
  return found;
};

beforeEach(() => {
  capturedTextInputs.length = 0;
});

describe('StepBasics', () => {
  it('renders title, subtitle, helper copy, and email', () => {
    render(
      <StepBasics
        firstName=""
        lastName=""
        phone=""
        birthday=""
        homeCity=""
        email="applicant@example.com"
        onChange={() => {}}
      />,
    );
    expect(screen.getByText(/let's start with the basics/i)).toBeTruthy();
    expect(screen.getByText(/30 seconds/i)).toBeTruthy();
    expect(screen.getByText('applicant@example.com')).toBeTruthy();
    expect(screen.getByText(/tied to your sign-in/i)).toBeTruthy();
  });

  it('renders First name, Last name, Phone, and Birthday inputs', () => {
    render(
      <StepBasics
        firstName="Nick"
        lastName="Parker"
        phone="5551234567"
        birthday="1990-01-15"
        homeCity=""
        email="applicant@example.com"
        onChange={() => {}}
      />,
    );
    expect(findInput('First name').autoComplete).toBe('name-given');
    expect(findInput('First name').value).toBe('Nick');
    expect(findInput('Last name').autoComplete).toBe('name-family');
    expect(findInput('Last name').value).toBe('Parker');
    expect(findInput('Phone').autoComplete).toBe('tel');
    expect(findInput('Phone').keyboardType).toBe('phone-pad');
    expect(findInput('Phone').value).toBe('5551234567');
    // Birthday is picker-driven: read-only, rendered in long form.
    expect(findInput('Birthday').editable).toBe(false);
    expect(findInput('Birthday').value).toBe('January 15, 1990');
  });

  it('routes onChangeText through onChange with the matching field key', () => {
    const onChange = vi.fn();
    render(
      <StepBasics
        firstName=""
        lastName=""
        phone=""
        birthday=""
        homeCity=""
        email="x@x.com"
        onChange={onChange}
      />,
    );
    (findInput('First name').onChangeText as (v: string) => void)('Nick');
    (findInput('Last name').onChangeText as (v: string) => void)('Parker');
    (findInput('Phone').onChangeText as (v: string) => void)('5551234567');

    expect(onChange).toHaveBeenNthCalledWith(1, 'firstName', 'Nick');
    expect(onChange).toHaveBeenNthCalledWith(2, 'lastName', 'Parker');
    expect(onChange).toHaveBeenNthCalledWith(3, 'phone', '5551234567');
  });

  it('renders the city autocomplete field with the current value', () => {
    render(
      <StepBasics
        firstName=""
        lastName=""
        phone=""
        birthday=""
        homeCity="San Francisco"
        email="x@x.com"
        onChange={() => {}}
      />,
    );
    const city = screen.getByTestId('city-autocomplete');
    expect(city.getAttribute('data-label')).toBe('Home city');
    expect(city.getAttribute('data-value')).toBe('San Francisco');
  });
});
