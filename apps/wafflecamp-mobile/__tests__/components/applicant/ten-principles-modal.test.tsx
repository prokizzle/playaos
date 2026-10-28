import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// Mock Paper so the Modal renders children inline only when visible. Mirrors the
// pattern in __tests__/components/forms/date-grid-picker.test.tsx.
vi.mock('react-native-paper', async () => {
  const actual = await vi.importActual<typeof import('react-native-paper')>(
    'react-native-paper',
  );
  return {
    ...actual,
    Button: (props: Record<string, unknown>) => (
      <span>{props.children as React.ReactNode}</span>
    ),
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

import TenPrinciplesModal from '@/components/applicant/ten-principles-modal';
import { TEN_PRINCIPLES } from '@/lib/content/ten-principles';

describe('TenPrinciplesModal', () => {
  it('renders all 10 principle titles when visible', () => {
    render(<TenPrinciplesModal visible={true} onDismiss={() => {}} />);
    expect(TEN_PRINCIPLES).toHaveLength(10);
    for (const p of TEN_PRINCIPLES) {
      expect(screen.getByText(p.title)).toBeTruthy();
    }
  });

  it('hides content when visible is false', () => {
    render(<TenPrinciplesModal visible={false} onDismiss={() => {}} />);
    expect(screen.queryByText('The 10 Principles')).toBeNull();
    for (const p of TEN_PRINCIPLES) {
      expect(screen.queryByText(p.title)).toBeNull();
    }
  });
});
