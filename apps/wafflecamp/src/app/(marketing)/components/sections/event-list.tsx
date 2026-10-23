import Image from "next/image";

import { format } from "date-fns";
import { Calendar } from "lucide-react";

import { urlFor } from "@/lib/sanity/image";
import type { EventListSection, SanityEvent } from "@/lib/sanity/types";

interface EventListProps {
  section: EventListSection;
  events: SanityEvent[];
}

export function EventList({ section, events }: EventListProps) {
  return (
    <section className="px-6 py-20 md:py-32">
      <div className="mx-auto max-w-7xl">
        {section.heading && (
          <h2 className="marketing-fade-up mb-16 text-center font-black text-4xl tracking-tight md:text-5xl">
            {section.heading}
          </h2>
        )}
        <div className="grid gap-6 md:grid-cols-2">
          {events?.map((event) => (
            <div
              key={event._id}
              className="group flex gap-6 border-2 border-base-300 bg-base-100 p-6 transition-all duration-200 hover:border-primary hover:shadow-[4px_4px_0_0_rgba(0,0,0,1)]"
            >
              {event.image && (
                <div className="relative h-32 w-32 shrink-0 overflow-hidden">
                  <Image
                    src={urlFor(event.image).width(256).height(256).quality(80).url()}
                    alt={event.name}
                    fill
                    className="object-cover transition-transform duration-300 group-hover:scale-105"
                    sizes="128px"
                  />
                </div>
              )}
              <div>
                <h3 className="mb-1 font-bold text-xl">{event.name}</h3>
                <p className="mb-2 flex items-center gap-1.5 text-base-content/50 text-sm">
                  <Calendar className="h-3.5 w-3.5" />
                  {format(new Date(event.date), "MMMM d, yyyy")}
                </p>
                {event.description && <p className="text-base-content/70 leading-relaxed">{event.description}</p>}
              </div>
            </div>
          ))}
          {(!events || events.length === 0) && (
            <p className="col-span-full text-center text-base-content/50">No events yet. Check back soon!</p>
          )}
        </div>
      </div>
    </section>
  );
}
