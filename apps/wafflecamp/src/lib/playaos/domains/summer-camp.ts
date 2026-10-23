import type {
  SummerCampEvent as ApiEvent,
  SummerCampRsvp as ApiRsvp,
  PlayaOSClient,
  SummerCampRsvpInput,
} from "@playaos/api-client";

import type { SummerCampAttendee, SummerCampEvent, SummerCampRSVP } from "@/app/(portal)/member/summer-camp/types";
import { NotFoundError } from "@/lib/errors/errors";

function eventFromApi(event: ApiEvent): SummerCampEvent {
  return {
    id: event.id,
    name: event.name,
    year: event.year,
    start_date: event.startDate,
    end_date: event.endDate,
    location: event.location,
    description: event.description,
    max_attendees: event.maxAttendees,
    food_cost_per_person: event.foodCostPerPerson == null ? null : Number(event.foodCostPerPerson),
    is_active: true,
    hero_image_url: event.heroImageUrl,
    tagline: event.tagline,
    details_markdown: event.detailsMarkdown,
    itinerary: event.itinerary as SummerCampEvent["itinerary"],
    packing_list: event.packingList as SummerCampEvent["packing_list"],
    directions_url: event.directionsUrl,
    directions_notes: event.directionsNotes,
    group_chat_url: event.groupChatUrl,
    registration_deadline: event.registrationDeadline,
    available_nights: event.availableNights,
    cost_per_night: event.costPerNight == null ? null : Number(event.costPerNight),
  };
}
function rsvpFromApi(rsvp: ApiRsvp, memberId: string): SummerCampRSVP {
  return {
    id: rsvp.id,
    user_id: memberId,
    event_id: rsvp.eventId,
    status: rsvp.status,
    nights_attending: rsvp.nightsAttending,
    is_day_trip_only: rsvp.isDayTripOnly,
    dietary_restrictions: rsvp.dietaryRestrictions,
    owes_food: rsvp.owesFood,
    amount_paid: rsvp.amountPaid == null ? null : Number(rsvp.amountPaid),
    notes: rsvp.notes,
  };
}

/** Every operation is bound to the acting member; RSVP ids cannot select another account. */
export function buildSummerCampDomain(getClient: () => PlayaOSClient) {
  return {
    async page(memberId: string, year: number) {
      const client = getClient().summerCamp;
      const event = (await client.listEvents()).find((event) => event.year === year);
      if (!event) return { event: null, rsvp: null, attendees: [] as SummerCampAttendee[] };
      const [rsvp, attendees] = await Promise.all([client.getMyRsvp(event.id), client.listAttendees(event.id)]);
      return {
        event: eventFromApi(event),
        rsvp: rsvp ? rsvpFromApi(rsvp, memberId) : null,
        attendees: attendees.map((attendee) => ({
          user_id: attendee.profileId,
          nights_attending: attendee.nightsAttending,
          is_day_trip_only: attendee.isDayTripOnly,
          profile: {
            name: attendee.profile.name,
            playa_name: attendee.profile.playaName,
            profile_photo_path: attendee.profile.profilePhotoPath,
          },
        })),
      };
    },
    async submit(eventId: string, input: SummerCampRsvpInput) {
      await getClient().summerCamp.rsvp(eventId, input);
    },
    async cancel(rsvpId: string) {
      const client = getClient().summerCamp;
      for (const event of await client.listEvents()) {
        const rsvp = await client.getMyRsvp(event.id);
        if (rsvp?.id === rsvpId) {
          await client.cancelRsvp(event.id);
          return;
        }
      }
      throw new NotFoundError("RSVP");
    },
  };
}
export type SummerCampDomain = ReturnType<typeof buildSummerCampDomain>;
