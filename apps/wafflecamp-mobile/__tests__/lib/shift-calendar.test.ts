import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __getEvents,
  __reset,
  __setAvailable,
  __setPermissionStatus,
} from '../../__mocks__/expo-calendar';

// Mock logger before importing the module under test
vi.mock('@/lib/logger', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    captureException: vi.fn(),
  },
}));

import { logger } from '@/lib/logger';
import {
  createShiftEvent,
  deleteAllShiftEvents,
  deleteShiftEventByShiftId,
  requestCalendarPermission,
  syncShiftEvents,
  syncShiftEventsWithPermission,
} from '@/lib/shift-calendar';

function makeShift(overrides: Partial<{
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  type: { name: string };
}> = {}) {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const dateStr = tomorrow.toISOString().split('T')[0];

  return {
    id: 'shift-1',
    date: dateStr,
    startTime: '10:00',
    endTime: '14:00',
    type: { name: 'Kitchen Duty' },
    ...overrides,
  };
}

describe('shift-calendar', () => {
  beforeEach(() => {
    __reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    __reset();
  });

  describe('requestCalendarPermission', () => {
    it('returns true when permission is granted', async () => {
      const result = await requestCalendarPermission();
      expect(result).toBe(true);
    });

    it('returns false when not available', async () => {
      __setAvailable(false);
      const result = await requestCalendarPermission();
      expect(result).toBe(false);
    });

    it('returns false when permission is denied', async () => {
      __setPermissionStatus('denied');
      const result = await requestCalendarPermission();
      expect(result).toBe(false);
    });
  });

  describe('createShiftEvent', () => {
    it('creates a calendar event with correct title and two alarms', async () => {
      const shift = makeShift();
      const eventId = await createShiftEvent(shift);

      expect(eventId).toBeTruthy();

      const events = __getEvents();
      expect(events.size).toBe(1);

      const event = events.get(eventId!);
      expect(event).toBeDefined();
      expect(event!.title).toBe('Kitchen Duty — Waffles & House');
      expect(event!.alarms).toEqual([
        { relativeOffset: -30 },
        { relativeOffset: 0 },
      ]);
      expect(event!.notes).toBe('wafflecamp-shift:shift-1');
    });

    it('skips shifts with start time in the past', async () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const dateStr = yesterday.toISOString().split('T')[0];

      const shift = makeShift({ date: dateStr });
      const eventId = await createShiftEvent(shift);

      expect(eventId).toBeNull();
      expect(__getEvents().size).toBe(0);
    });

    it('returns null when calendar is not available', async () => {
      __setAvailable(false);
      const shift = makeShift();
      const eventId = await createShiftEvent(shift);

      expect(eventId).toBeNull();
    });

    it('handles string type gracefully', async () => {
      const shift = makeShift({ type: undefined });
      // @ts-expect-error -- testing string type fallback
      shift.type = 'Guard Duty';

      const eventId = await createShiftEvent(shift);
      expect(eventId).toBeTruthy();

      const event = __getEvents().get(eventId!);
      expect(event).toBeDefined();
      expect(event!.title).toBe('Guard Duty — Waffles & House');
    });

    it('uses "Shift" as fallback when type is undefined', async () => {
      const shift = makeShift({ type: undefined });
      const eventId = await createShiftEvent(shift);

      const event = __getEvents().get(eventId!);
      expect(event).toBeDefined();
      expect(event!.title).toBe('Shift — Waffles & House');
    });
  });

  describe('deleteShiftEventByShiftId', () => {
    it('is a no-op when calendar is not available', async () => {
      __setAvailable(false);
      await deleteShiftEventByShiftId('shift-1');
      expect(__getEvents().size).toBe(0);
    });

    it('is a no-op when permission is not granted', async () => {
      __setPermissionStatus('denied');
      await deleteShiftEventByShiftId('shift-1');
      expect(__getEvents().size).toBe(0);
    });

    it('deletes the event matching the shift ID', async () => {
      const shift = makeShift();
      await createShiftEvent(shift);
      expect(__getEvents().size).toBe(1);

      await deleteShiftEventByShiftId('shift-1');
      expect(__getEvents().size).toBe(0);
    });

    it('does nothing if no matching event exists', async () => {
      await deleteShiftEventByShiftId('nonexistent');
      expect(__getEvents().size).toBe(0);
    });

    it('does nothing when calendar exists but shiftId has no event', async () => {
      // Create an event for shift-1 (creates the app calendar too)
      await createShiftEvent(makeShift({ id: 'shift-1' }));
      expect(__getEvents().size).toBe(1);

      // deleteShiftEventByShiftId for a different ID — calendar found but no event
      await deleteShiftEventByShiftId('shift-999');
      expect(__getEvents().size).toBe(1); // shift-1 event untouched
    });
  });

  describe('syncShiftEvents', () => {
    it('creates events for new shifts', async () => {
      const shifts = [makeShift({ id: 'shift-a' }), makeShift({ id: 'shift-b' })];
      await syncShiftEvents(shifts);

      expect(__getEvents().size).toBe(2);
    });

    it('skips creating events for past shifts in the current list', async () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const dateStr = yesterday.toISOString().split('T')[0];
      const pastShift = makeShift({ id: 'past-shift', date: dateStr });

      await syncShiftEvents([pastShift]);
      expect(__getEvents().size).toBe(0);
    });

    it('deletes events for shifts no longer in the list', async () => {
      // Create events for two shifts
      const shiftA = makeShift({ id: 'shift-a' });
      const shiftB = makeShift({ id: 'shift-b' });
      await syncShiftEvents([shiftA, shiftB]);
      expect(__getEvents().size).toBe(2);

      // Sync with only one shift — the other should be removed
      await syncShiftEvents([shiftA]);
      expect(__getEvents().size).toBe(1);

      // Verify remaining event is for shift-a
      const remaining = Array.from(__getEvents().values());
      expect(remaining[0].notes).toBe('wafflecamp-shift:shift-a');
    });

    it('does not duplicate existing events', async () => {
      const shift = makeShift({ id: 'shift-a' });
      await syncShiftEvents([shift]);
      expect(__getEvents().size).toBe(1);

      await syncShiftEvents([shift]);
      expect(__getEvents().size).toBe(1);
    });

    it('is a no-op when calendar is not available', async () => {
      __setAvailable(false);
      await syncShiftEvents([makeShift()]);
      expect(__getEvents().size).toBe(0);
    });

    it('is a no-op when permission is not granted', async () => {
      __setPermissionStatus('denied');
      await syncShiftEvents([makeShift()]);
      expect(__getEvents().size).toBe(0);
    });

    it('ignores events without notes or non-prefix notes during sync', async () => {
      const Calendar = await import('expo-calendar');
      // First sync to create the app calendar
      const shift = makeShift({ id: 'shift-a' });
      await syncShiftEvents([shift]);
      expect(__getEvents().size).toBe(1);

      const calendarId = 'cal-1';
      vi.spyOn(Calendar.ExpoCalendar, 'get').mockResolvedValue({
        id: calendarId,
        title: 'Waffles & House Shifts',
        listEvents: vi.fn().mockResolvedValue([
          { id: 'evt-no-notes', notes: undefined },
          { id: 'evt-other-notes', notes: 'some-other-prefix:xyz' },
          { id: 'evt-1', notes: 'wafflecamp-shift:shift-a' },
        ]),
      } as never);

      // Sync with shift-a still present — evt-no-notes and evt-other-notes ignored
      await syncShiftEvents([shift]);
      expect(__getEvents().size).toBe(1);

      vi.restoreAllMocks();
    });
  });

  describe('syncShiftEventsWithPermission', () => {
    it('requests permission and syncs when upcoming shifts exist', async () => {
      const calendarMod = await import('@/lib/calendar');
      vi.spyOn(calendarMod, 'hasCalendarPermission')
        .mockResolvedValueOnce(false)
        .mockResolvedValue(true);
      vi.spyOn(calendarMod, 'requestCalendarPermission').mockResolvedValue(true);
      const shift = makeShift({ id: 'shift-a' });

      await syncShiftEventsWithPermission([shift]);

      expect(calendarMod.requestCalendarPermission).toHaveBeenCalled();
      expect(__getEvents().size).toBe(1);

      vi.restoreAllMocks();
    });

    it('skips permission prompt when there are no upcoming shifts', async () => {
      __setPermissionStatus('undetermined');
      const requestSpy = vi.spyOn(
        await import('@/lib/calendar'),
        'requestCalendarPermission',
      );

      const pastDate = new Date();
      pastDate.setDate(pastDate.getDate() - 1);
      const dateStr = pastDate.toISOString().slice(0, 10);
      const shift = makeShift({ id: 'shift-past', date: dateStr });

      await syncShiftEventsWithPermission([shift]);

      expect(requestSpy).not.toHaveBeenCalled();
      expect(__getEvents().size).toBe(0);

      requestSpy.mockRestore();
    });

    it('does not sync when permission is denied', async () => {
      __setPermissionStatus('undetermined');
      const Calendar = await import('expo-calendar');
      vi.spyOn(Calendar, 'requestCalendarPermissions').mockResolvedValue({
        status: 'denied',
        granted: false,
        canAskAgain: true,
        expires: 'never',
      } as any);

      await syncShiftEventsWithPermission([makeShift({ id: 'shift-a' })]);

      expect(__getEvents().size).toBe(0);

      vi.restoreAllMocks();
    });
  });

  describe('deleteAllShiftEvents', () => {
    it('deletes all shift events', async () => {
      await syncShiftEvents([
        makeShift({ id: 'shift-a' }),
        makeShift({ id: 'shift-b' }),
      ]);
      expect(__getEvents().size).toBe(2);

      await deleteAllShiftEvents();
      expect(__getEvents().size).toBe(0);
    });

    it('is a no-op when no calendar exists', async () => {
      // No events created, so no app calendar
      await deleteAllShiftEvents();
      expect(__getEvents().size).toBe(0);
    });

    it('is a no-op when calendar is not available', async () => {
      __setAvailable(false);
      await deleteAllShiftEvents();
      expect(__getEvents().size).toBe(0);
    });

    it('is a no-op when permission is not granted', async () => {
      __setPermissionStatus('denied');
      await deleteAllShiftEvents();
      expect(__getEvents().size).toBe(0);
    });
  });

  describe('error handling', () => {
    it('catches and logs errors, never throws', async () => {
      // Force an error by spying on the mock's isAvailableAsync
      const Calendar = await import('expo-calendar');
      vi.spyOn(Calendar, 'requestCalendarPermissions').mockImplementation(() => {
        throw new Error('test error');
      });

      // Should not throw
      const result = await requestCalendarPermission();
      expect(result).toBe(false);
      expect(logger.captureException).toHaveBeenCalled();

      vi.restoreAllMocks();
    });

    it('syncShiftEvents is a no-op when permission check throws', async () => {
      const Calendar = await import('expo-calendar');
      vi.spyOn(Calendar, 'getCalendarPermissions').mockImplementation(() => {
        throw new Error('permissions failed');
      });

      await expect(syncShiftEvents([makeShift()])).resolves.toBeUndefined();
      expect(logger.captureException).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ context: 'calendar-has-permission' }),
      );

      vi.restoreAllMocks();
    });

    it('deleteShiftEventByShiftId is a no-op when permission check throws', async () => {
      const Calendar = await import('expo-calendar');
      vi.spyOn(Calendar, 'getCalendarPermissions').mockImplementation(() => {
        throw new Error('permissions failed');
      });

      await expect(deleteShiftEventByShiftId('shift-del')).resolves.toBeUndefined();
      expect(logger.captureException).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ context: 'calendar-has-permission' }),
      );

      vi.restoreAllMocks();
    });

    it('deleteAllShiftEvents is a no-op when permission check throws', async () => {
      const Calendar = await import('expo-calendar');
      vi.spyOn(Calendar, 'getCalendarPermissions').mockImplementation(() => {
        throw new Error('permissions failed');
      });

      await expect(deleteAllShiftEvents()).resolves.toBeUndefined();
      expect(logger.captureException).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ context: 'calendar-has-permission' }),
      );

      vi.restoreAllMocks();
    });
  });
});
