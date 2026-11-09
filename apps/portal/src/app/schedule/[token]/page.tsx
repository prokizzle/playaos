import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { resolveOrgFromHost } from "@playa-os/portal-auth";
import {
  bookPublicInterview,
  cancelPublicInterview,
  getPublicBooking,
  getPublicBookingSlots,
  PublicBookingError,
} from "@playa-os/portal-data/scheduling/public-booking";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";

export const metadata = { title: "Schedule your interview", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
async function orgId() {
  const h = await headers();
  const org = await resolveOrgFromHost(h.get("x-org-host") ?? h.get("host") ?? "");
  if (!org) notFound();
  return org.id;
}
export default async function SchedulePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { token } = await params;
  const scope = await orgId();
  const details = await getPublicBooking(token, scope).catch((error: unknown) => {
    if (error instanceof PublicBookingError) notFound();
    throw error;
  });
  const { slots } = details.booking ? { slots: [] } : await getPublicBookingSlots(token, scope);
  const error = (await searchParams).error;
  async function book(form: FormData) {
    "use server";
    const choice = String(form.get("slot") ?? "").split("|");
    let failed: "booking" | "event_read_only" | null = null;
    try {
      await bookPublicInterview(
        token,
        { slotStart: choice[0], interviewerId: choice[1], candidateTimezone: String(form.get("timezone") ?? "UTC") },
        await orgId(),
      );
    } catch (error) {
      failed = error instanceof EventReadOnlyError ? "event_read_only" : "booking";
    }
    redirect(`/schedule/${encodeURIComponent(token)}${failed ? `?error=${failed}` : ""}`);
  }
  async function cancel(form: FormData) {
    "use server";
    let failed = false;
    try {
      await cancelPublicInterview(token, String(form.get("bookingId")), await orgId());
    } catch {
      failed = true;
    }
    redirect(`/schedule/${encodeURIComponent(token)}${failed ? "?error=cancel" : ""}`);
  }
  return (
    <main className="mx-auto max-w-xl space-y-6 p-6">
      <h1 className="font-semibold text-2xl">{details.title}</h1>
      <p>{details.description}</p>
      <p>
        {details.durationMinutes} minutes · {details.candidateName}
      </p>
      {error === "event_read_only" ? (
        <p role="alert">This event is archived, so new interviews can no longer be booked.</p>
      ) : (
        error && <p role="alert">We could not complete that request. Please refresh and try again.</p>
      )}
      {details.booking ? (
        <section className="space-y-4">
          <h2 className="font-semibold">Your interview is confirmed</h2>
          <p>{new Date(details.booking.startsAt).toUTCString()}</p>
          <form action={cancel}>
            <input type="hidden" name="bookingId" value={details.booking.id} />
            <button className="btn" type="submit">
              Cancel interview
            </button>
          </form>
        </section>
      ) : slots.length ? (
        <form action={book} className="space-y-4">
          <label className="block">
            Available times (UTC)
            <select name="slot" required className="select block w-full">
              {slots.map((slot) => (
                <option key={`${slot.start}-${slot.interviewerId}`} value={`${slot.start}|${slot.interviewerId}`}>
                  {new Date(slot.start).toUTCString()}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Your timezone
            <input
              name="timezone"
              defaultValue="UTC"
              required
              className="input block w-full"
              placeholder="America/Los_Angeles"
            />
          </label>
          <button className="btn btn-primary" type="submit">
            Confirm interview
          </button>
        </form>
      ) : (
        <p>No times are currently available. Please contact your camp interviewer.</p>
      )}
    </main>
  );
}
