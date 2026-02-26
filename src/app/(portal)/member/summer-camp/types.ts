export interface SummerCampEvent {
  id: string;
  name: string;
  year: number;
  start_date: string;
  end_date: string;
  location: string | null;
  description: string | null;
  max_attendees: number | null;
  food_cost_per_person: number | null;
  is_active: boolean;
  // New fields
  hero_image_url: string | null;
  tagline: string | null;
  details_markdown: string | null;
  itinerary: ItineraryDay[] | null;
  packing_list: PackingCategory[] | null;
  directions_url: string | null;
  directions_notes: string | null;
  group_chat_url: string | null;
  registration_deadline: string | null;
  available_nights: string[] | null;
  cost_per_night: number | null;
}

export interface ItineraryDay {
  date: string;
  label: string;
  items: ItineraryItem[];
}

export interface ItineraryItem {
  time: string;
  title: string;
  description?: string;
  location?: "yard" | "airbnb";
}

export interface PackingCategory {
  category: string;
  items: string[];
}

export interface SummerCampRSVP {
  id: string;
  user_id: string;
  event_id: string;
  status: "pending" | "confirmed" | "cancelled";
  nights_attending: string[] | null;
  is_day_trip_only: boolean;
  dietary_restrictions: string | null;
  owes_food: boolean;
  amount_paid: number | null;
  notes: string | null;
}

export interface SummerCampAttendee {
  user_id: string;
  nights_attending: string[] | null;
  is_day_trip_only: boolean;
  profile: {
    name: string | null;
    playa_name: string | null;
    profile_photo_path: string | null;
  };
}
