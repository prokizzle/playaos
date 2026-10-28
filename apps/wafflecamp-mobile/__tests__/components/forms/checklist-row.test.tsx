import { render, screen } from '@testing-library/react';
import { Text } from 'react-native';
import { describe, expect, it } from 'vitest';
import ChecklistRow from '@/components/forms/ChecklistRow';

describe('ChecklistRow', () => {
  it('renders children alongside a bullet', () => {
    render(
      <ChecklistRow>
        <Text>Be there for build week</Text>
      </ChecklistRow>,
    );
    expect(screen.getByText('Be there for build week')).toBeTruthy();
  });
});
