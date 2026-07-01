import { marketingMetadata } from "@/lib/marketing/metadata";
import { fetchPublicEvents } from "@/lib/marketing/playa";

export const metadata = marketingMetadata(
  "Events",
  "Browse Burning Man theme-camp events — classes, workshops, parties, and gatherings hosted by camps across the playa.",
);

// Live upstream data — never statically cached.
export const dynamic = "force-dynamic";

export default async function EventsPage() {
  const events = await fetchPublicEvents();

  return (
    <div className="mx-auto max-w-5xl px-4 py-16 lg:px-8">
      <h1 className="font-semibold text-3xl sm:text-4xl">Playa Events</h1>
      <p className="mt-3 max-w-2xl text-base-content/70">
        Classes, workshops, parties, and gatherings hosted by camps across Burning Man — a free window into what's
        happening on the playa.
      </p>

      {events.length === 0 ? (
        <p className="mt-12 text-base-content/60">Events aren't available right now — check back soon.</p>
      ) : (
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {events.map((event) => (
            <article key={event.uid} className="rounded-lg border border-base-300 p-4">
              <h2 className="font-semibold">{event.title}</h2>
              {event.hosted_by_camp && <p className="mt-1 text-base-content/60 text-sm">{event.hosted_by_camp}</p>}
              {event.description && (
                <p className="mt-2 line-clamp-4 text-base-content/80 text-sm">{event.description}</p>
              )}
              {event.year && <p className="mt-2 text-base-content/50 text-xs">{event.year}</p>}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
