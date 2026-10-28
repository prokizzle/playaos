import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Platform } from 'react-native';
import { logger } from '@/lib/logger';
import {
  __reset,
  __setAvailable,
  __setPermissionStatus,
} from '../../__mocks__/expo-calendar';

vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
}));

vi.mock('@/lib/logger', () => ({
  logger: {
    captureException: vi.fn(),
  },
}));

describe('calendar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __reset();
  });

  describe('getCalendarModule', () => {
    it('returns module if available', async () => {
      const { getCalendarModule } = await import('../../lib/calendar');
      const mod = await getCalendarModule();
      expect(mod).toBeDefined();
    });

    it('handles import failure and logs', async () => {
      vi.doMock('expo-calendar', () => {
        throw new Error('Not found');
      });

      const { getCalendarModule } = await import('../../lib/calendar');
      const mod = await getCalendarModule();
      expect(mod).toBeNull();
      expect(logger.captureException).toHaveBeenCalledWith(expect.any(Error), {
        context: 'calendar-load-module',
      });

      vi.doUnmock('expo-calendar');
    });
  });

  describe('requestCalendarPermission', () => {
    it('requests permission even when getCalendars would fail without grant', async () => {
      __setPermissionStatus('undetermined');
      const Calendar = await import('expo-calendar');
      const requestSpy = vi.spyOn(Calendar, 'requestCalendarPermissions');

      const { requestCalendarPermission } = await import('../../lib/calendar');
      const res = await requestCalendarPermission();

      expect(requestSpy).toHaveBeenCalled();
      expect(res).toBe(false);

      requestSpy.mockRestore();
    });

    it('handles errors', async () => {
      const Calendar = await import('expo-calendar');
      vi.spyOn(Calendar, 'requestCalendarPermissions').mockRejectedValue(new Error('fail'));

      const { requestCalendarPermission } = await import('../../lib/calendar');
      const res = await requestCalendarPermission();
      expect(res).toBe(false);
      expect(logger.captureException).toHaveBeenCalled();

      vi.restoreAllMocks();
    });

    it('returns false when calendar not available', async () => {
      __setAvailable(false);
      const { requestCalendarPermission } = await import('../../lib/calendar');
      const res = await requestCalendarPermission();
      expect(res).toBe(false);
    });

    it('returns true when permission granted', async () => {
      __setPermissionStatus('granted');
      const { requestCalendarPermission } = await import('../../lib/calendar');
      const res = await requestCalendarPermission();
      expect(res).toBe(true);
    });

    it('returns false when permission denied', async () => {
      __setPermissionStatus('denied');
      const { requestCalendarPermission } = await import('../../lib/calendar');
      const res = await requestCalendarPermission();
      expect(res).toBe(false);
    });
  });

  describe('hasCalendarPermission', () => {
    it('returns false and logs when getCalendarPermissions throws', async () => {
      const Calendar = await import('expo-calendar');
      vi.spyOn(Calendar, 'getCalendarPermissions').mockRejectedValue(new Error('fail'));

      const { hasCalendarPermission } = await import('../../lib/calendar');
      const res = await hasCalendarPermission();

      expect(res).toBe(false);
      expect(logger.captureException).toHaveBeenCalled();

      vi.restoreAllMocks();
    });
  });

  describe('getOrCreateCalendar', () => {
    it('handles errors', async () => {
      const Calendar = await import('expo-calendar');
      vi.spyOn(Calendar, 'getCalendars').mockRejectedValue(new Error('fail'));

      const { getOrCreateCalendar } = await import('../../lib/calendar');
      const res = await getOrCreateCalendar('Title', 'name');
      expect(res).toBeNull();
      expect(logger.captureException).toHaveBeenCalled();

      vi.restoreAllMocks();
    });

    it('returns existing calendar id when found', async () => {
      const Calendar = await import('expo-calendar');
      await Calendar.createCalendar({
        title: 'My Calendar',
        source: { type: 'local', name: 'local' },
      });

      const { getOrCreateCalendar } = await import('../../lib/calendar');
      const res = await getOrCreateCalendar('My Calendar', 'my-cal');
      expect(res).toBe('cal-1');
    });

    it('creates calendar on iOS using local source', async () => {
      const Calendar = await import('expo-calendar');
      await Calendar.createCalendar({
        title: 'Other',
        source: { type: 'local', name: 'local' },
      });

      const { getOrCreateCalendar } = await import('../../lib/calendar');
      const res = await getOrCreateCalendar('My Calendar', 'my-cal');
      expect(res).toBe('cal-2');
    });

    it('creates calendar on Android with local account source', async () => {
      (Platform as { OS: string }).OS = 'android';
      const { getOrCreateCalendar } = await import('../../lib/calendar');
      const res = await getOrCreateCalendar('My Calendar', 'my-cal');
      expect(res).toBe('cal-1');
      (Platform as { OS: string }).OS = 'ios';
    });

    it('returns null when no calendar source found on iOS', async () => {
      const { getOrCreateCalendar } = await import('../../lib/calendar');
      const res = await getOrCreateCalendar('My Calendar', 'my-cal');
      expect(res).toBeNull();
    });
  });

  describe('createCalendarEvent', () => {
    it('handles errors', async () => {
      const Calendar = await import('expo-calendar');
      const calendar = await Calendar.createCalendar({ title: 'T', source: { type: 'local', name: 'local' } });
      vi.spyOn(Calendar.ExpoCalendar, 'get').mockResolvedValue({
        id: calendar.id,
        createEvent: vi.fn().mockRejectedValue(new Error('fail')),
      } as never);

      const { createCalendarEvent } = await import('../../lib/calendar');
      const res = await createCalendarEvent(calendar.id, {
        title: 'T',
        startDate: new Date(),
        endDate: new Date(),
      });
      expect(res).toBeNull();
      expect(logger.captureException).toHaveBeenCalled();

      vi.restoreAllMocks();
    });

    it('creates event and returns id', async () => {
      const Calendar = await import('expo-calendar');
      const calendar = await Calendar.createCalendar({ title: 'T', source: { type: 'local', name: 'local' } });

      const { createCalendarEvent } = await import('../../lib/calendar');
      const res = await createCalendarEvent(calendar.id, {
        title: 'Test Event',
        startDate: new Date('2025-01-01T10:00:00'),
        endDate: new Date('2025-01-01T12:00:00'),
      });
      expect(res).toBe('evt-1');
    });

    it('uses provided timeZone instead of default', async () => {
      const Calendar = await import('expo-calendar');
      const calendar = await Calendar.createCalendar({ title: 'T', source: { type: 'local', name: 'local' } });
      const createEvent = vi.fn().mockResolvedValue({ id: 'evt-1' });
      vi.spyOn(Calendar.ExpoCalendar, 'get').mockResolvedValue({
        id: calendar.id,
        createEvent,
      } as never);

      const { createCalendarEvent } = await import('../../lib/calendar');
      await createCalendarEvent(calendar.id, {
        title: 'T',
        startDate: new Date(),
        endDate: new Date(),
        timeZone: 'Europe/Berlin',
      });

      expect(createEvent).toHaveBeenCalledWith(
        expect.objectContaining({ timeZone: 'Europe/Berlin' }),
      );

      vi.restoreAllMocks();
    });
  });
});
