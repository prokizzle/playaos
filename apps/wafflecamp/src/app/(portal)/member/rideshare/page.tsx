import Link from "next/link";

import { AlertTriangle, Car, Search, Users } from "lucide-react";

import { notFoundUnderPlayaos } from "@/lib/playaos/dispositions";
import { createClient } from "@/lib/supabase/server";

import { createRideOffer, createRideRequest, requestToJoinRide } from "./actions";
import { CreateOfferDialog } from "./create-offer-dialog";
import { CreateRequestDialog } from "./create-request-dialog";
import { RideOfferCard } from "./ride-offer-card";
import { RideRequestCard } from "./ride-request-card";

export default async function MemberRidesharePage() {
  notFoundUnderPlayaos();
  const supabase = await createClient();
  const year = new Date().getFullYear();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return <div>Please log in to access rideshare.</div>;
  }

  // Check if user has a ticket (ticket_status is now on member_camp_years)
  const { data: campYear } = await supabase
    .from("member_camp_years")
    .select("ticket_status")
    .eq("user_id", user.id)
    .eq("year", year)
    .maybeSingle();

  const hasTicket = campYear?.ticket_status === "have_ticket";

  // Get active ride offers for this year
  const { data: offers } = await supabase
    .from("rideshare_offers")
    .select(`
      *,
      driver:profiles!rideshare_offers_driver_id_fkey(name),
      passengers:rideshare_passengers(count)
    `)
    .eq("year", year)
    .eq("is_active", true)
    .order("departure_date");

  // Get active ride requests for this year
  const { data: requests } = await supabase
    .from("rideshare_requests")
    .select(`
      *,
      passenger:profiles!rideshare_requests_passenger_id_fkey(name)
    `)
    .eq("year", year)
    .eq("is_active", true)
    .is("matched_offer_id", null)
    .order("preferred_date");

  // Get user's own offers and requests
  const { data: myOffers } = await supabase
    .from("rideshare_offers")
    .select("*")
    .eq("driver_id", user.id)
    .eq("year", year)
    .eq("is_active", true);

  const { data: myRequests } = await supabase
    .from("rideshare_requests")
    .select("*")
    .eq("passenger_id", user.id)
    .eq("year", year)
    .eq("is_active", true);

  if (!hasTicket) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-bold text-2xl">Rideshare Board</h1>
          <p className="text-base-content/60">Find or offer rides to Black Rock City</p>
        </div>

        <div className="card border-warning bg-warning/10">
          <div className="card-body">
            <div className="flex items-start gap-4">
              <AlertTriangle className="mt-1 h-6 w-6 text-warning" />
              <div>
                <h3 className="font-semibold">Ticket Required</h3>
                <p className="text-base-content/60 text-sm">
                  You need to have a ticket to access the rideshare board. This helps ensure that everyone coordinating
                  rides is actually attending.
                </p>
                <Link href="/member/playa" className="btn btn-sm btn-outline mt-4">
                  Update Ticket Status
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="font-bold text-2xl">Rideshare Board</h1>
          <p className="text-base-content/60">Find or offer rides to Black Rock City</p>
        </div>
        <div className="flex gap-2">
          <CreateOfferDialog actions={{ createRideOffer }} />
          <CreateRequestDialog actions={{ createRideRequest }} />
        </div>
      </div>

      {/* My Active Listings */}
      {((myOffers && myOffers.length > 0) || (myRequests && myRequests.length > 0)) && (
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title text-lg">Your Listings</h2>
            <div className="grid gap-4 md:grid-cols-2">
              {myOffers?.map((offer) => (
                <div key={offer.id} className="rounded-lg border border-success/30 bg-success/10 p-3">
                  <div className="flex items-center gap-2 text-sm">
                    <Car className="h-4 w-4" />
                    <span className="font-medium">Offering ride</span>
                    <span className="badge badge-secondary">{offer.seats_available} seats</span>
                  </div>
                  <p className="mt-1 text-base-content/60 text-sm">
                    {offer.departure_city} → {offer.destination}
                  </p>
                </div>
              ))}
              {myRequests?.map((request) => (
                <div key={request.id} className="rounded-lg border border-info/30 bg-info/10 p-3">
                  <div className="flex items-center gap-2 text-sm">
                    <Search className="h-4 w-4" />
                    <span className="font-medium">Looking for ride</span>
                  </div>
                  <p className="mt-1 text-base-content/60 text-sm">From {request.pickup_city}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Available Rides */}
      <div>
        <div className="mb-4 flex items-center gap-2">
          <Car className="h-5 w-5" />
          <h2 className="font-semibold text-lg">Available Rides</h2>
          <span className="badge badge-outline">{offers?.length || 0}</span>
        </div>

        {offers && offers.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {offers.map((offer) => (
              <RideOfferCard key={offer.id} offer={offer} actions={{ requestToJoinRide }} />
            ))}
          </div>
        ) : (
          <div className="rounded-lg border py-12 text-center text-base-content/60">
            <Car className="mx-auto mb-4 h-12 w-12 opacity-50" />
            <p>No rides offered yet. Be the first to offer a ride!</p>
          </div>
        )}
      </div>

      {/* Ride Requests */}
      <div>
        <div className="mb-4 flex items-center gap-2">
          <Users className="h-5 w-5" />
          <h2 className="font-semibold text-lg">Looking for Rides</h2>
          <span className="badge badge-outline">{requests?.length || 0}</span>
        </div>

        {requests && requests.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {requests.map((request) => (
              <RideRequestCard key={request.id} request={request} currentUserId={user.id} />
            ))}
          </div>
        ) : (
          <div className="rounded-lg border py-12 text-center text-base-content/60">
            <Search className="mx-auto mb-4 h-12 w-12 opacity-50" />
            <p>No ride requests posted yet.</p>
          </div>
        )}
      </div>
    </div>
  );
}
