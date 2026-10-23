// app/schedule/[token]/page.tsx
import { getSlots } from "@/lib/playaos/scheduling";
import { BookSlotForm } from "./_components/BookSlotForm";

export const dynamic = "force-dynamic";

export default async function SchedulePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  let slots: { startsAt: string; endsAt: string }[] = [];
  try {
    const res = await getSlots(token);
    slots = res.slots;
  } catch {
    // Token invalid/expired — show a friendly error, not a crash
  }

  if (slots.length === 0) {
    return (
      <main className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="font-display text-3xl uppercase tracking-tight text-base-content">
          No slots available
        </h1>
        <p className="mt-4 text-base-content/60">
          This booking link may have expired or all slots are filled.
          Contact the camp organizers for a new link.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md px-4 py-8">
      <h1 className="font-display text-3xl uppercase tracking-tight text-base-content">
        Book Your Interview
      </h1>
      <p className="mt-2 text-base-content/60 text-sm">
        Select a time slot for your BRC Pickleball Club interview.
      </p>

      <div className="mt-6 grid gap-3">
        {slots.map((slot) => (
          <BookSlotForm
            key={slot.startsAt}
            token={token}
            startsAt={slot.startsAt}
            endsAt={slot.endsAt}
          />
        ))}
      </div>
    </main>
  );
}
