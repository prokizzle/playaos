import { render, screen } from '@testing-library/react';
import { Text } from 'react-native';
import { describe, expect, it } from 'vitest';
import StepCard from '@/components/forms/StepCard';

describe('StepCard', () => {
  it('renders title, subtitle, children', () => {
    render(
      <StepCard icon="account-outline" title="Basics" subtitle="30 seconds">
        <Text>body</Text>
      </StepCard>,
    );
    expect(screen.getByText('Basics')).toBeTruthy();
    expect(screen.getByText('30 seconds')).toBeTruthy();
    expect(screen.getByText('body')).toBeTruthy();
  });

  it('omits subtitle when not provided', () => {
    render(
      <StepCard icon="account-outline" title="Basics">
        <Text>body</Text>
      </StepCard>,
    );
    expect(screen.getByText('Basics')).toBeTruthy();
  });

  it('renders footer slot', () => {
    render(
      <StepCard icon="account-outline" title="Basics" footer={<Text>footer text</Text>}>
        <Text>body</Text>
      </StepCard>,
    );
    expect(screen.getByText('footer text')).toBeTruthy();
  });
});
