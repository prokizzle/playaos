import { render, screen } from '@testing-library/react';
import { Text } from 'react-native';
import { describe, expect, it } from 'vitest';
import NoticeCard from '@/components/forms/NoticeCard';

describe('NoticeCard', () => {
  it('renders title and body for each variant', () => {
    for (const variant of ['info', 'success', 'warn', 'danger'] as const) {
      const { unmount } = render(
        <NoticeCard variant={variant} title={`${variant} title`}>
          <Text>{`${variant} body`}</Text>
        </NoticeCard>,
      );
      expect(screen.getByText(`${variant} title`)).toBeTruthy();
      expect(screen.getByText(`${variant} body`)).toBeTruthy();
      unmount();
    }
  });
  it('omits title when not provided', () => {
    render(
      <NoticeCard variant="info">
        <Text>just body</Text>
      </NoticeCard>,
    );
    expect(screen.getByText('just body')).toBeTruthy();
  });
  it('wraps plain string children in Text', () => {
    render(<NoticeCard variant="info">Plain string body</NoticeCard>);
    expect(screen.getByText('Plain string body')).toBeTruthy();
  });
});
