import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { ErrorBoundary } from '@/components/error-boundary';
import { logger } from '@/lib/logger';

function Boom(): React.JSX.Element {
  throw new Error('Test error');
}

describe('ErrorBoundary', () => {
  let originalDev: boolean;
  let captureSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    originalDev = (globalThis as any).__DEV__;
    captureSpy = vi.spyOn(logger, 'captureException').mockImplementation(() => {});
  });

  afterEach(() => {
    (globalThis as any).__DEV__ = originalDev;
    captureSpy.mockRestore();
  });

  it('renders children when there is no error', () => {
    render(
      <ErrorBoundary>
        <span>OK</span>
      </ErrorBoundary>,
    );
    expect(screen.getByText('OK')).toBeTruthy();
  });

  it('renders fallback UI and logs when a child throws', () => {
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );

    expect(screen.getByText('Something went wrong')).toBeTruthy();
    expect(screen.getByText('Please try again')).toBeTruthy();
    expect(captureSpy).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ component: 'ErrorBoundary' }),
    );

    fireEvent.click(screen.getByText('Try Again'));
  });

  it('shows dev error message in __DEV__', () => {
    (globalThis as any).__DEV__ = true;

    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );

    expect(screen.getByText('Test error')).toBeTruthy();
  });

  it('uses custom fallback when provided', () => {
    render(
      <ErrorBoundary fallback={<span>Custom</span>}>
        <Boom />
      </ErrorBoundary>,
    );

    expect(screen.getByText('Custom')).toBeTruthy();
    expect(screen.queryByText('Something went wrong')).toBeNull();
  });
});
