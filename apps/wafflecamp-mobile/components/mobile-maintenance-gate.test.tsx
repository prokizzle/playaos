import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { type ReactNode, useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openUrl } from '@/lib/browser';
import { logger } from '@/lib/logger';
import { MobileMaintenanceGate } from './mobile-maintenance-gate';

vi.mock('@/lib/browser', () => ({ openUrl: vi.fn() }));
vi.mock('@/lib/urls', () => ({ URLS: { adminBase: 'https://app.wafflecamp.com' } }));
vi.mock('@/lib/logger', () => ({ logger: { captureException: vi.fn() } }));
vi.mock('react-native-paper', () => ({
  useTheme: () => ({ colors: { background: 'white', error: 'red' } }),
  Text: ({ children, accessibilityRole }: { children: ReactNode; accessibilityRole?: 'alert' }) => (
    <span role={accessibilityRole}>{children}</span>
  ),
  Button: ({
    children,
    onPress,
    disabled,
  }: {
    children: ReactNode;
    onPress: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" onClick={onPress} disabled={disabled}>
      {children}
    </button>
  ),
}));

describe('MobileMaintenanceGate', () => {
  const mounted = vi.fn();
  const update = vi.fn();

  function App() {
    useEffect(mounted, []);
    return <div>Camp routes and offline replay</div>;
  }

  beforeEach(() => {
    vi.mocked(openUrl).mockReset().mockResolvedValue(undefined);
    mounted.mockReset();
    update.mockReset().mockResolvedValue(undefined);
  });

  it('does not mount routes or offline replay during maintenance', () => {
    render(
      <MobileMaintenanceGate enabled updateReady={false} onUpdate={update}>
        <App />
      </MobileMaintenanceGate>,
    );
    expect(mounted).not.toHaveBeenCalled();
    expect(screen.queryByText('Camp routes and offline replay')).toBeNull();
    expect(screen.getByText('Your saved offline edits stay on this device.')).toBeTruthy();
  });

  it('mounts the normal app when maintenance is disabled', () => {
    render(
      <MobileMaintenanceGate enabled={false} updateReady={false} onUpdate={update}>
        <App />
      </MobileMaintenanceGate>,
    );
    expect(mounted).toHaveBeenCalledOnce();
  });

  it('offers the camp website while keeping the app gated', async () => {
    const open = vi.mocked(openUrl);
    render(
      <MobileMaintenanceGate enabled updateReady={false} onUpdate={update}>
        <App />
      </MobileMaintenanceGate>,
    );
    fireEvent.click(screen.getByText('Open the camp website'));
    await waitFor(() => expect(open).toHaveBeenCalledWith('https://app.wafflecamp.com'));
    expect(mounted).not.toHaveBeenCalled();
  });

  it('keeps the gate visible and allows retry after a browser failure', async () => {
    vi.mocked(openUrl).mockRejectedValueOnce(new Error('Browser unavailable'));
    render(
      <MobileMaintenanceGate enabled updateReady={false} onUpdate={update}>
        <App />
      </MobileMaintenanceGate>,
    );
    const button = screen.getByText('Open the camp website');
    fireEvent.click(button);
    await screen.findByRole('alert');
    expect(logger.captureException).toHaveBeenCalledWith(expect.any(Error), {
      context: 'maintenance-website',
    });
    expect(mounted).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(openUrl).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('only offers reload after a compatible update is downloaded', async () => {
    const { rerender } = render(
      <MobileMaintenanceGate enabled updateReady={false} onUpdate={update}>
        <App />
      </MobileMaintenanceGate>,
    );
    expect(screen.queryByText('Install available update')).toBeNull();
    rerender(
      <MobileMaintenanceGate enabled updateReady onUpdate={update}>
        <App />
      </MobileMaintenanceGate>,
    );
    fireEvent.click(screen.getByText('Install available update'));
    await waitFor(() => expect(update).toHaveBeenCalledOnce());
    expect(mounted).not.toHaveBeenCalled();
  });

  it('keeps maintenance visible when installing an update fails', async () => {
    update.mockRejectedValue(new Error('Reload failed'));
    render(
      <MobileMaintenanceGate enabled updateReady onUpdate={update}>
        <App />
      </MobileMaintenanceGate>,
    );
    fireEvent.click(screen.getByText('Install available update'));
    await screen.findByText('That did not work. Please try again.');
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(logger.captureException).toHaveBeenCalledWith(expect.any(Error), {
      context: 'maintenance-update',
    });
    expect(mounted).not.toHaveBeenCalled();
  });

  it('prevents overlapping reloads while an update is being applied', async () => {
    let finish: () => void = () => undefined;
    update.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    render(
      <MobileMaintenanceGate enabled updateReady onUpdate={update}>
        <App />
      </MobileMaintenanceGate>,
    );
    const button = screen.getByText('Install available update');
    fireEvent.click(button);
    fireEvent.click(button);
    expect(update).toHaveBeenCalledOnce();
    finish();
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  });
});
