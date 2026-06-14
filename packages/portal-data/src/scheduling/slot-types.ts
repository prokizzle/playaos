export interface AvailableSlot {
  startsAt: string;
  endsAt: string;
  interviewerName?: string;
}

export interface SlotParams {
  durationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  minNoticeHours: number;
  maxDaysAhead: number;
}

export interface AvailabilityWindow {
  interviewerId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

export interface ExistingBookingWindow {
  startsAt: string;
  endsAt: string;
}
