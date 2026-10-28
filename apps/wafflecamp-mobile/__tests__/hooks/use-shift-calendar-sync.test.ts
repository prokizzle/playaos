import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createWrapper } from './test-utils';

vi.mock('@/hooks/use-profile', () => ({
  useProfile: vi.fn(),
}));

vi.mock('@/hooks/use-shifts', () => ({
  useMyShifts: vi.fn(),
}));

vi.mock('@/lib/shift-calendar', () => ({
  syncShiftEventsWithPermission: vi.fn(),
  deleteAllShiftEvents: vi.fn(),
}));

import { useProfile } from '@/hooks/use-profile';
import { useMyShifts } from '@/hooks/use-shifts';
import { syncShiftEventsWithPermission, deleteAllShiftEvents } from '@/lib/shift-calendar';
import { useShiftCalendarSync } from '@/hooks/use-shift-calendar-sync';

const mockUseProfile = vi.mocked(useProfile);
const mockUseMyShifts = vi.mocked(useMyShifts);

describe('useShiftCalendarSync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does nothing when shifts are undefined', () => {
    mockUseMyShifts.mockReturnValue({
      data: undefined,
    } as any);
    mockUseProfile.mockReturnValue({
      data: undefined,
    } as any);

    renderHook(() => useShiftCalendarSync(), { wrapper: createWrapper() });

    expect(syncShiftEventsWithPermission).not.toHaveBeenCalled();
    expect(deleteAllShiftEvents).not.toHaveBeenCalled();
  });

  it('calls syncShiftEventsWithPermission when shift_reminders is true (default)', () => {
    const shifts = [{ id: 's1', date: '2026-08-25', startTime: '08:00', endTime: '12:00' }];
    mockUseMyShifts.mockReturnValue({
      data: { shifts },
    } as any);
    mockUseProfile.mockReturnValue({
      data: { pushNotificationPrefs: { shift_reminders: true } },
    } as any);

    renderHook(() => useShiftCalendarSync(), { wrapper: createWrapper() });

    expect(syncShiftEventsWithPermission).toHaveBeenCalledWith(shifts);
    expect(deleteAllShiftEvents).not.toHaveBeenCalled();
  });

  it('calls syncShiftEventsWithPermission when pushNotificationPrefs is undefined (defaults to true)', () => {
    const shifts = [{ id: 's1', date: '2026-08-25', startTime: '08:00', endTime: '12:00' }];
    mockUseMyShifts.mockReturnValue({
      data: { shifts },
    } as any);
    mockUseProfile.mockReturnValue({
      data: { pushNotificationPrefs: undefined },
    } as any);

    renderHook(() => useShiftCalendarSync(), { wrapper: createWrapper() });

    expect(syncShiftEventsWithPermission).toHaveBeenCalledWith(shifts);
  });

  it('calls deleteAllShiftEvents when shift_reminders is false', () => {
    const shifts = [{ id: 's1', date: '2026-08-25', startTime: '08:00', endTime: '12:00' }];
    mockUseMyShifts.mockReturnValue({
      data: { shifts },
    } as any);
    mockUseProfile.mockReturnValue({
      data: { pushNotificationPrefs: { shift_reminders: false } },
    } as any);

    renderHook(() => useShiftCalendarSync(), { wrapper: createWrapper() });

    expect(deleteAllShiftEvents).toHaveBeenCalled();
    expect(syncShiftEventsWithPermission).not.toHaveBeenCalled();
  });

  it('calls syncShiftEventsWithPermission with empty array when shifts is empty', () => {
    mockUseMyShifts.mockReturnValue({
      data: { shifts: [] },
    } as any);
    mockUseProfile.mockReturnValue({
      data: { pushNotificationPrefs: { shift_reminders: true } },
    } as any);

    renderHook(() => useShiftCalendarSync(), { wrapper: createWrapper() });

    expect(syncShiftEventsWithPermission).toHaveBeenCalledWith([]);
  });

  it('calls deleteAllShiftEvents with empty shifts when reminders off', () => {
    mockUseMyShifts.mockReturnValue({
      data: { shifts: [] },
    } as any);
    mockUseProfile.mockReturnValue({
      data: { pushNotificationPrefs: { shift_reminders: false } },
    } as any);

    renderHook(() => useShiftCalendarSync(), { wrapper: createWrapper() });

    expect(deleteAllShiftEvents).toHaveBeenCalled();
    expect(syncShiftEventsWithPermission).not.toHaveBeenCalled();
  });

  it('does nothing while profile is still loading', () => {
    const shifts = [{ id: 's1', date: '2026-08-25', startTime: '08:00', endTime: '12:00' }];
    mockUseMyShifts.mockReturnValue({
      data: { shifts },
    } as any);
    mockUseProfile.mockReturnValue({
      data: undefined,
    } as any);

    renderHook(() => useShiftCalendarSync(), { wrapper: createWrapper() });

    expect(syncShiftEventsWithPermission).not.toHaveBeenCalled();
    expect(deleteAllShiftEvents).not.toHaveBeenCalled();
  });
  it('keeps untimed shifts out of calendar sync without inventing times', () => {
    const scheduled = { id: 's1', date: '2030-08-25', startTime: '08:00', endTime: '12:00' };
    mockUseMyShifts.mockReturnValue({
      data: {
        shifts: [
          scheduled,
          { ...scheduled, id: 's2', startTime: '' },
          { ...scheduled, id: 's3', endTime: '' },
        ],
      },
    } as ReturnType<typeof useMyShifts>);
    mockUseProfile.mockReturnValue({
      data: { pushNotificationPrefs: { shift_reminders: true } },
    } as ReturnType<typeof useProfile>);
    renderHook(() => useShiftCalendarSync(), { wrapper: createWrapper() });
    expect(syncShiftEventsWithPermission).toHaveBeenCalledWith([scheduled]);
  });

});
