import { notFound, redirect } from "next/navigation";

import { publicBooking } from "@/lib/playaos/public-booking";

export const metadata = { title: "Schedule your interview", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export default async function SchedulePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { token } = await params;
  const details = await publicBooking()
    .details(token)
    .catch(() => notFound());
  const { slots } = details.booking ? { slots: [] } : await publicBooking().slots(token);
  const error = (await searchParams).error;
  async function book(form: FormData) {
    "use server";
    const choice = String(form.get("slot") ?? "").split("|");
    let failed = false;
    try {
      await publicBooking().book(token, {
        slotStart: choice[0],
        interviewerId: choice[1],
        candidateTimezone: String(form.get("timezone") ?? "UTC"),
      });
    } catch {
      failed = true;
    }
    redirect(`/schedule/${encodeURIComponent(token)}${failed ? "?error=booking" : ""}`);
  }
  async function cancel(form: FormData) {
    "use server";
    let failed = false;
    try {
      await publicBooking().cancel(token, { bookingId: String(form.get("bookingId")) });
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
      {error && <p role="alert">We could not complete that request. Please refresh and try again.</p>}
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
