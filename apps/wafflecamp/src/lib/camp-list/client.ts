import { logError } from "@/lib/errors/logger";
import { createClient, createServiceClient } from "@/lib/supabase/server";

export interface ShelterListingData {
  shelterType: string;
  shelterName: string;
  maxOccupants: number;
  askingPrice?: number | null;
  notes?: string;
  userId: string;
}

export interface ShelterListingResult {
  listingId: string;
  shareUrl: string;
}

const SHELTER_TYPE_TO_SUBCATEGORY: Record<string, string> = {
  tent: "tent_space",
  shiftpod: "tent_space",
  van: "tent_space",
  car: "tent_space",
  other: "other",
  rv: "rv_camper",
  trailer: "rv_camper",
};

/**
 * Inserts a housing listing into the shared Camp List `listings` table
 * and returns the new listing ID and its public share URL.
 */
export async function createCampListShelterListing(data: ShelterListingData): Promise<ShelterListingResult> {
  const supabase = await createClient();

  const body = data.notes?.trim() || `${data.shelterName} — up to ${data.maxOccupants} occupants`;
  const subcategory = SHELTER_TYPE_TO_SUBCATEGORY[data.shelterType] ?? "other";

  const { data: listing, error } = await supabase
    .from("listings")
    .insert({
      user_id: data.userId,
      category: "housing",
      subcategory,
      title: data.shelterName,
      body,
      price: data.askingPrice != null ? Math.round(data.askingPrice * 100) : null,
      reply_email: "reply-placeholder@camp-list.example.com",
      status: "active",
    })
    .select("id")
    .single();

  if (error) throw error;

  // Update reply email with actual listing ID (use service client to bypass RLS)
  const serviceClient = createServiceClient();
  const { error: replyEmailError } = await serviceClient
    .from("listings")
    .update({ reply_email: `reply-${listing.id}@camp-list.example.com` })
    .eq("id", listing.id);

  if (replyEmailError) {
    logError(replyEmailError, {
      action: "createCampListShelterListing",
      extra: { listingId: listing.id, step: "reply_email_update" },
    });
    throw new Error(
      `Shelter listing created but reply email could not be configured (listing ID: ${listing.id}). Please contact support.`,
    );
  }

  const baseUrl = process.env.NEXT_PUBLIC_CAMP_LIST_URL ?? "https://camp-list.example.com";
  return {
    listingId: listing.id,
    shareUrl: `${baseUrl}/housing/${listing.id}`,
  };
}
