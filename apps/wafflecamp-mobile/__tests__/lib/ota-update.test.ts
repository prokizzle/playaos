import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { logger } from '@/lib/logger';
import { runOtaUpdateCheck } from '@/lib/ota-update';

describe('runOtaUpdateCheck', () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('returns false when no update is available', async () => {
    const updates = {
      checkForUpdateAsync: vi.fn().mockResolvedValue({ isAvailable: false }),
      fetchUpdateAsync: vi.fn(),
      reloadAsync: vi.fn(),
    };

    await expect(runOtaUpdateCheck(updates)).resolves.toBe(false);
    expect(updates.fetchUpdateAsync).not.toHaveBeenCalled();
  });

  it('returns false when update exists but is not new', async () => {
    const updates = {
      checkForUpdateAsync: vi.fn().mockResolvedValue({ isAvailable: true }),
      fetchUpdateAsync: vi.fn().mockResolvedValue({ isNew: false }),
      reloadAsync: vi.fn(),
    };

    await expect(runOtaUpdateCheck(updates)).resolves.toBe(false);
  });

  it('returns true when update is available and new', async () => {
    const updates = {
      checkForUpdateAsync: vi.fn().mockResolvedValue({ isAvailable: true }),
      fetchUpdateAsync: vi.fn().mockResolvedValue({ isNew: true }),
      reloadAsync: vi.fn(),
    };

    await expect(runOtaUpdateCheck(updates)).resolves.toBe(true);
  });

  it('logs and returns false when check throws', async () => {
    const updates = {
      checkForUpdateAsync: vi.fn().mockRejectedValue(new Error('Network error')),
      fetchUpdateAsync: vi.fn(),
      reloadAsync: vi.fn(),
    };

    await expect(runOtaUpdateCheck(updates)).resolves.toBe(false);
    expect(warnSpy).toHaveBeenCalledWith('OTA update check failed', expect.any(Object));
  });
});
