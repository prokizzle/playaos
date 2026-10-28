import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import FieldLabel from '@/components/forms/FieldLabel';

describe('FieldLabel', () => {
  it('renders label', () => {
    render(<FieldLabel label="First name" />);
    expect(screen.getByText('First name')).toBeTruthy();
  });
  it('renders required asterisk', () => {
    render(<FieldLabel label="First name" required />);
    expect(screen.getByText('*')).toBeTruthy();
  });
  it('shows helper text', () => {
    render(<FieldLabel label="Phone" helperText="We only text you when it matters." />);
    expect(screen.getByText(/we only text you/i)).toBeTruthy();
  });
  it('shows error text', () => {
    render(<FieldLabel label="Phone" errorText="Phone needs to look like a phone number." />);
    expect(screen.getByText(/look like a phone number/i)).toBeTruthy();
  });
});
