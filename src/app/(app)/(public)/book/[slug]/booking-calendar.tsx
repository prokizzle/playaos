"use client";

import { useEffect, useState } from "react";

import { format, isSameDay, parseISO, startOfDay } from "date-fns";
import { Calendar, Clock, Loader2 } from "lucide-react";
import { DayPicker } from "react-day-picker";

import "react-day-picker/style.css";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";

interface Slot {
  start: string;
  end: string;
  startLocal: string;
  endLocal: string;
  interviewerId: string;
}

interface BookingCalendarProps {
  slug: string;
  duration: number;
  applicant: { id: string; name: string | null; email: string } | null;
}

export function BookingCalendar({ slug, duration, applicant }: BookingCalendarProps) {
  const [timezone, setTimezone] = useState<string>("");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState<Date | undefined>();
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  // Form state for non-applicant bookings
  const [name, _setName] = useState(applicant?.name || "");
  const [email, _setEmail] = useState(applicant?.email || "");

  // Detect timezone on mount
  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    setTimezone(tz);
  }, []);

  // Fetch slots when timezone is set
  useEffect(() => {
    if (!timezone) return;

    async function fetchSlots() {
      setLoading(true);
      setError(null);

      try {
        const response = await fetch(`/api/booking/${slug}/slots?timezone=${encodeURIComponent(timezone)}`);

        if (!response.ok) {
          throw new Error("Failed to load available times");
        }

        const data = await response.json();
        setSlots(data.slots || []);
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : "Something went wrong";
        setError(errorMessage);
        logError(err, { action: "BookingCalendar.fetchSlots", extra: { slug, timezone } });
      } finally {
        setLoading(false);
      }
    }

    fetchSlots();
  }, [slug, timezone]);

  // Get dates that have available slots
  const availableDates = new Set(slots.map((slot) => startOfDay(parseISO(slot.startLocal)).toISOString()));

  // Get slots for selected date
  const slotsForDate = selectedDate ? slots.filter((slot) => isSameDay(parseISO(slot.startLocal), selectedDate)) : [];

  // Handle booking submission
  async function handleBook() {
    if (!selectedSlot || !name || !email || !applicant?.id) return;

    setBooking(true);
    setError(null);

    try {
      const response = await fetch(`/api/booking/${slug}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicationId: applicant.id,
          slotStart: selectedSlot.start,
          candidateName: name,
          candidateEmail: email,
          candidateTimezone: timezone,
          interviewerId: selectedSlot.interviewerId,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Booking failed");
      }

      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Booking failed");
    } finally {
      setBooking(false);
    }
  }

  if (success) {
    return (
      <div className="rounded-xl bg-base-100 p-8 text-center shadow-lg">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-success/20">
          <Calendar className="h-8 w-8 text-success" />
        </div>
        <h2 className="mb-2 font-bold text-2xl text-base-content">Interview Scheduled!</h2>
        <p className="mb-4 text-base-content/70">
          We&apos;ve sent a confirmation email to <strong>{email}</strong> with all the details.
        </p>
        <p className="text-base-content/60 text-sm">Check your email for the video call link. See you soon!</p>
      </div>
    );
  }

  if (!applicant) {
    return (
      <div className="rounded-xl bg-base-100 p-8 text-center shadow-lg">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-warning/20">
          <Calendar className="h-8 w-8 text-warning" />
        </div>
        <h2 className="mb-2 font-bold text-2xl text-base-content">Invalid Booking Link</h2>
        <p className="text-base-content/70">
          This booking link requires a valid application. Please use the link from your interview invitation email.
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl bg-base-100 shadow-lg">
      <div className="grid divide-y divide-base-300 md:grid-cols-2 md:divide-x md:divide-y-0">
        {/* Calendar Section */}
        <div className="p-6">
          <h2 className="mb-4 flex items-center gap-2 font-semibold text-base-content">
            <Calendar className="h-5 w-5" />
            Select a Date
          </h2>

          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
          ) : (
            <DayPicker
              mode="single"
              selected={selectedDate}
              onSelect={(date) => {
                setSelectedDate(date);
                setSelectedSlot(null);
              }}
              disabled={(date) => !availableDates.has(startOfDay(date).toISOString())}
              className="mx-auto"
            />
          )}

          <div className="mt-4 text-base-content/60 text-sm">
            <p>Timezone: {timezone}</p>
          </div>
        </div>

        {/* Time Slots Section */}
        <div className="p-6">
          <h2 className="mb-4 flex items-center gap-2 font-semibold text-base-content">
            <Clock className="h-5 w-5" />
            {selectedDate ? format(selectedDate, "EEEE, MMMM d") : "Select a Time"}
          </h2>

          {!selectedDate ? (
            <p className="py-8 text-center text-base-content/60">Please select a date to see available times</p>
          ) : slotsForDate.length === 0 ? (
            <p className="py-8 text-center text-base-content/60">No times available on this date</p>
          ) : (
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {slotsForDate.map((slot) => {
                const slotTime = parseISO(slot.startLocal);
                const isSelected = selectedSlot?.start === slot.start;

                return (
                  <button
                    type="button"
                    key={slot.start}
                    onClick={() => setSelectedSlot(slot)}
                    className={`w-full rounded-lg border px-4 py-3 text-left transition-colors ${
                      isSelected
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-base-300 hover:border-primary hover:bg-base-200"
                    }`}
                  >
                    {format(slotTime, "h:mm a")}
                  </button>
                );
              })}
            </div>
          )}

          {selectedSlot && (
            <div className="mt-6 space-y-4 border-base-300 border-t pt-6">
              <div className="rounded-lg bg-base-200 p-3">
                <p className="font-medium text-sm">Booking for:</p>
                <p className="text-base-content">{name}</p>
                <p className="text-base-content/60 text-sm">{email}</p>
              </div>

              {error && (
                <div className="alert alert-error">
                  <span>{error}</span>
                </div>
              )}

              <Button
                variant="primary"
                className="w-full"
                onClick={handleBook}
                loading={booking}
                loadingLabel={
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Scheduling...
                  </>
                }
                disabled={!name || !email}
              >
                {`Confirm ${duration} Minute Interview`}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
